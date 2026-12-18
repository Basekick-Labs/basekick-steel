'use client'

import { useEffect, useRef } from 'react'

/**
 * The heatmap's 8,760 cells painted on a canvas: one character per cell
 * (day-major, 24 hours each; '0'..'7' into the ramp), so the page carries
 * ~9 KB instead of 8,760 SVG rects.
 */
export function HeatCanvas({ cells, ramp, today, label }: { cells: string; ramp: string[]; today: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const days = cells.length / 24
  const cw = 3
  const ch = 9
  useEffect(() => {
    const cv = ref.current
    const g = cv?.getContext('2d')
    if (!cv || !g) return
    for (let d = 0; d < days; d++)
      for (let h = 0; h < 24; h++) {
        g.fillStyle = ramp[cells.charCodeAt(d * 24 + h) - 48] ?? ramp[0]
        g.fillRect(d * cw, h * ch, cw, ch)
      }
    if (today >= 0) {
      g.strokeStyle = '#B4442F'
      g.lineWidth = 1.5
      g.strokeRect(today * cw - 0.75, 0.75, cw + 1.5, 24 * ch - 1.5)
    }
  }, [cells, ramp, today, days])
  return <canvas ref={ref} width={days * cw} height={24 * ch} role="img" aria-label={label} className="block h-auto w-full" />
}
