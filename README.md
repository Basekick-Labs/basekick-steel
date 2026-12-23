# Steel plant energy

A real steel plant's electricity, every 15 minutes through 2018, replayed on this day of the year. It runs on [Basekick](https://basekick.ai) with an [Arc](https://basekick.ai/docs/databases#arc) time-series database.

- **The data:** DAEWOO Steel Co. in Gwangyang, South Korea: 35,040 readings of energy (kWh), reactive power, CO₂, power factor and the plant's load type (light, medium, maximum). [UCI Machine Learning Repository, "Steel Industry Energy Consumption"](https://archive.ics.uci.edu/dataset/851/steel+industry+energy+consumption), CC BY 4.0.
- **This day in 2018:** the page maps today's date and time at the plant (Korea) onto the same moment in 2018. It shows the day so far, a quarter hour at a time, against a typical day for that weekday.
- **The year:** a day × hour heatmap of all 8,760 hours, and each month's energy, CO₂, peak demand and power factor. All of it is computed in Arc.

## How it uses Arc

- **Write once:** a signed task (`POST /_basekick/load`) writes the year as line protocol, 5,000 lines a request, into the Arc database `steel` (measurement `energy`, tags `load_type` and `week_status`). A complete year is skipped, so a reload never duplicates points.
- **Shared database:** this Arc database is shared with the [plant control room](https://github.com/Basekick-Labs/basekick-plant), which uses the database `tep`. One Arc, two apps, two databases.
- **Reads:**
  - The day so far is re-read each quarter hour.
  - The typical day, heatmap and months never change, so each is read once per process, and kept only if complete.
  - The page shows Arc's time for each query.

Times are the plant's own clock, stored as given at the start of each interval. The source labels each interval's end, and its "00:00" rows close the previous day.

## Build yours on Basekick

This dashboard is one app on a shared Arc database. Your coding agent can ship the same on Basekick: apps, Postgres, Redis, Arc and scheduled tasks, from the CLI or its MCP server.

**[Get early access at basekick.ai](https://basekick.ai/#early-access)**, then read [the docs](https://basekick.ai/docs) to deploy your first app.

## Environment

| Variable | Set by |
|---|---|
| `ARC_URL`, `ARC_TOKEN` | the Arc database's internal URL and token: `basekick app env set <app> --var ARC_URL=env:ARC_URL --var ARC_TOKEN=env:ARC_TOKEN` |
| `BASEKICK_DB_CA_FILE` | Basekick: the region's CA, which the Arc client verifies TLS against |
| `BASEKICK_TASK_SECRET`, `BASEKICK_APP_ID` | Basekick: they verify the load task's calls |

The task: `task create --app <app> --name load --schedule "0 3 * * *" --path /_basekick/load`, then `task run` for the first load.

## Credit

Sathishkumar V E, Changsun Shin, Yongyun Cho, "Efficient energy consumption prediction model for a data analytic-enabled industry building in a smart city", *Building Research & Information* 49(1), 2021. Data via the UCI repository, CC BY 4.0. The CSV here is the same data, with times moved to the interval start and the columns renamed.

## License

The code is MIT-licensed: see [LICENSE](LICENSE). Bundled data, fonts and models keep their own licences, which ship next to them.
