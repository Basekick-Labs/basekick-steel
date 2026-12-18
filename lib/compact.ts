import 'server-only'
import { ARC_DATABASE, arcAdmin } from './arc'

/**
 * A backfilled year lands as one small file per hour (8,760 of them), and Arc's
 * hourly tier only merges hours with 10+ files. Its daily tier merges them, on
 * its own schedule; this asks for it now, scoped to this app's database.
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
    // Started, not awaited: a cycle over a backfilled year outlasts the task's
    // 60 s. The next run reports what's left.
    const r = await arcAdmin('POST', `/api/v1/compaction/trigger?tier=daily&database=${ARC_DATABASE}`, 15_000)
    out.push(`trigger: HTTP ${r.status}${r.status >= 400 ? `: ${r.text.slice(0, 160)}` : ''}`)
  }
  return out
}
