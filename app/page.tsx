import { connection } from 'next/server'
import { NowPanel } from '@/components/now-panel'
import { Heatmap, Months } from '@/components/year'
import { cursor, dayView, yearViews } from '@/lib/energy'

export default async function Page() {
  await connection()
  const c = cursor()
  const day = await dayView(c).catch(() => null)
  const { heat, months: month } = yearViews()
  return (
    <div className="relative">
      <div aria-hidden="true" className="sky-wash pointer-events-none absolute inset-x-0 top-0 h-80" />
      <div aria-hidden="true" className="dot-field pointer-events-none absolute inset-x-0 top-0 h-80" />
      <div className="relative mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6">
        <p className="mb-3 flex items-center gap-2.5 font-mono text-xs uppercase tracking-[0.16em] text-accent">
          <span aria-hidden="true" className="h-[7px] w-[7px] rounded-full bg-accent" />
          Real plant data · Arc demo
        </p>
        <h1 className="max-w-3xl text-balance text-3xl font-semibold tracking-[-0.03em] text-ink md:text-[2.4rem] md:leading-[1.1]">
          A steel plant’s electricity, this day in 2018.
        </h1>
        <p className="mb-8 mt-3 max-w-3xl text-pretty text-body">
          DAEWOO Steel in Gwangyang, South Korea, metered every 15 minutes for all of 2018: 35,040 readings of energy, reactive
          power, CO₂ and power factor, now in Arc. This page plays today’s date in 2018 at the plant’s own clock, a quarter hour at a
          time, against what a typical day looks like.
        </p>
        <NowPanel initial={day} />
        <div className="mt-6 space-y-6">
          {heat ? (
            <Heatmap data={heat.data} today={c.dayStart.toISOString().slice(0, 10)} ms={heat.ms} sql={heat.sql} />
          ) : (
            <p className="card p-6 text-sm text-muted">
              Arc is reading the whole year (35,040 rows across 8,760 hourly partitions); the heatmap and months appear here once
              it has, then stay.
            </p>
          )}
          {month && <Months data={month.data} ms={month.ms} sql={month.sql} />}
        </div>
      </div>
    </div>
  )
}
