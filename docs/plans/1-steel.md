# Steel plant energy

The second industrial demo (2026-12-18), after the plant control room.

## Facts read off the data

- **Span:** 2018-01-01 00:15 to 2019-01-01 00:00, labelled at each interval's end. 35,040 rows, every 15 minutes, no gaps.
- **Totals:** 960 MWh and 404 t CO₂ for the year. The peak interval is 157 kWh, on 2018-11-22 at 09:45.
- **Weekly shape:** two shifts with a lunch dip. Saturdays run at about half, and Sundays use about 724 kWh against about 3,200 on weekdays.
- **Holidays:** the plant nearly stops for the Lunar New Year (Feb 14–17), a summer break (Aug 1–4) and Chuseok (Sep 24–26).
- **Power factor:** lagging power factor is below 90% in 55% of intervals.

## Shape

- **Project:** `industrial`. The app `steel` (small) shares `industrial-arc` with the plant demo: Arc database `steel`, measurement `energy`.
- **Task `load`:** daily `0 3 * * *`. It writes the year once and re-counts for up to 30 s before calling it partial (Arc buffers writes). It never rewrites.
- **Page:** "this day in 2018" at plant time, the day's 15-minute bars against the typical weekday, the year heatmap and the months.
- **Cost:** app $5 plus task $1. The Arc is shared, so it adds nothing.
