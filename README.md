# Hong Kong Weather Analysis: station map, historical data and forecasts (draft)

A static site (HTML, CSS, vanilla JavaScript, hand-drawn SVG charts; Leaflet 1.9.4 is vendored in `vendor/leaflet/` for the map, no API key). Dark technical analysis-desk design.
Sections: status strip (now including the UV index), interactive Hong Kong weather-station map with station analysis panel, weather observations, weather warnings and special weather tips, weather radar imagery, astronomical tides, current briefing (with the full Local Weather Forecast), historical charts, historical data + future forecast, December records, sources.
Bilingual: Traditional Chinese (Hong Kong wording) and English. Use the 中文 / EN buttons in the fixed top bar.
The choice is saved in the browser (`localStorage` key `hk-weather-lang`). `?lang=tc` or `?lang=en` overrides it.
Otherwise the site follows the browser language and falls back to Traditional Chinese.

Open locally:

```bash
cd webapp-simple
python3 -m http.server 8765
# then open http://localhost:8765/
```

## Files

- `index.html`, `css/style.css`, `js/app.js`, `js/charts.js`, `js/i18n.js`, `js/map.js`, `js/observations.js`: the site (`js/map.js` = map and station panel; `js/observations.js` = Observations, Warnings, Radar, Tides and Local Weather Forecast sections).
- `data/observations.json`: snapshot of the official observation products used by the new sections (see below).
- `vendor/leaflet/`: Leaflet 1.9.4 (BSD 2-Clause). Basemap: Esri World Dark Gray Canvas (base + reference labels), attribution shown on the map.
- `data/regions.json`: region grouping used as a navigation aid (region, then place). Static; not touched by the updater.
- `data/stations.json`: station catalogue (bilingual names, official coordinates, station type), latest station readings, and a summary of the climate series available per station.
- `data/stations/climate/<CODE>.json`: yearly, monthly and recent daily climate series for one station (columnar format).
- `data/stations/manifest.json`: station-data sources, retrieval times (HKT) and failures.
- `scripts/station_data.py`: builds and refreshes the station data (called by `scripts/update_data.py`).
- `data/history_forecast.json`: everything the page draws (annual, monthly, recent daily, December extremes, 9-day forecast, outlooks, current weather, briefing, sources, update metadata).
- `data/archive/*.csv`: full cleaned HKO archives (daily 1884–latest, monthly, annual, normals). These are downloadable from the site folder.
- `data/update_status.json`: result of the last automatic update, product by product, with retrieval times in HKT.
- `scripts/update_data.py`: the update script (Python 3 standard library only).
- `scripts/observations_data.py`: downloads the observation products and writes `data/observations.json` (called by `scripts/update_data.py`).
- `.github/workflows/update-data.yml`: the scheduled GitHub Action that runs the script.

## Automatic data update

A scheduled GitHub Action (`.github/workflows/update-data.yml`) runs `scripts/update_data.py`. The script downloads official HKO products, refreshes the data files, and commits any changes to `data/` on `main`. The existing GitHub Pages deployment from `main` then publishes the new data. No manual rerun is needed.

**Schedule.** Six times a day: 07:17, 10:17, 13:17, 16:17, 19:17 and 22:17 HKT.
GitHub cron uses UTC, so the workflow says `17 23,2,5,8,11,14 * * *`.
It can also be started by hand with "Run workflow" (`workflow_dispatch`).
Each run makes about 15 small requests to HKO.

**What each run updates**

| Data | Official source |
|---|---|
| Daily observations (appends newly published days; fills blanks; accepts official revisions for the previous and current year) | HKO Daily Data for Single Element `https://www.hko.gov.hk/cis/individual_day/daily_YYYY.xml`; HKO Daily Extract `https://www.hko.gov.hk/cis/dailyExtract/dailyExtract_YYYYMM.xml` (current and previous month) |
| Monthly and annual series | HKO Monthly Extract `https://www.hko.gov.hk/cis/monthlyExtract/monthlyExtract.xml`; HKO Yearly Extract `https://www.hko.gov.hk/cis/yearlyExtract/yearlyExtract.xml` |
| 9-day forecast, with official forecast minimum (lower bound) and maximum (upper bound) | `https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=fnd&lang=en` / `lang=tc` |
| Current weather and warnings (briefing) | `https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread`, `dataType=warnsum` |
| Monthly Forecast and Seasonal Forecast (English and Chinese) | `https://www.hko.gov.hk/{en,tc}/wxinfo/month/month.htm`, `https://www.hko.gov.hk/{en,tc}/wxinfo/season/season.htm` |
| Annual Outlook status | `https://www.hko.gov.hk/{en,tc}/wxinfo/season/anlf.htm` |
| Latest station readings (temperature, humidity, wind, pressure, max/min since midnight, visibility, solar radiation, AWS latest readings, rainfall in the past hour) | `https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_*.csv`, `https://www.hko.gov.hk/wxinfo/awsgis/latestReadings_AWS1_v2.txt`, `https://data.weather.gov.hk/weatherAPI/opendata/hourlyRainfall.php` |
| Station climate series (yearly/monthly extracts; daily for the previous and current year; for rainfall-only/wind-only stations, monthly/annual computed from daily element data, refreshing only the previous and current year) | `https://www.hko.gov.hk/cis/aws/yearlyExtract/`, `monthlyExtract/`, `dailyExtract/`, `individual_day/` |
| Station catalogue and coordinates | `https://www.hko.gov.hk/en/cis/stn.htm` (and tc) |

The script then rebuilds `data/history_forecast.json`: recent daily values, December extremes, trend lines, year-to-date rainfall, the briefing text in both languages, and the sources table.
The retrieval time of each product is recorded in HKT in `data/update_status.json` and in the site's sources table. The site shows the time of the last automatic update in the Sources section.

**No invented numbers.** The script writes only values published by HKO.
- If a product cannot be downloaded or parsed, that product's previous data is kept. The failure is recorded in `data/update_status.json`, and the script exits with code 2. The workflow then fails visibly (a red run in the Actions tab). Data from the products that succeeded is still committed.
- Monthly and annual files are replaced only if the new file has at least as many rows as the old one.
- Outlook categories are accepted only if they are known HKO wording (for example "above-normal", "正常至偏高"). Otherwise the product is reported as failed.
- For the Annual Outlook, only text that is visible on the page is used. If HKO shows only "The annual outlook for 2027 will be available in March 2027.", the 2026 outlook is kept and marked "no longer shown on the HKO page".

**Setup and limitations**
- The workflow needs write access: Settings → Actions → General → Workflow permissions → "Read and write permissions". Without it, the commit step fails.
- If `index.html` is not at the repository root, set `working-directory` in the workflow to that folder.
- GitHub turns off scheduled workflows in public repositories after 60 days without repository activity. Re-enable the workflow in the Actions tab if that happens. Scheduled runs can also start late.
- HKO publishes products on different schedules. The 9-day forecast and current weather change several times a day. Daily climate values usually appear a day or more later. The Monthly and Yearly Extracts are updated monthly or yearly. The open-data daily climate series (CLMTEMP/CLMMAXT/CLMMINT) ended on 31 Oct 2026 when rechecked on 4 Dec 2026, so the job uses the Daily Data for Single Element and Daily Extract instead.
- Static reference data is not refreshed by the job: 1991–2020 normals, the extreme-value tables, tropical cyclone warning signal frequency, and HKO climate-change trend statements.
- The December-record statements in the briefing come from the HKO bulletin of 3 Dec 2026. They are shown only while the latest observed date is in December 2026.

## Station map

The map shows official HKO stations at the coordinates on the HKO "Information of Weather Station" page. Stations that appear only in the hourly-rainfall dataset use the coordinates of the HKO spatial dataset on the CSDI geoportal; Sai Wan Ho and Hong Kong Sea School use the HKO regional weather portal configuration. Clicking a station opens its latest readings, its daily/monthly/yearly climate charts (selectable variable) and its data coverage. The Observatory headquarters marker links to the long-term 1884–present series in the sections below. The HKO 9-day forecast is territory-wide, so station panels link to the Forecast section rather than showing a station forecast.

## Official observation products added (Observations, Warnings, Radar, Tides)

All values come from official HKO products. Nothing is estimated or interpolated. Each panel shows a small badge:
"Live from HKO" when the browser read the product directly from the official API, or "Snapshot <time> HKT" when it shows `data/observations.json`.
The official `weather.php` and `opendata.php` APIs send `Access-Control-Allow-Origin: *`, so the browser can read them live (re-checked every 10 minutes).
If a live read fails, the snapshot stays on screen.

| Feature | Official source | Live in browser? |
|---|---|---|
| UV index (King's Park), district rainfall (18 districts), regional temperatures, lightning occurrence, HQ humidity | `https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang={en,tc}` | yes |
| Local Weather Forecast (general situation, forecast period, forecast, outlook, tropical cyclone information, fire danger warning) | `https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=flw&lang={en,tc}` | yes |
| Warning Summary, Detailed Weather Warning Information, Special Weather Tips | `https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType={warnsum,warningInfo,swt}&lang={en,tc}` | yes |
| Latest 10-minute mean visibility (Central, Chek Lap Kok, Sai Wan Ho, Waglan Island) | `https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType=LTMV&lang={en,tc}&rformat=json` | yes |
| Lightning counts by region (cloud-to-ground, cloud-to-cloud) | `https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType=LHL&lang={en,tc}&rformat=json` | yes |
| Yesterday's weather and radiation level (incl. environmental gamma radiation dose rate, yesterday max/mean UV at King's Park) | `https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType=RYES&station={code}&lang={en,tc}&date={YYYYMMDD}` (34 station codes from the API documentation) | only if the snapshot is older than yesterday's bulletin |
| Hong Kong Heat Index (10-minute mean) | `https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/recent10_10min_hkhi.csv` and `..._uc.csv` | no (no CORS header) — snapshot |
| Wet Bulb Globe Temperature (60-minute mean) | `https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/recent10_60min_wbgt.csv` and `..._uc.csv` | no (no CORS header) — snapshot |
| Astronomical tides: hourly heights (HHOT) and high/low times and heights (HLT), 14 tide stations, current and next month | `https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType={HHOT,HLT}&rformat=json&station={code}&year={YYYY}&month={M}` | yes |
| Weather radar images (64 km 3 km height, 64 km 2 km height, 128 km, 256 km) | image list `https://www.hko.gov.hk/wxinfo/radars/temp_json/nradar_img.json` (used by the official radar pages); images `https://www.hko.gov.hk/wxinfo/radars/rad_*_png/*.jpg` | images yes (`<img>`); the list no (no CORS header) — snapshot |

Notes
- UV index: when HKO returns a blank `uvindex`, the page says there is no official UV reading.
- Warnings: when `warnsum`, `warningInfo` or `swt` are empty, the Warnings section says that no official warning / special tip is in force.
- Lightning: counts by region only; HKO does not publish strike locations, and none are shown. The `lightning` item of the Current Weather Report is shown when HKO includes it.
- Tides are official astronomical tide predictions (天文潮汐), not observed water levels. In the high/low table, "high" / "low" is decided by comparing each official turning point with its neighbours; the times and heights are HKO values.
- Radar: the image list has no fixed "latest image" URL and no CORS header, so the updater stores the list of official frame URLs with their HKT times. The snapshot can lag the newest HKO image by up to a few hours (the job runs six times a day). No radar image files are stored in the repository.
- Satellite imagery was not added: the image-list script referenced by the official satellite page contained only frames from June 2020 when checked on 4 Dec 2026.
- Map marker colour: besides temperature, past-hour rainfall, wind and station type, the toolbar now offers gust, humidity, pressure (MSLP), visibility, solar radiation and heat index from `data/stations.json`. Visibility is published as text such as "30 km"; the number is read for the colour only.
- Failure handling: if an observation product cannot be downloaded or parsed, its previous snapshot in `data/observations.json` is kept, the failure is recorded in `data/update_status.json` (product `obs_<name>`), and `scripts/update_data.py` exits with code 2.
- The Local Weather Forecast (`flw`) is now refreshed by the job and written into the briefing data (`current.local_forecast_*`, `current.outlook_*`).

## Region picker, place analysis and combined chart

**Region, then place.** The station panel starts with region chips: 全部 / All, 香港島 / Hong Kong Island, 九龍 / Kowloon, 新界東 / Eastern New Territories, 新界西 / Western New Territories, 離島 / Islands, 離岸及高山 / Offshore and hilltop. Choosing a region filters the station list and dims the other markers on the map. The grouping is defined in `data/regions.json` (`regions[].stations` and `assignment` code → region, bilingual names, notes for stations whose grouping is not obvious). It is a navigation aid only: it is not an official HKO district scheme and no boundaries are drawn on the map. Every one of the 88 mapped stations is in exactly one region (Hong Kong Island 15, Kowloon 11, Eastern New Territories 22, Western New Territories 21, Islands 14, Offshore and hilltop 5). Search still looks across all regions; choosing a search result opens that place and moves the region filter to its region (unless "All" is selected). The station detail shows its region and has "Open place analysis" and "Add to comparison" buttons.

**Place analysis (`#place`).** Selecting a place (map marker, co-located chooser, list, picker, search or `#station=CODE`) fills the Place analysis section:
- latest official readings for that station;
- charts of the station's official climate series (daily / monthly / yearly tabs, selectable variable) with the data-coverage table;
- a short analysis: coverage and source type, the latest year with a complete value, the average over that station's own complete years, the latest 10 complete years against the earlier complete years (when there are at least 15 complete years), the highest and lowest yearly values, and a summary table for annual mean temperature, annual rainfall and annual mean wind speed where available. Averages are computed by this site from the station's own HKO values and labelled as computed; values flagged incomplete and clearly implausible values (HKA 1997 yearly extract) are excluded from these averages but plotted as published with a note.
- The Observatory headquarters uses the territory-wide 1884–present record and is compared with the official 1991–2020 normals; other stations are compared only with their own record.
- Stations without a climate file (hourly-rainfall-only stations, Sai Wan Ho, Hong Kong Sea School) show their latest readings and state that no long-term official climate series is available.
- The 9-day forecast and outlooks are territory-wide; the section links to them with that note.

**Combined chart.** Below the place analysis, up to 4 places can be overlaid on one chart for the same official element: mean temperature, mean daily maximum / minimum temperature, total rainfall, mean wind speed, mean relative humidity, mean pressure, at yearly, monthly or daily scale. Places are added from the region/place selectors or from "Add to comparison" buttons and removed with ✕ on the chip. A place without that element is shown as a dashed chip with a note and is not drawn. Lines are drawn only where a station has official data, and gaps inside a record (e.g. headquarters 1940–1946) break the line. Incomplete values are marked with amber dots. The comparison is stored in the hash (`#station=SHA&cmp=KP,HKO&cel=tmean&csc=yearly`), and the top-nav links keep this state.
