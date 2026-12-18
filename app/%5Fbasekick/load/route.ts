import { hasArc } from '@/lib/arc'
import { compact } from '@/lib/compact'
import { loadYear } from '@/lib/energy'
import { fromBasekick } from '@/lib/task-auth'

// The load task: POST /_basekick/load, signed by Basekick. It compacts what's
// there (a no-op once merged), then writes the year into Arc if it's missing.
// Compaction comes first: until it has run, counting the year can outlast the
// task. Logged too: a task's run log doesn't keep a successful answer.
export async function POST(req: Request) {
  if (!fromBasekick(req, '/_basekick/load')) return new Response('forbidden\n', { status: 403 })
  if (!hasArc()) return new Response('no Arc database configured\n', { status: 503 })
  const lines = await compact().catch((e) => [`compaction: ${(e as Error).message}`])
  let ok = true
  try {
    const report = await loadYear()
    lines.push(report)
    ok = !/^(PARTIAL|DUPLICATED)/.test(report)
  } catch (e) {
    lines.push(`load: ${(e as Error).message}; nothing written`)
    ok = false
  }
  console.log(`load: ${lines.join(' | ')}`)
  return new Response(lines.join('\n') + '\n', { status: ok ? 200 : 500, headers: { 'Content-Type': 'text/plain' } })
}
