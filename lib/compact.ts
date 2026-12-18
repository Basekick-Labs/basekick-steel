import 'server-only'
import { ARC_DATABASE, arcAdmin, arcQuery, MEASUREMENT } from './arc'

/**
 * A backfilled year lands as one small file per hour (8,760 of them), and Arc's
 * hourly tier only merges hours with 10+ files. Its daily tier merges them, on
 * its own schedule; this asks for it now, scoped to this app's database, and
 * reports what's left and how long a year-wide scan takes.
 */
async function candidates(): Promise<number | string> {
  const r = await arcAdmin('GET', '/api/v1/compaction/candidates')
  if (r.status !== 200) return `candidates answered ${r.status}`
  const body = JSON.parse(r.text) as { candidates?: { database?: string }[] }
  return (body.candidates ?? []).filter((c) => c.database === ARC_DATABASE).length
}

export async function compact(): Promise<string[]> {
  const out: string[] = []
  const before = await candidates()
  out.push(`compaction candidates in ${ARC_DATABASE}: ${before}`)
  if (typeof before === 'number' && before > 0) {
    const started = Date.now()
    const r = await arcAdmin('POST', `/api/v1/compaction/trigger?tier=daily&database=${ARC_DATABASE}&wait=30s`, 40_000)
    let status = ''
    try {
      status = (JSON.parse(r.text) as { status?: string }).status ?? ''
    } catch {}
    out.push(`trigger: HTTP ${r.status}${status ? ` (${status})` : ''} after ${Math.round((Date.now() - started) / 1000)} s${r.status >= 400 ? `: ${r.text.slice(0, 160)}` : ''}`)
    out.push(`candidates left: ${await candidates()}`)
  }
  // A year-wide scan, bounded so the task stays under its 60 s.
  const t0 = Date.now()
  try {
    const { ms } = await arcQuery(`SELECT month(time) AS m, sum(usage_kwh) AS kwh FROM ${MEASUREMENT} GROUP BY 1`, 15_000)
    out.push(`year scan: Arc ${ms} ms (round trip ${Date.now() - t0} ms)`)
  } catch {
    out.push(`year scan: over 15 s`)
  }
  return out
}
