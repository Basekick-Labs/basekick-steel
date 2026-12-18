'use client'

import { useEffect, useState } from 'react'

type Day = {
  cursor: string
  dayStart: string
  today: { sql: string; ms: number; data: { t: string; kwh: number; pf: number; co2: number; load: string }[] }
  typical: { sql: string; ms: number; data: { slot: string; kwh: number }[] } | null
}

const LOAD = {
  light: { label: 'Light load', chip: 'bg-sky-soft text-ink' },
  medium: { label: 'Medium load', chip: 'bg-warn-soft text-warn' },
  maximum: { label: 'Maximum load', chip: 'bg-down-soft text-down' },
} as Record<string, { label: string; chip: string }>

const n0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const n1 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
const n2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })
// Times are the plant's own clock, stored as given: read them back in UTC.
const dayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
const hm = (iso: string) => iso.slice(11, 16)

/** Today in 2018, as far as the clock has come: refreshed every minute, new data every quarter hour. */
export function NowPanel({ initial }: { initial: Day | null }) {
  const [day, setDay] = useState<Day | null>(initial)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const get = () =>
      fetch('/api/day', { cache: 'no-store' })
        .then(async (r) => {
          const b = await r.json()
          if (!r.ok) throw new Error(b.error)
          setDay(b)
          setError(null)
        })
        .catch((e) => setError((e as Error).message))
    if (!initial) get()
    const t = setInterval(get, 60_000)
    return () => clearInterval(t)
  }, [initial])

  if (!day) return <div className="card p-8 text-center text-sm text-muted">{error ?? 'Reading the plant…'}</div>

  const rows = day.today.data
  const last = rows.at(-1)
  const typData = day.typical?.data ?? []
  const typ = new Map(typData.map((x) => [x.slot, x.kwh]))
  const sum = rows.reduce((a, r) => a + r.kwh, 0)
  const typSoFar = rows.reduce((a, r) => a + (typ.get(hm(r.t)) ?? 0), 0)
  const delta = typSoFar > 0 ? (sum / typSoFar - 1) * 100 : null
  const co2 = rows.reduce((a, r) => a + r.co2, 0)
  const peak = rows.reduce((a, r) => Math.max(a, r.kwh), 0) * 4
  const lowPf = rows.length ? rows.filter((r) => r.pf < 90).length / rows.length : 0
  const load = LOAD[last?.load ?? 'light'] ?? LOAD.light

  // The day's 96 slots: today's bars over the typical line.
  const slots = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`)
  const byT = new Map(rows.map((r) => [hm(r.t), r]))
  const top = Math.max(1, ...typData.map((x) => x.kwh), ...rows.map((r) => r.kwh)) * 1.1
  const W = 960
  const H = 220
  const bw = W / 96
  const yOf = (v: number) => H - (v / top) * H
  const typPath = typData.length ? slots.map((s, i) => `${i ? 'L' : 'M'}${(i + 0.5) * bw},${yOf(typ.get(s) ?? 0)}`).join('') : ''

  const tiles = [
    { k: 'Power now', v: last ? `${n0.format(last.kwh * 4)} kW` : '—', sub: last ? `${n2.format(last.kwh)} kWh in the last 15 min` : '' },
    { k: 'Energy today', v: `${n0.format(sum)} kWh`, sub: delta === null ? 'typical day: Arc is still reading the year' : `${delta >= 0 ? '+' : ''}${n1.format(delta)}% vs a typical ${dayFmt.format(new Date(day.dayStart)).split(',')[0]}` },
    { k: 'Peak demand today', v: `${n0.format(peak)} kW`, sub: 'highest 15-minute average' },
    { k: 'CO₂ today', v: `${n2.format(co2)} t`, sub: 'as the plant reported it' },
    { k: 'Power factor now', v: last ? `${n1.format(last.pf)}%` : '—', sub: `${n0.format(lowPf * 100)}% of today below 90%`, warn: last ? last.pf < 90 : false },
  ]

  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted">This day in 2018 · plant time (Korea)</p>
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-ink">{dayFmt.format(new Date(day.dayStart))}</h2>
          <p className="mt-1 text-sm text-body">
            Through <strong className="text-ink">{hm(day.cursor)}–{hm(new Date(Date.parse(day.cursor) + 15 * 60_000).toISOString())}</strong>, the last full
            quarter hour. The next one lands at the next quarter hour.
          </p>
        </div>
        <span className={`rounded-full px-3 py-1.5 text-sm font-medium ${load.chip}`}>{load.label}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <div key={t.k} className={`card px-4 py-3 ${t.warn ? 'border-warn/50' : ''}`}>
            <p className="text-xs text-muted">{t.k}</p>
            <p className={`mt-0.5 font-mono text-2xl font-semibold tabular-nums tracking-[-0.02em] ${t.warn ? 'text-warn' : 'text-ink'}`}>{t.v}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-muted">{t.sub}</p>
          </div>
        ))}
      </div>

      <section className="card p-5" aria-labelledby="prof">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="prof" className="font-semibold text-ink">
            Today, every 15 minutes
          </h3>
          <p className="flex items-center gap-4 font-mono text-[11px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-[2px] bg-accent" /> today (kWh)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-ink" /> typical {dayFmt.format(new Date(day.dayStart)).split(',')[0]}
            </span>
          </p>
        </div>
        <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full" role="img" aria-label="Today's energy per 15 minutes against a typical day">
          {slots.map((s, i) => {
            const r = byT.get(s)
            if (!r) return null
            const c = r.load === 'maximum' ? '#B4442F' : r.load === 'medium' ? '#D9822B' : '#487F48'
            return <rect key={s} x={i * bw + 1} width={bw - 2} y={yOf(r.kwh)} height={H - yOf(r.kwh)} rx="1.5" fill={c} opacity="0.85" />
          })}
          {typPath && <path d={typPath} fill="none" stroke="#0F271A" strokeWidth="1.6" strokeOpacity="0.7" />}
          {[0, 6, 12, 18, 24].map((h) => (
            <text key={h} x={Math.min(W - 16, h * 4 * bw)} y={H + 16} className="fill-muted font-mono text-[11px]" textAnchor={h === 24 ? 'end' : h === 0 ? 'start' : 'middle'}>
              {String(h).padStart(2, '0')}:00
            </text>
          ))}
        </svg>
        <p className="mt-2 text-xs text-muted">Bar colors are the plant’s own load type: light, medium, maximum.</p>
      </section>

      <details className="card p-5">
        <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-medium text-ink">
          The queries behind today
          <span className="font-mono text-xs font-normal text-muted">
            Arc: {day.today.ms} ms today{day.typical ? ` · ${day.typical.ms} ms typical day (once, then cached)` : ''}
          </span>
        </summary>
        <pre className="mt-4 overflow-x-auto rounded-xl bg-[#0c1f15] p-4 font-mono text-xs leading-relaxed text-[#d7e6d8]">
          {day.today.sql}
          {day.typical ? `\n\n${day.typical.sql}` : ''}
        </pre>
      </details>
    </div>
  )
}
