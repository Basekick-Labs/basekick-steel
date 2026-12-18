import 'server-only'
import { readFileSync } from 'node:fs'
import { request as httpsRequest } from 'node:https'
import { request as httpRequest } from 'node:http'

/**
 * The Basekick Arc database: ARC_URL (its internal https URL) and ARC_TOKEN
 * (a bearer token), set with `app env set`. TLS is verified against the
 * region's CA in BASEKICK_DB_CA_FILE, never turned off.
 *
 * Writes go to /api/v1/write/line-protocol and queries to /api/v1/query, both
 * with the x-arc-database header; queries use the bare measurement name.
 */

/** This demo's database in the shared industrial Arc (the plant demo uses "tep_v2"). */
export const ARC_DATABASE = 'steel_2018'
export const MEASUREMENT = 'energy'

export function hasArc(): boolean {
  return Boolean(process.env.ARC_URL && process.env.ARC_TOKEN)
}

let ca: string | undefined
function caCert(): string | undefined {
  if (ca === undefined && process.env.BASEKICK_DB_CA_FILE) ca = readFileSync(process.env.BASEKICK_DB_CA_FILE, 'utf8')
  return ca
}

function call(path: string, body: string, contentType: string, timeoutMs = 10_000, method = 'POST'): Promise<{ status: number; text: string }> {
  const base = new URL(process.env.ARC_URL!)
  const url = new URL(path, base)
  const tls = url.protocol === 'https:'
  const req = (tls ? httpsRequest : httpRequest)(url, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.ARC_TOKEN}`,
      'Content-Type': contentType,
      'Content-Length': Buffer.byteLength(body),
      'x-arc-database': ARC_DATABASE,
    },
    ...(tls ? { ca: caCert() } : {}),
    timeout: timeoutMs,
  })
  return new Promise((resolve, reject) => {
    req.on('response', (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (text += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text }))
    })
    req.on('timeout', () => req.destroy(new Error('Arc timed out')))
    req.on('error', reject)
    req.end(body)
  })
}

/**
 * Writes line protocol. A 503 that wrote nothing (docs: Arc limits) is retried
 * after a second; Arc buffers and flushes on its own within seconds.
 */
export async function arcWrite(lines: string[]): Promise<void> {
  const body = lines.join('\n') + '\n'
  for (let attempt = 0; ; attempt++) {
    const r = await call('/api/v1/write/line-protocol', body, 'text/plain; charset=utf-8', 30_000)
    if (r.status === 204 || r.status === 200) return
    if (r.status === 503 && attempt < 5 && !/wal_not_durable/.test(r.text)) {
      await new Promise((ok) => setTimeout(ok, 1000))
      continue
    }
    throw new Error(`Arc write answered ${r.status}: ${r.text.slice(0, 200)}`)
  }
}

export type ArcResult = { rows: Record<string, unknown>[]; ms: number }

/** Runs SQL; answers rows as objects, and Arc's own execution time. */
export async function arcQuery(sql: string, timeoutMs = 10_000): Promise<ArcResult> {
  const r = await call('/api/v1/query', JSON.stringify({ sql }), 'application/json', timeoutMs)
  let body: { success?: boolean; columns?: string[]; data?: unknown[][]; execution_time_ms?: number; error?: string; message?: string }
  try {
    body = JSON.parse(r.text)
  } catch {
    throw new Error(`Arc query answered ${r.status}: ${r.text.slice(0, 200)}`)
  }
  if (r.status !== 200 || body.success === false) {
    throw new Error(`Arc query answered ${r.status}: ${(body.error ?? body.message ?? r.text).slice(0, 200)}`)
  }
  const cols = body.columns ?? []
  const rows = (body.data ?? []).map((row) => Object.fromEntries(cols.map((c, i) => [c, row[i]])))
  return { rows, ms: body.execution_time_ms ?? 0 }
}

// ---------- line protocol ----------

const tag = (v: string) => v.replace(/[,= \\]/g, (c) => `\\${c}`)
const str = (v: string) => `"${v.replace(/[\\"]/g, (c) => `\\${c}`)}"`

/** One line: measurement, tags, fields (numbers as floats, `i` integers, strings), time in ns. */
export function line(
  tags: Record<string, string>,
  fields: Record<string, number | string | null | undefined | { int: number | null }>,
  atMs: number,
): string {
  const t = Object.entries(tags)
    .map(([k, v]) => `,${k}=${tag(v)}`)
    .join('')
  const f = Object.entries(fields)
    .flatMap(([k, v]) => {
      if (v === null || v === undefined) return []
      if (typeof v === 'object') return v.int === null ? [] : [`${k}=${Math.round(v.int)}i`]
      if (typeof v === 'string') return [`${k}=${str(v)}`]
      return Number.isFinite(v) ? [`${k}=${v}`] : []
    })
    .join(',')
  return `${MEASUREMENT}${t} ${f} ${BigInt(atMs) * 1_000_000n}`
}

/**
 * Arc's own admin API (compaction). The database's token is its instance's
 * admin token on Basekick, so an app may run maintenance on its own Arc.
 */
export async function arcAdmin(method: 'GET' | 'POST', path: string, timeoutMs = 60_000): Promise<{ status: number; text: string }> {
  return call(path, '', 'application/json', timeoutMs, method)
}
