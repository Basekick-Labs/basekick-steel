import { hasArc } from '@/lib/arc'
import { compact } from '@/lib/compact'
import { loadYear } from '@/lib/energy'
import { fromBasekick } from '@/lib/task-auth'

// The load task: POST /_basekick/load, signed by Basekick. It writes the year
// into Arc once; daily, it checks the count.
export async function POST(req: Request) {
  if (!fromBasekick(req, '/_basekick/load')) return new Response('forbidden\n', { status: 403 })
  if (!hasArc()) return new Response('no Arc database configured\n', { status: 503 })
  const report = await loadYear()
  // Once the year is in, compact it (see lib/compact.ts). Logged too: a task's
  // run log doesn't keep a successful answer.
  const lines = [report, ...(report.startsWith('present') ? await compact().catch((e) => [`compaction: ${(e as Error).message}`]) : [])]
  console.log(`load: ${lines.join(' | ')}`)
  return new Response(lines.join('\n') + '\n', { status: report.startsWith('PARTIAL') ? 500 : 200, headers: { 'Content-Type': 'text/plain' } })
}
