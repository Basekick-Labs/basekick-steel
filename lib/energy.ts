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
async function count(): Promise<number> {
  try {
    const { rows } = await arcQuery(`SELECT count(*) AS n FROM ${MEASUREMENT}`)
    return Number(rows[0]?.n ?? 0)
  } catch {
    return 0 // no measurement before the first write
  }
}

export async function loadYear(): Promise<string> {
  let have = await count()
  // Arc buffers writes for a few seconds: a count soon after a load runs low.
  for (let i = 0; have > 0 && have < ROWS && i < 6; i++) {
    await new Promise((ok) => setTimeout(ok, 5000))
    have = await count()
  }
  if (have === ROWS) return `present: ${have} rows`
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

/** A typical day for this weekday: each 15-minute slot's average over the year. Never changes. */
const typicalCache = new Map<number, Promise<Q<{ slot: string; kwh: number }[]>>>()
export function typical(weekday: number) {
  let p = typicalCache.get(weekday)
  if (!p) {
    p = run(
      `SELECT strftime(time, '%H:%M') AS slot, avg(usage_kwh) AS kwh
  FROM ${MEASUREMENT}
 WHERE dayofweek(time) = ${weekday}
 GROUP BY 1 ORDER BY 1`,
      (rows) => rows.map((r) => ({ slot: String(r.slot), kwh: Number(r.kwh) })),
      YEAR_TIMEOUT_MS,
    )
    // Kept only when complete: a read during a load must not stick.
    p.then((q) => q.data.length !== 96 && typicalCache.delete(weekday)).catch(() => typicalCache.delete(weekday))
    typicalCache.set(weekday, p)
  }
  return p
}

/** The year as day × hour energy, for the heatmap. Never changes. */
let heatCache: Promise<Q<{ day: string; hour: number; kwh: number }[]>> | null = null
export function heatmap() {
  heatCache ??= run(
    `SELECT strftime(time, '%Y-%m-%d') AS day, hour(time) AS hour, sum(usage_kwh) AS kwh
  FROM ${MEASUREMENT}
 GROUP BY 1, 2`,
    (rows) => rows.map((r) => ({ day: String(r.day), hour: Number(r.hour), kwh: Number(r.kwh) })),
    YEAR_TIMEOUT_MS,
  )
  heatCache.then((q) => q.data.length !== 8760 && (heatCache = null)).catch(() => (heatCache = null))
  return heatCache
}

/** Each month: energy, CO₂, peak demand and the share of intervals below a 90% power factor. Never changes. */
let monthCache: Promise<Q<{ month: number; mwh: number; co2: number; peakKw: number; lowPf: number; maxShare: number }[]>> | null = null
export function months() {
  monthCache ??= run(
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
  monthCache.then((q) => q.data.length !== 12 && (monthCache = null)).catch(() => (monthCache = null))
  return monthCache
}

/** The day's view, cached per 15-minute interval: every visitor in that quarter hour shares it. */
const dayViews = new Map<string, Promise<Q<{ t: string; kwh: number; pf: number; co2: number; load: string }[]>>>()
const settled = new Map<number, Q<{ slot: string; kwh: number }[]>>()

/** Today now; the typical day only once Arc has answered it (it's started in the background). */
export async function dayView(c = cursor()) {
  const k = iso(c.start)
  let p = dayViews.get(k)
  if (!p) {
    p = today(c.dayStart, c.start)
    p.catch(() => dayViews.delete(k))
    dayViews.set(k, p)
    if (dayViews.size > 8) dayViews.delete(dayViews.keys().next().value as string)
  }
  typical(c.weekday)
    .then((q) => q.data.length === 96 && settled.set(c.weekday, q))
    .catch(() => {})
  return { cursor: k, dayStart: iso(c.dayStart), today: await p, typical: settled.get(c.weekday) ?? null }
}

/** The year views if Arc has answered them; each started once, in the background. */
let heatDone: Q<{ day: string; hour: number; kwh: number }[]> | null = null
let monthsDone: Q<{ month: number; mwh: number; co2: number; peakKw: number; lowPf: number; maxShare: number }[]> | null = null
export function yearViews() {
  if (!heatDone) heatmap().then((q) => q.data.length === 8760 && (heatDone = q)).catch(() => {})
  if (!monthsDone) months().then((q) => q.data.length === 12 && (monthsDone = q)).catch(() => {})
  return { heat: heatDone, months: monthsDone }
}
