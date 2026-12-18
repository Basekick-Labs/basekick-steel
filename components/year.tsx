/** Server-rendered year views: the day × hour heatmap and the months. */

type Heat = { day: string; hour: number; kwh: number }[]
type Month = { month: number; mwh: number; co2: number; peakKw: number; lowPf: number; maxShare: number }[]

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const RAMP = ['#F3F7F1', '#DDE6DA', '#B9D7BC', '#9BC79F', '#6FA373', '#487F48', '#2E5E37', '#0F271A']

export function Heatmap({ data, today, ms, sql }: { data: Heat; today: string; ms: number; sql: string }) {
  const days: string[] = []
  for (let t = Date.UTC(2018, 0, 1); t < Date.UTC(2019, 0, 1); t += 86_400_000) days.push(new Date(t).toISOString().slice(0, 10))
  const v = new Map(data.map((d) => [`${d.day}|${d.hour}`, d.kwh]))
  const max = Math.max(1, ...data.map((d) => d.kwh))
  const cw = 3
  const ch = 9
  const W = days.length * cw
  const H = 24 * ch
  const ti = days.indexOf(today)
  return (
    <section className="card p-5" aria-labelledby="heat">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="heat" className="font-semibold text-ink">
          The whole year, hour by hour
        </h3>
        <p className="font-mono text-[11px] text-muted">
          8,760 cells from 35,040 rows · Arc ran it in {ms} ms
        </p>
      </div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W + 34} ${H + 20}`} className="w-full min-w-[720px]" role="img" aria-label="Energy by day and hour through 2018">
          {[0, 6, 12, 18].map((h) => (
            <text key={h} x="0" y={h * ch + 8} className="fill-muted font-mono text-[9px]">
              {String(h).padStart(2, '0')}h
            </text>
          ))}
          <g transform="translate(30 0)">
            {days.map((d, i) =>
              Array.from({ length: 24 }, (_, h) => {
                const k = v.get(`${d}|${h}`) ?? 0
                const c = RAMP[Math.min(RAMP.length - 1, Math.floor((k / max) * RAMP.length))]
                return <rect key={`${d}${h}`} x={i * cw} y={h * ch} width={cw} height={ch} fill={c} />
              }),
            )}
            {ti >= 0 && <rect x={ti * cw - 1} y={-1} width={cw + 2} height={H + 2} fill="none" stroke="#B4442F" strokeWidth="1.5" />}
            {MONTHS.map((m, i) => (
              <text key={m} x={days.indexOf(`2018-${String(i + 1).padStart(2, '0')}-01`) * cw} y={H + 14} className="fill-muted font-mono text-[10px]">
                {m}
              </text>
            ))}
          </g>
        </svg>
      </div>
      <p className="mt-2 text-xs text-muted">
        Darker is more energy; the red outline is today. Read it: two shifts a day with a lunch dip and quiet nights, Saturdays at
        about half, Sundays dark, and the plant almost stopped for the Lunar New Year (February 14–17), a summer break (August 1–4)
        and Chuseok (September 24–26).
      </p>
      <details className="mt-3">
        <summary className="cursor-pointer text-xs text-accent">The query</summary>
        <pre className="mt-2 overflow-x-auto rounded-xl bg-[#0c1f15] p-4 font-mono text-xs leading-relaxed text-[#d7e6d8]">{sql}</pre>
      </details>
    </section>
  )
}

export function Months({ data, ms, sql }: { data: Month; ms: number; sql: string }) {
  const maxMwh = Math.max(1, ...data.map((d) => d.mwh))
  const n0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
  const total = data.reduce((a, d) => a + d.mwh, 0)
  const co2 = data.reduce((a, d) => a + d.co2, 0)
  return (
    <section className="card p-5" aria-labelledby="months">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="months" className="font-semibold text-ink">
          Month by month
        </h3>
        <p className="font-mono text-[11px] text-muted">
          2018: {n0.format(total)} MWh · {n0.format(co2)} t CO₂ · Arc ran it in {ms} ms
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead className="text-xs uppercase tracking-[0.08em] text-muted">
            <tr>
              <th className="py-2 pr-3 font-medium">Month</th>
              <th className="py-2 pr-3 font-medium">Energy</th>
              <th className="py-2 pr-3 text-right font-medium">CO₂</th>
              <th className="py-2 pr-3 text-right font-medium">Peak demand</th>
              <th className="py-2 pr-3 text-right font-medium">Power factor &lt; 90%</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.map((d) => (
              <tr key={d.month}>
                <td className="py-2 pr-3 font-mono text-xs text-muted">{MONTHS[d.month - 1]}</td>
                <td className="py-2 pr-3">
                  <div className="flex items-center gap-2">
                    <div className="h-2.5 rounded-full bg-accent" style={{ width: `${(d.mwh / maxMwh) * 160}px` }} />
                    <span className="font-mono text-xs text-ink">{n0.format(d.mwh)} MWh</span>
                  </div>
                </td>
                <td className="py-2 pr-3 text-right font-mono text-xs text-ink">{n0.format(d.co2)} t</td>
                <td className="py-2 pr-3 text-right font-mono text-xs text-ink">{n0.format(d.peakKw)} kW</td>
                <td className={`py-2 pr-3 text-right font-mono text-xs ${d.lowPf > 0.5 ? 'text-warn' : 'text-ink'}`}>{n0.format(d.lowPf * 100)}% of intervals</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted">
        A low power factor means the plant draws reactive power the utility must supply too: it’s a common line on industrial
        bills, and a reason plants install capacitor banks.
      </p>
      <details className="mt-3">
        <summary className="cursor-pointer text-xs text-accent">The query</summary>
        <pre className="mt-2 overflow-x-auto rounded-xl bg-[#0c1f15] p-4 font-mono text-xs leading-relaxed text-[#d7e6d8]">{sql}</pre>
      </details>
    </section>
  )
}
