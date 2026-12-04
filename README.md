# Hong Kong Weather Desk

A static briefing of an official Hong Kong Observatory snapshot.

**Collected:** 13:30 HKT, Friday 4 December 2026  
**Repository:** https://github.com/kingtmc314/hong-kong-weather  
**Site:** https://kingtmc314.github.io/hong-kong-weather/

Publishing uses GitHub Pages from the `main` branch, folder `/` (root). The site files are already on `main`. Turning Pages on is a repository administration setting.

The page loads the files in `data/` in the browser. It does not update, and it is not affiliated with the Hong Kong Observatory. For a warning issued after this snapshot, use [hko.gov.hk](https://www.hko.gov.hk/en/index.html).

## What the briefing shows

- **3 December 2026:** Observatory daily maximum **28.9°C**. HKO’s press bulletin at 18:45 HKT called this the highest December temperature on record since 1884. The previous December record was 28.7°C, on 1 December 1953 and 12 December 2023.
- **Daily mean, separately:** 25.1°C on 3 December is above the highest December daily mean in HKO’s daily series through 2025 (24.8°C on 4 December 2018). That comparison is from HKO data. The bulletin confirmed the daily maximum only.
- **4 December at the snapshot:** cloudy and dry, about 25°C (25°C in the 13:00 report, 24.8°C at 13:20). No warnings in force. Tropical cyclone track list: NIL.
- **Forecast issued 11:30 HKT:** highs of 27–28°C and lows of 24–25°C through Tuesday 8 December, then a midweek cold front. Friday 11 December is forecast at 17–21°C.
- Regional automatic weather station readings, the 9-day forecast against December 1991–2020 normals, recent days, January–November 2026 temperature and rainfall against normals, the winter 2026/27 seasonal outlook, and Quarry Bay predicted tides for 4–13 December.

## Data files

| File | What it is |
| --- | --- |
| `data/hk_weather_hko.json` | Full snapshot, with source URLs and HKT timestamps |
| `data/aws_observations.csv` | Automatic weather station readings |
| `data/nine_day_forecast.csv` | 9-day forecast issued 11:30 HKT on 4 December 2026 |
| `data/daily_extract_nov_dec_2026.csv` | HKO Daily Extract for November and 1–3 December 2026 |
| `data/monthly_2026_vs_normals.csv` | January–November 2026 against 1991–2020 normals |
| `data/tides_quarry_bay_4_13_dec_2026.csv` | Predicted Quarry Bay tide extrema, chart datum |
| `data/analysis_notes.md` | Notes written with this snapshot |

Figures come from Hong Kong Observatory products on hko.gov.hk and data.weather.gov.hk, and from HKO’s press weather bulletin on info.gov.hk. Differences calculated on the page are labelled as calculations.
