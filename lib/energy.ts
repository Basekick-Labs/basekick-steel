import 'server-only'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { arcQuery, arcWrite, line, MEASUREMENT } from './arc'

/**
 * A year of a steel plant's electricity: DAEWOO Steel Co. in Gwangyang, South
 * Korea, every 15 minutes through 2018 (UCI, "Steel Industry Energy
 * Consumption", CC BY 4.0; Sathishkumar V E, Shin and Cho, 2021).
 *
 * Times are the plant's own clock (Korea), stored as given, at the START of
 * each 15-minute interval (the source labels the end; its 00:00 rows close
 * the day before).
 */

export const ROWS = 35_040
export const TZ = 'Asia/Seoul'

type Row = {
  start: string
  usage_kwh: number
  lag_kvarh: number
  lead_kvarh: number
  co2_t: number
  lag_pf: number
  lead_pf: number
  load_type: string
  week_status: string
}

function readYear(): Row[] {
  const csv = gunzipSync(readFileSync(path.join(process.cwd(), 'data/steel-2018.csv.gz'))).toString('utf8')
  const [head, ...lines] = csv.trim().split('\n')
  const cols = head.split(',')
  return lines.map((l) => {
    const c = l.split(',')
    const g = (k: string) => c[cols.indexOf(k)]
    return {
      start: g('start'),
      usage_kwh: Number(g('usage_kwh')),
      lag_kvarh: Number(g('lag_kvarh')),
      lead_kvarh: Number(g('lead_kvarh')),
      co2_t: Number(g('co2_t')),
      lag_pf: Number(g('lag_pf')),
      lead_pf: Number(g('lead_pf')),
      load_type: g('load_type'),
      week_status: g('week_status'),
    }
  })
}

/**
 * Writes the year once, 5,000 lines a request (~1 MB, under Arc's ~7 MB).
 * Complete: skipped. Empty: written. Partial: reported, never patched, since
 * Arc doesn't upsert (a new database name would be the fix).
 */
/**
 * Rows in Arc. A measurement that doesn't exist yet answers with no rows, so an
 * error here (a timeout, a busy Arc) is never "empty": it fails the load, which
 * would otherwise write the year again (Arc doesn't upsert).
 */
async function count(): Promise<number> {
  const { rows } = await arcQuery(`SELECT count(*) AS n FROM ${MEASUREMENT}`, 40_000)
  return Number(rows[0]?.n ?? 0)
}

export async function loadYear(): Promise<string> {
  let have = await count()
  // Arc buffers writes for a few seconds: a count soon after a load runs low.
  for (let i = 0; have > 0 && have < ROWS && i < 6; i++) {
    await new Promise((ok) => setTimeout(ok, 5000))
    have = await count()
  }
  if (have === ROWS) return `present: ${have} rows`
  if (have > ROWS) return `DUPLICATED: ${have} of ${ROWS} rows; not rewritten`
  if (have > 0) return `PARTIAL: ${have} of ${ROWS} rows; not rewritten`
  const lines = readYear().map((r) =>
    line(
      { load_type: r.load_type, week_status: r.week_status },
      {
        usage_kwh: r.usage_kwh,
        lag_kvarh: r.lag_kvarh,
        lead_kvarh: r.lead_kvarh,
        co2_t: r.co2_t,
        lag_pf: r.lag_pf,
        lead_pf: r.lead_pf,
      },
      Date.parse(`${r.start}:00Z`),
    ),
  )
  for (let i = 0; i < lines.length; i += 5000) await arcWrite(lines.slice(i, i + 5000))
  return `wrote ${lines.length} rows`
}

// ---------- the clock: this moment, on the same day in 2018 ----------

/**
 * The last complete 15-minute interval of plant time (Korea), moved to 2018.
 * 29 February has no 2018 twin and maps to the 28th.
 */
export function cursor(now = new Date()): { start: Date; dayStart: Date; weekday: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  )
  const month = Number(p.month)
  const day = month === 2 && Number(p.day) === 29 ? 28 : Number(p.day)
  const minutes = Number(p.hour) * 60 + Number(p.minute)
  const slot = Math.floor(minutes / 15) * 15 - 15
  const dayStart = new Date(Date.UTC(2018, month - 1, day))
  const start = new Date(dayStart.getTime() + slot * 60_000)
  return { start, dayStart: slot < 0 ? new Date(dayStart.getTime() - 86_400_000) : dayStart, weekday: start.getUTCDay() }
}

// ---------- queries (all bounded; nothing from a request reaches them) ----------

export type Q<T> = { sql: string; ms: number; data: T }

const iso = (d: Date) => d.toISOString().replace('.000Z', 'Z')

/** Year-wide reads touch every hourly partition: give them time, and log how long Arc took. */
const YEAR_TIMEOUT_MS = 300_000

async function run<T>(sql: string, map: (rows: Record<string, unknown>[]) => T, timeoutMs?: number): Promise<Q<T>> {
  const started = Date.now()
  const { rows, ms } = await arcQuery(sql, timeoutMs)
  if (timeoutMs) console.log(`year query: Arc ${ms} ms, round trip ${Date.now() - started} ms, ${rows.length} rows`)
  return { sql, ms, data: map(rows) }
}

/** The day so far: every interval from midnight to the cursor. */
export function today(dayStart: Date, upTo: Date) {
  return run(
    `SELECT time, usage_kwh, lag_pf, co2_t, load_type
  FROM ${MEASUREMENT}
 WHERE time >= '${iso(dayStart)}' AND time <= '${iso(upTo)}'
 ORDER BY time`,
    (rows) =>
      rows.map((r) => ({
        t: String(r.time),
        kwh: Number(r.usage_kwh),
        pf: Number(r.lag_pf),
        co2: Number(r.co2_t),
        load: String(r.load_type),
      })),
  )
}

/**
 * Typical days: each weekday's 15-minute slots averaged over the year, all
 * seven in one scan (672 rows).
 */
type Typical = { dow: number; slot: string; kwh: number }[]
function typicalAll() {
  return run(
    `SELECT dayofweek(time) AS dow, strftime(time, '%H:%M') AS slot, avg(usage_kwh) AS kwh
  FROM ${MEASUREMENT}
 GROUP BY 1, 2`,
    (rows): Typical => rows.map((r) => ({ dow: Number(r.dow), slot: String(r.slot), kwh: Number(r.kwh) })),
    YEAR_TIMEOUT_MS,
  )
}

/** The year as day × hour energy, for the heatmap. Never changes. */
function heatmap() {
  return run(
    `SELECT strftime(time, '%Y-%m-%d') AS day, hour(time) AS hour, sum(usage_kwh) AS kwh
  FROM ${MEASUREMENT}
 GROUP BY 1, 2`,
    (rows) => rows.map((r) => ({ day: String(r.day), hour: Number(r.hour), kwh: Number(r.kwh) })),
    YEAR_TIMEOUT_MS,
  )
}

/** Each month: energy, CO₂, peak demand and the share of intervals below a 90% power factor. Never changes. */
function months() {
  return run(
    `SELECT month(time) AS month,
       sum(usage_kwh) / 1000 AS mwh,
       sum(co2_t) AS co2,
       max(usage_kwh) * 4 AS peak_kw,
       avg(CASE WHEN lag_pf < 90 THEN 1 ELSE 0 END) AS low_pf,
       avg(CASE WHEN load_type = 'maximum' THEN 1 ELSE 0 END) AS max_share
  FROM ${MEASUREMENT}
 GROUP BY 1 ORDER BY 1`,
    (rows) =>
      rows.map((r) => ({
        month: Number(r.month),
        mwh: Number(r.mwh),
        co2: Number(r.co2),
        peakKw: Number(r.peak_kw),
        lowPf: Number(r.low_pf),
        maxShare: Number(r.max_share),
      })),
    YEAR_TIMEOUT_MS,
  )
}

/** The day's view, cached per 15-minute interval: every visitor in that quarter hour shares it. */
const dayViews = new Map<string, Promise<Q<{ t: string; kwh: number; pf: number; co2: number; load: string }[]>>>()

// ---------- the year views: read one at a time, in the background, refreshed every 6 hours ----------

type Year = {
  typical: Q<Typical> | null
  heat: Q<{ day: string; hour: number; kwh: number }[]> | null
  months: Q<{ month: number; mwh: number; co2: number; peakKw: number; lowPf: number; maxShare: number }[]> | null
  at: number
}
const year: Year = { typical: null, heat: null, months: null, at: 0 }
let reading = false
const REFRESH_MS = 6 * 3_600_000

/**
 * Reads the three year-wide views one after another, never at once: they scan
 * every partition, and this Arc is shared with the plant demo. Kept only when
 * complete; refreshed every 6 hours (Arc compacts its files overnight, so the
 * same reads get faster).
 */
function refreshYear() {
  if (reading || Date.now() - year.at < REFRESH_MS) return
  reading = true
  ;(async () => {
    try {
      const t = await typicalAll()
      if (t.data.length === 7 * 96) year.typical = t
      const m = await months()
      if (m.data.length === 12) year.months = m
      const h = await heatmap()
      if (h.data.length === 8760) year.heat = h
      if (year.typical && year.months && year.heat) year.at = Date.now()
    } catch (err) {
      console.error('year views:', (err as Error).message)
    } finally {
      reading = false
    }
  })()
}

/** Today now; the typical day once the year has been read. */
export async function dayView(c = cursor()) {
  refreshYear()
  const k = iso(c.start)
  let p = dayViews.get(k)
  if (!p) {
    p = today(c.dayStart, c.start)
    // Not kept when it fails or comes back empty (Arc still flushing a load).
    p.then((q) => q.data.length === 0 && dayViews.delete(k)).catch(() => dayViews.delete(k))
    dayViews.set(k, p)
    if (dayViews.size > 8) dayViews.delete(dayViews.keys().next().value as string)
  }
  const t = year.typical
  const typical = t ? { sql: t.sql, ms: t.ms, data: t.data.filter((x) => x.dow === c.weekday).map((x) => ({ slot: x.slot, kwh: x.kwh })) } : null
  return { cursor: k, dayStart: iso(c.dayStart), today: await p, typical }
}

/** The year views if they've been read. */
export function yearViews() {
  refreshYear()
  return { heat: year.heat, months: year.months }
}
