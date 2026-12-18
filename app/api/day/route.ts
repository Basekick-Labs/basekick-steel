import { connection } from 'next/server'
import { dayView } from '@/lib/energy'

// Today in 2018, up to the last complete 15-minute interval of plant time.
export async function GET() {
  await connection()
  try {
    return Response.json(await dayView(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('day:', (err as Error).message)
    return Response.json({ error: 'The plant data can’t be read right now.' }, { status: 503 })
  }
}
