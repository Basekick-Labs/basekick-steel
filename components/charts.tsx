'use client'

import { useMemo, useRef, useState } from 'react'

/** A small line of points, no axes: for the city cards. */
export function Sparkline({ values, className = 'h-10 w-full' }: { values: number[]; className?: string }) {
  if (values.length < 2) return <div className={className} />
  const w = 160
  const h = 40
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const span = hi - lo || 1
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 4 - ((v - lo) / span) * (h - 8)])
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={className} aria-hidden="true">
      <path d={`${d}L${w},${h}L0,${h}Z`} fill="rgb(155 199 159 / 0.25)" />
      <path d={d} fill="none" stroke="#487F48" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export type Series = { t: string; v: number | null; lo?: number; hi?: number }[]

/**
 * A line chart with an optional min/max band, a y axis with 4 ticks, a time
 * axis, and a hover readout. Values arrive already in display units.
 */
export function LineChart({
  series,
  unit,
  format = (v) => v.toFixed(0),
  timeFormat,
  color = '#487F48',
  band = false,
  height = 220,
  width = 720,
  domain,
  minSpan = 4,
  normal,
  markers = [],
  label,
}: {
  series: Series
  unit: string
  format?: (v: number) => string
  timeFormat: (t: Date) => string
  color?: string
  band?: boolean
  height?: number
  /** The drawing's width in its own units: smaller for narrow cards, so the labels keep their size. */
  width?: number
  /** The time axis, [start, end] in ms: the whole selected range, so a few readings don't pile the labels up. */
  domain?: [number, number]
  /** The smallest value span the y axis shows, so near-flat data still gets distinct ticks. */
  minSpan?: number
  /** A shaded band of normal operation, [low, high], in display units. */
  normal?: [number, number]
  /** Vertical lines at these times, labelled. */
  markers?: { t: number; label: string }[]
  label: string
}) {
  const ref = useRef<SVGSVGElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const W = width
  const H = height
  const pad = { l: 54, r: 12, t: 12, b: 26 }
  const pts = series.filter((p) => p.v !== null) as { t: string; v: number; lo?: number; hi?: number }[]

  const geo = useMemo(() => {
    if (pts.length === 0) return null
    const times = pts.map((p) => new Date(p.t).getTime())
    const t0 = domain ? Math.min(domain[0], ...times) : Math.min(...times)
    const t1 = domain ? Math.max(domain[1], ...times) : Math.max(...times)
    const vals = pts.flatMap((p) => (band && p.lo !== undefined && p.hi !== undefined ? [p.lo, p.hi, p.v] : [p.v]))
    let lo = Math.min(...vals, ...(normal ? [normal[0]] : []))
    let hi = Math.max(...vals, ...(normal ? [normal[1]] : []))
    if (hi - lo < minSpan) {
      const mid = (hi + lo) / 2
      hi = mid + minSpan / 2
      lo = mid - minSpan / 2
    }
    const m = (hi - lo) * 0.1
    lo -= m
    hi += m
    const x = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (W - pad.l - pad.r)
    const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b)
    const ticks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * (i + 0.5)) / 4)
    // Without a domain and with one reading, a single time label.
    const xticks = t1 > t0 ? [0, 0.25, 0.5, 0.75, 1].map((f) => t0 + (t1 - t0) * f) : [t0]
    return { x, y, ticks, xticks, times }
  }, [pts, band, H, W, domain, minSpan, normal])

  if (!geo) {
    return (
      <div className="flex items-center justify-center rounded-xl border border-dashed border-line-strong text-sm text-muted" style={{ height }}>
        No readings in this range yet.
      </div>
    )
  }
  const { x, y, ticks, xticks, times } = geo
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(times[i]).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const area = band
    ? pts.map((p, i) => `${i ? 'L' : 'M'}${x(times[i]).toFixed(1)},${y(p.hi ?? p.v).toFixed(1)}`).join('') +
      pts
        .map((p, i) => [x(times[i]), y(p.lo ?? p.v)] as const)
        .reverse()
        .map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`)
        .join('') +
      'Z'
    : `${line}L${x(times[times.length - 1])},${H - pad.b}L${x(times[0])},${H - pad.b}Z`

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const svg = ref.current
    if (!svg) return
    const r = svg.getBoundingClientRect()
    const px = ((e.clientX - r.left) / r.width) * W
    let best = 0
    for (let i = 1; i < times.length; i++) if (Math.abs(x(times[i]) - px) < Math.abs(x(times[best]) - px)) best = i
    setHover(best)
  }

  const h = hover !== null ? pts[hover] : null
  return (
    <figure className="relative">
      <figcaption className="sr-only">{label}</figcaption>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-none select-none"
        role="img"
        aria-label={label}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke="#DDE6DA" strokeDasharray="3 4" />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" className="fill-muted font-mono text-[11px]">
              {format(v)}
            </text>
          </g>
        ))}
        {xticks.map((t, i) => (
          <text
            key={t}
            x={x(t)}
            y={H - 6}
            textAnchor={i === 0 ? 'start' : i === xticks.length - 1 ? 'end' : 'middle'}
            className="fill-muted font-mono text-[11px]"
          >
            {timeFormat(new Date(t))}
          </text>
        ))}
        {normal && (
          <rect
            x={pad.l}
            width={W - pad.l - pad.r}
            y={y(normal[1])}
            height={Math.max(0, y(normal[0]) - y(normal[1]))}
            fill="#9BC79F"
            fillOpacity="0.16"
          />
        )}
        {markers.map((m) => (
          <g key={m.label}>
            <line x1={x(m.t)} x2={x(m.t)} y1={pad.t} y2={H - pad.b} stroke="#B4442F" strokeDasharray="4 3" strokeOpacity="0.7" />
            <text x={x(m.t) + 4} y={pad.t + 10} className="fill-down font-mono text-[10px]">
              {m.label}
            </text>
          </g>
        ))}
        <path d={area} fill={color} fillOpacity={band ? 0.14 : normal ? 0 : 0.1} />
        <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
        {/* A line needs two readings: until then each one is a dot. */}
        {pts.length < 3 && pts.map((p, i) => <circle key={p.t} cx={x(times[i])} cy={y(p.v)} r="3.5" fill={color} />)}
        {h && hover !== null && (
          <g>
            <line x1={x(times[hover])} x2={x(times[hover])} y1={pad.t} y2={H - pad.b} stroke="#0F271A" strokeOpacity="0.25" />
            <circle cx={x(times[hover])} cy={y(h.v)} r="4" fill="white" stroke={color} strokeWidth="2" />
          </g>
        )}
      </svg>
      {h && hover !== null && (
        <div
          className="pointer-events-none absolute top-1 rounded-lg bg-forest px-3 py-2 text-xs text-white shadow-[var(--shadow-float)]"
          style={{
            left: `${(x(times[hover]) / W) * 100}%`,
            transform: x(times[hover]) > W * 0.7 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)',
          }}
        >
          <p className="font-mono text-white/60">{timeFormat(new Date(h.t))}</p>
          <p className="font-medium">
            {format(h.v)} {unit}
            {band && h.lo !== undefined && h.hi !== undefined && (
              <span className="text-white/60">
                {' '}
                ({format(h.lo)}–{format(h.hi)})
              </span>
            )}
          </p>
        </div>
      )}
    </figure>
  )
}
