# Hong Kong Weather Analysis: station map, historical data and forecasts

A static site (HTML, CSS, vanilla JavaScript, hand-drawn SVG charts; Leaflet 1.9.4 is vendored in `vendor/leaflet/` for the map, no API key). Dark technical analysis-desk design.
Sections: status strip, interactive Hong Kong weather-station map with station analysis panel, current briefing, historical charts, historical data + future forecast, December records, sources.
Bilingual: Traditional Chinese (Hong Kong wording) and English. Use the 中文 / EN buttons in the fixed top bar.
The choice is saved in the browser (`localStorage` key `hk-weather-lang`). `?lang=tc` or `?lang=en` overrides it.
Otherwise the site follows the browser language and falls back to Traditional Chinese.

**Owner:** kingtmc314  
**Repository:** https://github.com/kingtmc314/hong-kong-weather  
**Site:** https://kingtmc314.github.io/hong-kong-weather/

GitHub Pages serves this site from the `main` branch, folder `/` (root).

Open locally from the repository root:

```bash
python3 -m http.server 8765
# then open http://localhost:8765/
```

## Files

- `index.html`, `css/style.css`, `js/app.js`, `js/charts.js`, `js/i18n.js`, `js/map.js`: the site (`js/map.js` = map and station panel).
- `vendor/leaflet/`: Leaflet 1.9.4 (BSD 2-Clause). Basemap: Esri World Dark Gray Canvas (base + reference labels), attribution shown on the map.
- `data/stations.json`: station catalogue (bilingual names, official coordinates, station type), latest station readings, and a summary of the climate series available per station.
- `data/stations/climate/<CODE>.json`: yearly, monthly and recent daily climate series for one station (columnar format).
- `data/stations/manifest.json`: station-data sources, retrieval times (HKT) and failures.
- `scripts/station_data.py`: builds and refreshes the station data (called by `scripts/update_data.py`).
- `data/history_forecast.json`: everything the page draws (annual, monthly, recent daily, December extremes, 9-day forecast, outlooks, current weather, briefing, sources, update metadata).
- `data/archive/*.csv`: full cleaned HKO archives (daily 1884–latest, monthly, annual, normals). These are downloadable from the site folder.
- `data/update_status.json`: result of the last automatic update, product by product, with retrieval times in HKT.
- `scripts/update_data.py`: the update script (Python 3 standard library only).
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
- The Local Weather Forecast text (`flw`) is not refreshed; the site does not display it.

## Station map

The map shows official HKO stations at the coordinates on the HKO "Information of Weather Station" page. Stations that appear only in the hourly-rainfall dataset use the coordinates of the HKO spatial dataset on the CSDI geoportal; Sai Wan Ho and Hong Kong Sea School use the HKO regional weather portal configuration. Clicking a station opens its latest readings, its daily/monthly/yearly climate charts (selectable variable) and its data coverage. The Observatory headquarters marker links to the long-term 1884–present series in the sections below. The HKO 9-day forecast is territory-wide, so station panels link to the Forecast section rather than showing a station forecast.
