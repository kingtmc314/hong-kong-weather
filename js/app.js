(function () {
  "use strict";

  const FILES = {
    json: "data/hk_weather_hko.json",
    aws: "data/aws_observations.csv",
    forecast: "data/nine_day_forecast.csv",
    daily: "data/daily_extract_nov_dec_2026.csv",
    monthly: "data/monthly_2026_vs_normals.csv",
    tides: "data/tides_quarry_bay_4_13_dec_2026.csv",
    notes: "data/analysis_notes.md"
  };

  const HIGH_GROUND = new Set(["Tai Mo Shan", "Tate's Cairn", "Ngong Ping", "The Peak"]);

  const STATION_LABELS = {
    HKO: "Hong Kong Observatory",
    ChekLapKok: "Chek Lap Kok",
    CheungChau: "Cheung Chau",
    HappyValley: "Happy Valley",
    HongKongPark: "Hong Kong Park",
    KaiTakRunwayPark: "Kai Tak Runway Park",
    KingsPark: "King's Park",
    KowloonCity: "Kowloon City",
    KwunTong: "Kwun Tong",
    LauFauShan: "Lau Fau Shan",
    SaiKung: "Sai Kung",
    ShaTin: "Sha Tin",
    ShamShuiPo: "Sham Shui Po",
    ShauKeiWan: "Shau Kei Wan",
    ShekKong: "Shek Kong",
    Stanley: "Stanley",
    TaKwuLing: "Ta Kwu Ling",
    TaiMeiTuk: "Tai Mei Tuk",
    TaiPo: "Tai Po",
    TseungKwanO: "Tseung Kwan O",
    TsingYi: "Tsing Yi",
    TsuenWanHoKoon: "Tsuen Wan Ho Koon",
    TsuenWanShingMunValley: "Tsuen Wan Shing Mun Valley",
    TuenMun: "Tuen Mun",
    WongChukHang: "Wong Chuk Hang",
    WongTaiSin: "Wong Tai Sin",
    YuenLongPark: "Yuen Long Park"
  };

  const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  const app = document.getElementById("app");
  let stationRows = [];
  let stationFilter = "all";

  function e(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[ch]));
  }

  function asset(path) {
    return new URL(path, document.baseURI).href;
  }

  async function fetchText(path) {
    const response = await fetch(asset(path));
    if (!response.ok) throw new Error(path + " (" + response.status + ")");
    return response.text();
  }

  function parseCSV(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i += 1;
          } else {
            quoted = false;
          }
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n") {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else if (ch !== "\r") {
        cell += ch;
      }
    }
    if (cell.length || row.length) {
      row.push(cell);
      rows.push(row);
    }
    const headers = rows.shift() || [];
    return rows
      .filter((cells) => cells.some((value) => value !== ""))
      .map((cells) => {
        const record = {};
        headers.forEach((header, index) => {
          record[header] = cells[index] ?? "";
        });
        return record;
      });
  }

  function blank(value) {
    return value === null || value === undefined || value === "";
  }

  function dash(value) {
    return blank(value) ? "—" : String(value);
  }

  function round1(value) {
    return (Math.round(Number(value) * 10) / 10).toFixed(1);
  }

  function signed1(value) {
    const rounded = round1(value);
    return Number(value) > 0 ? "+" + rounded : rounded;
  }

  function tempText(value) {
    if (blank(value)) return "—";
    const number = Number(value);
    if (!Number.isFinite(number)) return String(value);
    return Number.isInteger(number) ? String(number) : number.toFixed(1);
  }

  function climate(value) {
    if (value === "Trace") return "Trace";
    if (blank(value)) return "—";
    const number = Number(value);
    if (!Number.isFinite(number)) return String(value);
    return number.toFixed(1);
  }

  function rangeText(min, max, unit) {
    const a = tempText(min);
    const b = tempText(max);
    const suffix = unit || "";
    return a === b ? a + suffix : a + "–" + b + suffix;
  }

  function longDate(iso) {
    const parts = String(iso).split("-");
    if (parts.length < 3) return String(iso);
    return Number(parts[2]) + " " + MONTHS[Number(parts[1]) - 1] + " " + parts[0];
  }

  function shortMonthDay(iso) {
    const parts = String(iso).split("-");
    return Number(parts[2]) + " " + MONTHS[Number(parts[1]) - 1].slice(0, 3);
  }

  function weekdayFromAnchor(iso, anchorDate, anchorWeekday) {
    const anchorIndex = WEEKDAYS.indexOf(anchorWeekday);
    const delta = Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse(anchorDate + "T00:00:00Z")) / 86400000);
    return WEEKDAYS[(anchorIndex + delta + 70) % 7];
  }

  function uniqueValues(rows, key) {
    return [...new Set(rows.map((row) => row[key]).filter((value) => !blank(value)))];
  }

  function sameNumber(left, right) {
    if (blank(left) && (right === undefined || right === null || right === "")) return true;
    if (blank(left) || right === undefined || right === null || right === "") return false;
    if (String(left) === String(right)) return true;
    const a = Number(left);
    const b = Number(right);
    return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-9;
  }

  function labelStation(prefix) {
    const key = prefix.replace(/Readings$/, "");
    return STATION_LABELS[key] || key.replace(/([a-z])([A-Z])/g, "$1 $2");
  }

  function yesterdayStations(report) {
    const byName = new Map();
    Object.entries(report).forEach(([key, value]) => {
      const match = key.match(/^(.*)(MaxTemp|MinTemp)$/);
      if (!match) return;
      const name = labelStation(match[1]);
      if (!byName.has(name)) byName.set(name, { station: name, max: "", min: "" });
      byName.get(name)[match[2] === "MaxTemp" ? "max" : "min"] = value;
    });
    return [...byName.values()].sort((a, b) => Number(b.max) - Number(a.max) || a.station.localeCompare(b.station));
  }

  function toneForMax(max) {
    const value = Number(max);
    if (value >= 27) return "hot";
    if (value <= 22) return "cool";
    return "turn";
  }

  function warningsAreClear(warnings) {
    const summaryEmpty = !warnings.warning_summary || Object.keys(warnings.warning_summary).length === 0;
    const infoEmpty = !warnings.warning_information || Object.keys(warnings.warning_information).length === 0;
    const tips = warnings.special_weather_tips && warnings.special_weather_tips.swt;
    const tipsEmpty = !tips || tips.length === 0;
    const noFire = blank(warnings.fire_danger_warning_in_local_forecast);
    const noTc = blank(warnings.tropical_cyclone_info_in_local_forecast);
    const nil = String(warnings.tropical_cyclone_track_list || "").trim().toUpperCase() === "NIL";
    return { summaryEmpty, infoEmpty, tipsEmpty, noFire, noTc, nil, clear: summaryEmpty && infoEmpty && tipsEmpty && noFire && noTc && nil };
  }

  function formatLightningPeriod(period) {
    const match = String(period).match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/);
    if (!match) return String(period);
    return match[1] + "-" + match[2] + "-" + match[3] + " " + match[4] + ":" + match[5] + "–" + match[9] + ":" + match[10] + " HKT";
  }

  function windText(row) {
    if (blank(row.wind_direction) && blank(row.wind_mean_kmh) && blank(row.wind_gust_kmh)) return "—";
    const parts = [];
    if (!blank(row.wind_direction)) parts.push(row.wind_direction);
    if (!blank(row.wind_mean_kmh)) parts.push(row.wind_mean_kmh + " km/h");
    let text = parts.join(" ");
    if (!blank(row.wind_gust_kmh)) text += (text ? ", " : "") + "gust " + row.wind_gust_kmh;
    return text;
  }

  function groupSource(source) {
    const name = source.name;
    if (name.includes("Press")) return "Press bulletins";
    if (name.includes("Seasonal")) return "Seasonal outlook";
    if (/tide|Tropical/i.test(name)) return "Tides and tropical cyclones";
    if (name.includes("Forecast")) return "Forecasts";
    if (/Warning|Special Weather|Current Weather|Rainfall|Regional|visibility|Lightning|Yesterday/i.test(name)) return "Observations";
    return "Climate and records";
  }

  function compareRows(label, leftRows, rightRows, pairs) {
    const mismatches = [];
    const count = Math.max(leftRows.length, rightRows.length);
    if (leftRows.length !== rightRows.length) {
      mismatches.push("row count " + leftRows.length + " vs " + rightRows.length);
    }
    const limit = Math.min(leftRows.length, rightRows.length);
    for (let i = 0; i < limit; i += 1) {
      pairs.forEach(([leftKey, rightKey]) => {
        if (!sameNumber(leftRows[i][leftKey], rightRows[i][rightKey])) {
          mismatches.push("row " + (i + 1) + " " + leftKey + ": " + leftRows[i][leftKey] + " vs " + rightRows[i][rightKey]);
        }
      });
    }
    return { label, compared: count, mismatches: mismatches.slice(0, 6), mismatchCount: mismatches.length };
  }

  function stationChecks(csvRows, jsonRows) {
    const jsonByName = new Map(jsonRows.map((row) => [row.station, row]));
    const mismatches = [];
    csvRows.forEach((row) => {
      const other = jsonByName.get(row.station);
      if (!other) {
        mismatches.push(row.station + " missing from JSON");
        return;
      }
      ["temperature_c", "relative_humidity_pct", "mslp_hpa", "wind_mean_kmh", "wind_gust_kmh", "rainfall_past_hour_mm"].forEach((key) => {
        if (!sameNumber(row[key], other[key])) mismatches.push(row.station + " " + key);
      });
    });
    if (csvRows.length !== jsonRows.length) mismatches.push("station count " + csvRows.length + " vs " + jsonRows.length);
    return { label: "Automatic weather stations", compared: csvRows.length, mismatches: mismatches.slice(0, 6), mismatchCount: mismatches.length };
  }

  function buildChecks(data, csv) {
    const checks = [stationChecks(csv.aws, data.current_conditions.automatic_weather_stations)];
    checks.push(compareRows("9-day forecast", csv.forecast, data.nine_day_forecast.days, [
      ["date", "date"],
      ["min_temp_c", "min_temp_c"],
      ["max_temp_c", "max_temp_c"],
      ["min_rh_pct", "min_rh_pct"],
      ["max_rh_pct", "max_rh_pct"],
      ["probability_of_significant_rain", "probability_of_significant_rain"],
      ["weather", "weather"]
    ]));
    const dailyJson = data.recent_daily.november_2026.days.concat(data.recent_daily.december_2026.days).map((day, index) => {
      const month = index < data.recent_daily.november_2026.days.length ? "2026-11" : "2026-12";
      return Object.assign({ month, day: day.day }, day);
    });
    checks.push(compareRows("Daily extract", csv.daily, dailyJson, [
      ["month", "month"],
      ["day", "day"],
      ["abs_daily_max_c", "abs_daily_max_c"],
      ["daily_mean_c", "daily_mean_c"],
      ["abs_daily_min_c", "abs_daily_min_c"],
      ["total_rainfall_mm", "total_rainfall_mm"]
    ]));
    checks.push(compareRows("Monthly 2026", csv.monthly, data.monthly_2026_vs_normals.months, [
      ["month", "month"],
      ["monthly_mean_c", "monthly_mean_c"],
      ["normal_monthly_mean_c", "normal_monthly_mean_c"],
      ["mean_anomaly_c", "mean_anomaly_c"],
      ["rainfall_mm", "rainfall_mm"],
      ["normal_rainfall_mm", "normal_rainfall_mm"]
    ]));
    const tideJson = data.tides_quarry_bay.days.flatMap((day) => day.extrema.map((item) => ({
      date: day.date,
      time_hkt: item.time_hkt,
      height_m_chart_datum: item.height_m
    })));
    checks.push(compareRows("Quarry Bay tides", csv.tides, tideJson, [
      ["date", "date"],
      ["time_hkt", "time_hkt"],
      ["height_m_chart_datum", "height_m_chart_datum"]
    ]));
    return checks;
  }

  function filteredStations() {
    const query = (document.getElementById("station-search")?.value || "").trim().toLowerCase();
    let rows = stationRows.filter((row) => row.station.toLowerCase().includes(query));
    if (stationFilter === "warm") rows = rows.filter((row) => row.temperature_c !== "" && Number(row.temperature_c) >= 26);
    if (stationFilter === "high") rows = rows.filter((row) => HIGH_GROUND.has(row.station));
    if (stationFilter === "wind") rows = rows.filter((row) => row.wind_mean_kmh !== "" && Number(row.wind_mean_kmh) >= 30);
    if (stationFilter === "rain") rows = rows.filter((row) => row.rainfall_past_hour_mm !== "");
    const sort = document.getElementById("station-sort")?.value || "temp-desc";
    const numbered = rows.map((row, index) => Object.assign({ sourceIndex: stationRows.indexOf(row) }, row));
    const missingLast = (key, direction) => (a, b) => {
      const aBlank = blank(a[key]);
      const bBlank = blank(b[key]);
      if (aBlank && bBlank) return a.station.localeCompare(b.station);
      if (aBlank) return 1;
      if (bBlank) return -1;
      const diff = Number(a[key]) - Number(b[key]);
      return direction === "asc" ? diff : -diff;
    };
    if (sort === "temp-desc") numbered.sort(missingLast("temperature_c", "desc"));
    else if (sort === "temp-asc") numbered.sort(missingLast("temperature_c", "asc"));
    else if (sort === "wind-desc") numbered.sort(missingLast("wind_mean_kmh", "desc"));
    else if (sort === "name") numbered.sort((a, b) => a.station.localeCompare(b.station));
    else numbered.sort((a, b) => a.sourceIndex - b.sourceIndex);
    return numbered;
  }

  function renderStationTable() {
    const body = document.getElementById("station-body");
    const count = document.getElementById("station-count");
    if (!body) return;
    const rows = filteredStations();
    count.textContent = "Showing " + rows.length + " of " + stationRows.length + " stations";
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="7">No stations match.</td></tr>';
      return;
    }
    body.innerHTML = rows.map((row) => {
      const high = HIGH_GROUND.has(row.station) ? " · high ground" : "";
      return "<tr>" +
        "<th scope=\"row\">" + e(row.station) + (high ? "<span class=\"muted\">" + e(high) + "</span>" : "") + "</th>" +
        "<td>" + e(dash(row.temperature_c)) + "</td>" +
        "<td>" + e(dash(row.relative_humidity_pct)) + "</td>" +
        "<td>" + e(dash(row.mslp_hpa)) + "</td>" +
        "<td>" + e(windText(row)) + "</td>" +
        "<td>" + e(dash(row.visibility_10min_mean)) + "</td>" +
        "<td>" + e(dash(row.rainfall_past_hour_mm)) + "</td>" +
        "</tr>";
    }).join("");
  }

  function listItems(items) {
    return "<ul>" + items.map((item) => "<li>" + item + "</li>").join("") + "</ul>";
  }

  function rankedTemps(rows, direction, count) {
    return rows
      .filter((row) => row.temperature_c !== "")
      .slice()
      .sort((a, b) => direction * (Number(a.temperature_c) - Number(b.temperature_c)) || a.station.localeCompare(b.station))
      .slice(0, count);
  }

  function render(data, csv, checks, csvError) {
    const records = data.december_records;
    const current = data.current_conditions;
    const report = current.current_weather_report;
    const hko = current.automatic_weather_stations.find((row) => row.station === "Hong Kong Observatory") || {};
    const local = data.local_forecast;
    const forecast = data.nine_day_forecast;
    const days = forecast.days;
    const byDate = Object.fromEntries(days.map((day) => [day.date, day]));
    const anchor = days[0];
    const hotDays = days.filter((day) => day.date >= "2026-12-05" && day.date <= "2026-12-08");
    const hotMax = rangeText(Math.min(...hotDays.map((day) => day.max_temp_c)), Math.max(...hotDays.map((day) => day.max_temp_c)));
    const hotMin = rangeText(Math.min(...hotDays.map((day) => day.min_temp_c)), Math.max(...hotDays.map((day) => day.min_temp_c)));
    const friday = byDate["2026-12-11"];
    const tuesday = byDate["2026-12-08"];
    const wednesday = byDate["2026-12-09"];
    const dec = data.recent_daily.december_2026;
    const nov = data.recent_daily.november_2026;
    const decNormal = dec.normal;
    const early = dec.mean_total;
    const warningState = warningsAreClear(data.warnings);
    const yday = data.yesterday_3_dec;
    const yStations = yesterdayStations(yday);
    const months = data.monthly_2026_vs_normals.months;
    const above = months.filter((month) => Number(month.mean_anomaly_c) > 0);
    const below = months.filter((month) => Number(month.mean_anomaly_c) < 0);
    const anomalyLeaders = months.slice().sort((a, b) => Number(b.mean_anomaly_c) - Number(a.mean_anomaly_c)).slice(0, 3);
    const rainDiffs = months.map((month) => Object.assign({}, month, { diff: Number(month.rainfall_mm) - Number(month.normal_rainfall_mm) }));
    const wettestDeparture = rainDiffs.slice().sort((a, b) => b.diff - a.diff)[0];
    const driestDeparture = rainDiffs.slice().sort((a, b) => a.diff - b.diff)[0];
    const monthRainSum = months.reduce((sum, month) => sum + Number(month.rainfall_mm), 0);
    const ytd = Number(yday.HKOReadingsAccumRainfall);
    const ytdAverage = Number(yday.HKOReadingsAvgRainfall);
    const monthRainAgrees = Math.abs(monthRainSum - ytd) < 0.05 && Number(early.total_rainfall_mm) === 0;

    const tempTimes = uniqueValues(csv.aws, "temperature_time_hkt");
    const windTimes = uniqueValues(csv.aws, "wind_time_hkt");
    const rainTimes = uniqueValues(csv.aws, "rainfall_hour_ending_hkt");
    const visTimes = uniqueValues(csv.aws, "visibility_time_hkt");
    const rainRows = csv.aws.filter((row) => row.rainfall_past_hour_mm !== "");
    const rainAllZero = rainRows.length > 0 && rainRows.every((row) => Number(row.rainfall_past_hour_mm) === 0);
    const warmest = rankedTemps(csv.aws, -1, 4);
    const coolest = rankedTemps(csv.aws, 1, 4);
    const windiest = csv.aws.filter((row) => row.wind_mean_kmh !== "").slice().sort((a, b) => Number(b.wind_mean_kmh) - Number(a.wind_mean_kmh)).slice(0, 3);
    const lightest = csv.aws.filter((row) => row.wind_mean_kmh !== "").slice().sort((a, b) => Number(a.wind_mean_kmh) - Number(b.wind_mean_kmh)).slice(0, 3);
    const visibility = csv.aws.filter((row) => row.visibility_10min_mean !== "");

    const districts = Object.entries(report.district_rainfall_mm);
    const districtAllZero = districts.every(([, value]) => Number(value) === 0);
    const lightningCounts = current.lightning.counts;
    const lightningAllZero = lightningCounts.every((row) => Number(row.count) === 0);

    const scaleValues = [
      Number(records.new_december_max_c),
      Number(records.daily_mean_3_dec_2026_c),
      Number(hko.temperature_c),
      Number(decNormal.abs_daily_max_c),
      Number(friday.min_temp_c),
      Number(decNormal.abs_daily_min_c)
    ];
    const scalePad = (Math.max(...scaleValues) - Math.min(...scaleValues)) * 0.12 || 1;
    const scaleMin = Math.min(...scaleValues) - scalePad;
    const scaleMax = Math.max(...scaleValues) + scalePad;
    const barPct = (value) => ((Number(value) - scaleMin) / (scaleMax - scaleMin)) * 100;
    const laterHigh = rangeText(
      Math.min(byDate["2026-12-10"].max_temp_c, byDate["2026-12-11"].max_temp_c, byDate["2026-12-12"].max_temp_c),
      Math.max(byDate["2026-12-10"].max_temp_c, byDate["2026-12-11"].max_temp_c, byDate["2026-12-12"].max_temp_c)
    );

    const chartColumns = dec.days.map((day) => {
      const iso = "2026-12-" + day.day;
      return {
        kind: "obs",
        name: weekdayFromAnchor(iso, anchor.date, anchor.weekday).slice(0, 3) + " " + Number(day.day),
        sub: "Observed",
        min: Number(day.abs_daily_min_c),
        max: Number(day.abs_daily_max_c)
      };
    });
    chartColumns.push({
      kind: "now",
      name: "Fri 4",
      sub: "13:20",
      value: Number(hko.temperature_c)
    });
    days.forEach((day) => {
      chartColumns.push({
        kind: "fcst",
        tone: toneForMax(day.max_temp_c),
        name: day.weekday.slice(0, 3) + " " + Number(day.date.slice(-2)),
        sub: "Forecast",
        min: day.min_temp_c,
        max: day.max_temp_c
      });
    });
    const chartTemps = [Number(decNormal.abs_daily_min_c), Number(decNormal.daily_mean_c), Number(decNormal.abs_daily_max_c)];
    chartColumns.forEach((column) => {
      if (column.kind === "now") chartTemps.push(column.value);
      else chartTemps.push(column.min, column.max);
    });
    const chartMin = Math.floor(Math.min(...chartTemps) - 1);
    const chartMax = Math.ceil(Math.max(...chartTemps) + 1);
    const chartY = (value) => ((value - chartMin) / (chartMax - chartMin)) * 100;

    const novWet = nov.days
      .filter((day) => day.total_rainfall_mm !== "Trace" && day.total_rainfall_mm !== "")
      .slice()
      .sort((a, b) => Number(b.total_rainfall_mm) - Number(a.total_rainfall_mm));
    const novWetMax = novWet.length ? Number(novWet[0].total_rainfall_mm) : null;
    const novWetDays = novWet.filter((day) => Number(day.total_rainfall_mm) === novWetMax);

    const tideHeights = csv.tides.map((row) => Number(row.height_m_chart_datum));
    const tideMax = Math.max(...tideHeights);
    const tideMin = Math.min(...tideHeights);
    const tideScale = tideMax * 1.08;
    const tideHighs = csv.tides.filter((row) => Number(row.height_m_chart_datum) === tideMax);
    const tideLows = csv.tides.filter((row) => Number(row.height_m_chart_datum) === tideMin);
    const dec4Tides = (csv.tides || []).filter((row) => row.date === "2026-12-04");
    const tidesByDate = [];
    csv.tides.forEach((row) => {
      let group = tidesByDate.find((item) => item.date === row.date);
      if (!group) {
        group = { date: row.date, rows: [] };
        tidesByDate.push(group);
      }
      group.rows.push(row);
    });

    const lowDrop = Number(tuesday.min_temp_c) - Number(friday.min_temp_c);
    const meanGap = Number(records.daily_mean_3_dec_2026_c) - Number(records.highest_december_daily_mean_in_hko_daily_series_through_2025.value_c);
    const recordGap = Number(records.new_december_max_c) - Number(records.previous_december_max_c);

    const anomalyMin = Math.min(0, ...months.map((month) => Number(month.mean_anomaly_c))) - 0.4;
    const anomalyMax = Math.max(0, ...months.map((month) => Number(month.mean_anomaly_c))) + 0.4;
    const anomalyPos = (value) => ((value - anomalyMin) / (anomalyMax - anomalyMin)) * 100;
    const zeroPos = anomalyPos(0);
    const rainMax = Math.max(...months.flatMap((month) => [Number(month.rainfall_mm), Number(month.normal_rainfall_mm)]));

    const hotNamed = days.filter((day) => /Hot/.test(day.weather));
    const grouped = new Map();
    data.sources.forEach((source) => {
      const key = groupSource(source);
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(source);
    });

    const scaleRows = [
      ["3 Dec daily maximum", records.new_december_max_c, "heat", "Record at the Observatory"],
      ["3 Dec daily mean", records.daily_mean_3_dec_2026_c, "gold", "Series comparison, not the bulletin"],
      ["4 Dec at 13:20", hko.temperature_c, "sea", "Observatory reading, not a daily maximum"],
      ["December normal daily max", decNormal.abs_daily_max_c, "paper", "1991–2020"],
      ["11 Dec forecast low", friday.min_temp_c, "cool", "Forecast, not an observation"],
      ["December normal daily min", decNormal.abs_daily_min_c, "paper", "1991–2020"]
    ];

    document.title = "Hong Kong Weather Desk — " + tempText(records.new_december_max_c) + "°C on 3 December 2026";
    stationRows = csv.aws;

    function dailyRow(label, day, highlight) {
      return `<tr class="${highlight ? "is-record" : ""}"><th scope="row">${e(label)}</th><td>${e(climate(day.mean_pressure_hpa))}</td><td>${e(climate(day.abs_daily_max_c))}</td><td>${e(climate(day.daily_mean_c))}</td><td>${e(climate(day.abs_daily_min_c))}</td><td>${e(climate(day.mean_dew_point_c))}</td><td>${e(climate(day.mean_rh_pct))}</td><td>${e(climate(day.mean_cloud_pct))}</td><td>${e(climate(day.total_rainfall_mm))}</td></tr>`;
    }

    app.innerHTML = `
      <header class="mast">
        <div class="mast__inner">
          <div class="brand">
            <div class="brand__mark" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 32 32">
                <circle cx="16" cy="12" r="5" fill="#f0b27a"/>
                <path d="M7 24h18" fill="none" stroke="#f4efe6" stroke-width="1.8" stroke-linecap="round"/>
                <path d="M10 24c1.2-2.6 2.6-3.8 6-3.8s4.8 1.2 6 3.8" fill="none" stroke="#8fd0c8" stroke-width="1.6" stroke-linecap="round"/>
              </svg>
            </div>
            <div>
              <p class="brand__name">Hong Kong Weather Desk</p>
              <p class="brand__sub">Official Observatory snapshot · not a live feed</p>
            </div>
          </div>
          <p class="mast__meta">Collected <strong>${e(data.snapshot_collected_hkt)}</strong><br>${e(data.timezone)}</p>
        </div>
      </header>
      <section class="hero">
        <div class="wrap hero__grid">
          <div>
            <p class="kicker">Press weather bulletin · 18:45 HKT · 3 December 2026</p>
            <h1>Highest December temperature at the Observatory since 1884</h1>
            <p class="record-temp">${e(tempText(records.new_december_max_c))}<span>°C</span></p>
            <p class="prev-line">Daily maximum at Hong Kong Observatory headquarters on ${e(longDate(records.new_december_max_date))}. The previous December record was ${e(tempText(records.previous_december_max_c))}°C on ${records.previous_december_max_dates.map((date) => e(longDate(date))).join(" and ")}, ${e(round1(recordGap))}°C below this maximum.</p>
            <div class="distinction">
              <article>
                <h2>Confirmed by the bulletin</h2>
                <p>${e(records.hko_confirmation)}</p>
              </article>
              <article>
                <h2>From the daily series, not the bulletin</h2>
                <p>The daily mean on 3 December was ${e(tempText(records.daily_mean_3_dec_2026_c))}°C. That is ${e(round1(meanGap))}°C above the highest December daily mean in HKO’s daily-mean series through 2025, ${e(tempText(records.highest_december_daily_mean_in_hko_daily_series_through_2025.value_c))}°C on ${e(longDate(records.highest_december_daily_mean_in_hko_daily_series_through_2025.date))}. The bulletin confirmed the daily maximum only.</p>
              </article>
            </div>
          </div>
          <aside class="today" aria-label="Conditions at the snapshot">
            <p class="kicker">Friday 4 December · at the snapshot</p>
            <h2>Cloudy and dry, about 25°C</h2>
            <p class="today__temp">${e(tempText(hko.temperature_c))}<span>°C</span></p>
            <p class="fine">Observatory 1-minute temperature at ${e(hko.temperature_time_hkt || "13:20 HKT")}. The Current Weather Report, issued ${e(report.issued_hkt)} for ${e(report.observation_time_hkt)}, had ${e(tempText(report.hong_kong_observatory_temperature_c))}°C and RH ${e(report.hong_kong_observatory_relative_humidity_pct)}%.</p>
            <dl class="statgrid">
              <div><dt>Humidity at 13:20</dt><dd>${e(dash(hko.relative_humidity_pct))}%</dd></div>
              <div><dt>Pressure at 13:20</dt><dd>${e(hko.mslp_hpa ? Number(hko.mslp_hpa).toFixed(1) : "—")} hPa</dd></div>
              <div><dt>UV index</dt><dd>${e(report.uv_index_kings_park.value)} ${e(report.uv_index_kings_park.desc)}</dd></div>
              <div><dt>Past-hour rain</dt><dd>${rainAllZero ? "0 mm" : "See stations"}</dd></div>
            </dl>
            <p class="fine">UV index at ${e(report.uv_index_kings_park.place)}, from the report issued ${e(report.issued_hkt)}. The snapshot analysis describes it as the index over the past hour.</p>
            <div class="pills">
              <span class="pill ${warningState.clear ? "pill--ok" : "pill--alert"}">${warningState.clear ? "No warnings in force" : "Warnings need a look"}</span>
              <span class="pill pill--neutral">Tropical cyclone track: ${e(data.warnings.tropical_cyclone_track_list)}</span>
            </div>
          </aside>
        </div>
        <div class="wrap scale">
          <h2>Where these temperatures sit</h2>
          ${scaleRows.map(([label, value, tone, note]) => `
            <div class="scale__row">
              <div class="scale__label">${e(label)}<br><span class="caption">${e(note)}</span></div>
              <div class="scale__track" aria-hidden="true"><span class="scale__bar scale__bar--${tone}" style="width:${barPct(value).toFixed(1)}%"></span></div>
              <div class="scale__value">${e(tempText(value))}°</div>
            </div>`).join("")}
          <p class="caption">Bars run from ${e(round1(scaleMin))}°C to ${e(round1(scaleMax))}°C. The Friday value is a forecast low. The 4 December value is a 13:20 reading, not a completed daily maximum.</p>
        </div>
      </section>
      <section class="findings" aria-label="Key findings">
        <article class="finding finding--heat">
          <p class="finding__kicker">Bulletin</p>
          <h2>${e(tempText(records.new_december_max_c))}°C maximum</h2>
          <p>Highest December temperature at the Observatory since 1884. Previous record ${e(tempText(records.previous_december_max_c))}°C.</p>
        </article>
        <article class="finding finding--gold">
          <p class="finding__kicker">Daily series, not the bulletin</p>
          <h2>${e(tempText(records.daily_mean_3_dec_2026_c))}°C daily mean</h2>
          <p>Above ${e(tempText(records.highest_december_daily_mean_in_hko_daily_series_through_2025.value_c))}°C on ${e(longDate(records.highest_december_daily_mean_in_hko_daily_series_through_2025.date))}, the highest December daily mean in the series through 2025.</p>
        </article>
        <article class="finding finding--sea">
          <p class="finding__kicker">This afternoon</p>
          <h2>Dry, no warnings</h2>
          <p>About 25°C, easterly, and no rain in the past hour. Tropical cyclone track list: ${e(data.warnings.tropical_cyclone_track_list)}.</p>
        </article>
        <article class="finding finding--cool">
          <p class="finding__kicker">Then a cold front</p>
          <h2>${e(hotMax)}°C, then ${e(tempText(friday.min_temp_c))}°C</h2>
          <p>Highs ${e(hotMax)}°C and lows ${e(hotMin)}°C for 5–8 December. Friday 11 December is forecast at ${e(tempText(friday.min_temp_c))}–${e(tempText(friday.max_temp_c))}°C.</p>
        </article>
      </section>
      <div class="spine" aria-label="The next ten days">
        <div class="spine__item"><strong>Thu 3 Dec</strong><span>${e(tempText(records.new_december_max_c))}°C Observatory maximum</span></div>
        <div class="spine__item"><strong>Fri 4 Dec</strong><span>${e(tempText(hko.temperature_c))}°C at 13:20, dry</span></div>
        <div class="spine__item"><strong>Sat 5–Tue 8</strong><span>Highs ${e(hotMax)}°C, lows ${e(hotMin)}°C</span></div>
        <div class="spine__item"><strong>Wed 9 Dec</strong><span>${e(tempText(wednesday.min_temp_c))}–${e(tempText(wednesday.max_temp_c))}°C, falling later</span></div>
        <div class="spine__item"><strong>Fri 11 Dec</strong><span>Forecast ${e(tempText(friday.min_temp_c))}–${e(tempText(friday.max_temp_c))}°C</span></div>
      </div>
      <nav class="subnav" aria-label="Sections">
        <div class="subnav__inner">
          <a href="#now">Now</a>
          <a href="#stations">Stations</a>
          <a href="#warnings">Warnings</a>
          <a href="#forecast">Forecast</a>
          <a href="#record">Record</a>
          <a href="#climate">Climate</a>
          <a href="#outlook">Outlook</a>
          <a href="#tides">Tides</a>
          <a href="#implications">Planning</a>
          <a href="#sources">Sources</a>
        </div>
      </nav>
      <main id="content">
        <section class="block wrap" id="now">
          <p class="section-kicker">01 — Current conditions</p>
          <h2>Friday afternoon at the Observatory</h2>
          <p class="lede">${e(local.general_situation)}</p>
          <blockquote class="quote">
            <p>${e(local.forecast)}</p>
            <footer>${e(local.forecast_period)}. Local forecast issued ${e(local.issued_hkt)}.</footer>
          </blockquote>
          <p>${e(local.outlook)}</p>
          <div class="grid-2">
            <article class="card">
              <h3>Sea and soil, 07:00 HKT</h3>
              <p>Sea temperature at ${e(current.sea_temperature.place)}: ${e(current.sea_temperature.value)}°C.</p>
              <ul>
                ${current.soil_temperature.map((row) => `<li>Soil at ${e(row.place)}, ${e(row.depth.value)} ${e(row.depth.unit)}: ${e(row.value)}°C</li>`).join("")}
              </ul>
            </article>
            <article class="card">
              <h3>Rain and lightning</h3>
              <p>${districtAllZero
                ? "0 mm in all " + districts.length + " districts"
                : "District totals are not all zero"} from ${e(report.district_rainfall_window_hkt[0])} to ${e(report.district_rainfall_window_hkt[1])}.</p>
              <p>${rainAllZero
                ? rainRows.length + " automatic rainfall stations each reported 0.0 mm for the hour ending " + e(rainTimes[0] || "")
                : "Rainfall readings are in the station table."}.</p>
              <p>${lightningAllZero ? "Lightning counts are all 0" : "Lightning counts are below"} for ${e(formatLightningPeriod(current.lightning.period))}.</p>
            </article>
          </div>
          <h3>District rainfall</h3>
          <div class="chips">
            ${districts.map(([name, value]) => `<span class="chip">${e(name)} <strong>${e(value)} mm</strong></span>`).join("")}
          </div>
          <div class="table-wrap table-wrap--plain">
            <table class="data">
              <caption>Lightning counts, ${e(formatLightningPeriod(current.lightning.period))}.</caption>
              <thead><tr><th>Type</th><th>Region</th><th>Count</th></tr></thead>
              <tbody>
                ${lightningCounts.map((row) => `<tr><td>${e(row.type)}</td><td>${e(row.region)}</td><td>${e(row.count)}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
          <h3>Rounded station temperatures</h3>
          <p class="muted">Current Weather Report, issued ${e(report.issued_hkt)}. These are whole degrees and can differ from the 1-minute readings in the next section.</p>
          <div class="chips">
            ${Object.entries(report.station_temperatures_rounded_c)
              .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
              .map(([name, value]) => `<span class="chip">${e(name)} <strong>${e(value)}°C</strong></span>`).join("")}
          </div>
        </section>

        <section class="block wrap" id="stations">
          <p class="section-kicker">02 — Automatic weather stations</p>
          <h2>Regional readings at 13:20 HKT</h2>
          <p class="lede">Temperature, humidity and pressure are 1-minute values${tempTimes.length === 1 ? " at " + e(tempTimes[0]) : ""}. Wind is the 10-minute mean${windTimes.length === 1 ? " at " + e(windTimes[0]) : ""}. The 1-minute wind file redirected when this snapshot was collected, so the 10-minute file was used. Visibility is a 10-minute mean${visTimes.length === 1 ? " at " + e(visTimes[0]) : ""}. Rainfall is the past hour${rainTimes.length === 1 ? " ending " + e(rainTimes[0]) : ""}.</p>
          <div class="hl-grid">
            <article class="hl">
              <h3>Warmest</h3>
              <ol>${warmest.map((row) => `<li>${e(row.station)}, ${e(row.temperature_c)}°C</li>`).join("")}</ol>
            </article>
            <article class="hl">
              <h3>Coolest</h3>
              <ol>${coolest.map((row) => `<li>${e(row.station)}, ${e(row.temperature_c)}°C${HIGH_GROUND.has(row.station) ? " · high ground" : ""}</li>`).join("")}</ol>
            </article>
            <article class="hl">
              <h3>Strongest mean wind</h3>
              <ol>${windiest.map((row) => `<li>${e(row.station)}, ${e(windText(row))}</li>`).join("")}</ol>
            </article>
            <article class="hl">
              <h3>Lightest mean wind</h3>
              <ol>${lightest.map((row) => `<li>${e(row.station)}, ${e(windText(row))}</li>`).join("")}</ol>
            </article>
          </div>
          <p>Visibility: ${visibility.map((row) => e(row.station) + " " + e(row.visibility_10min_mean)).join(", ")}.</p>
          <div class="toolbar">
            <label>Search stations
              <input id="station-search" type="search" placeholder="Tai Mo Shan" autocomplete="off">
            </label>
            <label>Sort
              <select id="station-sort">
                <option value="temp-desc">Temperature, high to low</option>
                <option value="temp-asc">Temperature, low to high</option>
                <option value="wind-desc">Wind, strong to light</option>
                <option value="name">Station name</option>
                <option value="source">Source order</option>
              </select>
            </label>
          </div>
          <div class="filters" role="group" aria-label="Filter stations">
            <button type="button" data-filter="all" aria-pressed="true">All ${stationRows.length}</button>
            <button type="button" data-filter="warm" aria-pressed="false">26°C and above</button>
            <button type="button" data-filter="high" aria-pressed="false">High ground</button>
            <button type="button" data-filter="wind" aria-pressed="false">Mean wind 30 km/h or more</button>
            <button type="button" data-filter="rain" aria-pressed="false">Rainfall stations</button>
          </div>
          <p id="station-count" class="muted"></p>
          <div class="table-wrap">
            <table class="data">
              <caption>All ${stationRows.length} stations in the automatic weather station file. High ground follows the four sites named in the snapshot analysis: Tai Mo Shan, Tate’s Cairn, Ngong Ping and The Peak. A blank cell means that element was not in the station’s row.</caption>
              <thead>
                <tr>
                  <th>Station</th>
                  <th>Temp °C</th>
                  <th>RH %</th>
                  <th>Pressure hPa</th>
                  <th>Wind</th>
                  <th>Visibility</th>
                  <th>Past hour mm</th>
                </tr>
              </thead>
              <tbody id="station-body"></tbody>
            </table>
          </div>
        </section>

        <section class="block wrap" id="warnings">
          <p class="section-kicker">03 — Warnings and tropical cyclones</p>
          <h2>${warningState.clear ? "Nothing in force" : "Warning products were not empty"}</h2>
          <div class="callout ${warningState.clear ? "callout--ok" : "callout--alert"}">
            <p><strong>${e(data.warnings.status)}</strong></p>
            <ul>
              <li>Warning Summary: ${warningState.summaryEmpty ? "empty" : "has entries"}</li>
              <li>Warning Information: ${warningState.infoEmpty ? "empty" : "has entries"}</li>
              <li>Special Weather Tips: ${warningState.tipsEmpty ? "empty" : "has entries"}</li>
              <li>Fire danger warning in the local forecast: ${warningState.noFire ? "none in this snapshot" : e(data.warnings.fire_danger_warning_in_local_forecast)}</li>
              <li>Tropical cyclone information in the local forecast: ${warningState.noTc ? "none in this snapshot" : e(data.warnings.tropical_cyclone_info_in_local_forecast)}</li>
              <li>Tropical cyclone track list: ${e(data.warnings.tropical_cyclone_track_list)}</li>
            </ul>
          </div>
          ${warningState.clear ? "" : `<pre>${e(JSON.stringify({
            warning_summary: data.warnings.warning_summary,
            warning_information: data.warnings.warning_information,
            special_weather_tips: data.warnings.special_weather_tips
          }, null, 2))}</pre>`}
          <p class="muted">For a warning that may have been issued after 13:30 HKT on 4 December 2026, use the <a href="https://www.hko.gov.hk/en/wxinfo/currwx/tc.htm">Hong Kong Observatory</a>. This page will not change.</p>
        </section>

        <section class="block wrap" id="forecast">
          <p class="section-kicker">04 — Nine-day forecast and December normals</p>
          <h2>Hot through Tuesday, then the front</h2>
          <p class="lede">${e(forecast.general_situation)}</p>
          <p>Issued ${e(forecast.issued_hkt)}. For 5–8 December the forecast highs are ${e(hotMax)}°C and the lows are ${e(hotMin)}°C. Those lows sit above the December normal daily maximum of ${e(tempText(decNormal.abs_daily_max_c))}°C. By 10–12 December the forecast highs are ${e(laterHigh)}°C, close to that normal daily maximum, so the cold front brings temperatures back toward a normal December rather than a cold spell. Friday 11 December is ${e(tempText(friday.min_temp_c))}–${e(tempText(friday.max_temp_c))}°C.</p>
          <div class="chart">
            <div class="chart__scroll">
              <div class="chart__plot" role="img" aria-label="Observed daily ranges for 1 to 3 December, the 13:20 Observatory reading on 4 December, and forecast ranges for 5 to 13 December, with December normal temperatures as guides.">
                <div class="chart__guides" aria-hidden="true">
                  <div class="guide" style="bottom:${chartY(Number(decNormal.abs_daily_max_c)).toFixed(2)}%"><span>${e(tempText(decNormal.abs_daily_max_c))}° normal max</span></div>
                  <div class="guide guide--mean" style="bottom:${chartY(Number(decNormal.daily_mean_c)).toFixed(2)}%"><span>${e(tempText(decNormal.daily_mean_c))}° normal mean</span></div>
                  <div class="guide guide--min" style="bottom:${chartY(Number(decNormal.abs_daily_min_c)).toFixed(2)}%"><span>${e(tempText(decNormal.abs_daily_min_c))}° normal min</span></div>
                </div>
                <div class="chart__cols">
                  ${chartColumns.map((column) => {
                    if (column.kind === "now") {
                      return `<div class="chart__col"><div class="chart__track"><span class="chart__dot" style="bottom:${chartY(column.value).toFixed(2)}%"></span></div><div class="chart__meta"><strong>${e(tempText(column.value))}°</strong><br>${e(column.name)} ${e(column.sub)}</div></div>`;
                    }
                    const bottom = chartY(column.min);
                    const height = chartY(column.max) - bottom;
                    const klass = column.kind === "obs" ? "obs" : column.tone;
                    return `<div class="chart__col"><div class="chart__track"><span class="chart__bar chart__bar--${klass}" style="bottom:${bottom.toFixed(2)}%;height:${Math.max(height, 1.2).toFixed(2)}%"></span></div><div class="chart__meta"><strong>${e(tempText(column.max))}°</strong><br>${e(tempText(column.min))}° low<br>${e(column.name)}</div></div>`;
                  }).join("")}
                </div>
              </div>
            </div>
            <ul class="legend">
              <li><span class="swatch swatch--obs"></span>Observed daily min–max, 1–3 Dec</li>
              <li><span class="swatch swatch--now"></span>4 Dec 13:20 reading, not a daily max</li>
              <li><span class="swatch swatch--hot"></span>Forecast high 27°C or above</li>
              <li><span class="swatch swatch--turn"></span>Forecast high 23–26°C</li>
              <li><span class="swatch swatch--cool"></span>Forecast high 22°C or below</li>
              <li><span class="swatch swatch--max"></span>Normal daily max ${e(tempText(decNormal.abs_daily_max_c))}°C</li>
              <li><span class="swatch swatch--mean"></span>Normal mean ${e(tempText(decNormal.daily_mean_c))}°C</li>
              <li><span class="swatch swatch--nmin"></span>Normal daily min ${e(tempText(decNormal.abs_daily_min_c))}°C</li>
            </ul>
            <p class="muted">Scale ${e(chartMin)}–${e(chartMax)}°C. December normals are the 1991–2020 values in the HKO Daily Extract. Colour bands describe the forecast high only.</p>
          </div>
          <div class="day-scroller">
            ${days.map((day) => {
              const tone = toneForMax(day.max_temp_c);
              const lowAboveNormalMax = Number(day.min_temp_c) > Number(decNormal.abs_daily_max_c);
              const highNearNormalMax = Math.abs(Number(day.max_temp_c) - Number(decNormal.abs_daily_max_c)) <= 2;
              return `<article class="day-card day-card--${tone}">
                <p class="day-card__date">${e(day.weekday)} ${e(shortMonthDay(day.date))}</p>
                <p class="day-card__temp">${e(tempText(day.min_temp_c))}–${e(tempText(day.max_temp_c))}°</p>
                <p><span class="badge">PSR ${e(day.probability_of_significant_rain)}</span> <span class="badge">RH ${e(day.min_rh_pct)}–${e(day.max_rh_pct)}%</span></p>
                <p>${e(day.weather)}</p>
                <p class="muted">${e(day.wind)}</p>
                ${lowAboveNormalMax ? `<p class="muted">Low is above the ${e(tempText(decNormal.abs_daily_max_c))}°C normal daily maximum.</p>` : ""}
                ${highNearNormalMax ? `<p class="muted">High is within 2°C of the ${e(tempText(decNormal.abs_daily_max_c))}°C normal daily maximum.</p>` : ""}
              </article>`;
            }).join("")}
          </div>
          <p class="muted">PSR is HKO’s probability of significant rain, shown in the words HKO published. This page does not turn those words into percentages. Wind is the Beaufort force in the forecast, not a conversion to km/h.</p>
        </section>

        <section class="block wrap" id="record">
          <p class="section-kicker">05 — The 3 December record and recent days</p>
          <h2>Two different comparisons</h2>
          <div class="grid-2">
            <article class="panel">
              <h3>Daily maximum · bulletin</h3>
              <p>${e(records.hko_confirmation)}</p>
              <p>Previous December maximum: ${e(tempText(records.previous_december_max_c))}°C on ${records.previous_december_max_dates.map((date) => e(longDate(date))).join(" and ")}.</p>
              <p><a href="https://www.info.gov.hk/gia/wr/202612/03/P2026120300643.htm">Press Weather No. 133</a>, dispatched 18:45 HKT on 3 December 2026.</p>
            </article>
            <article class="panel">
              <h3>Daily mean · HKO series through 2025</h3>
              <p>3 December daily mean: <strong>${e(tempText(records.daily_mean_3_dec_2026_c))}°C</strong>. Highest December daily mean in the daily series through 2025: <strong>${e(tempText(records.highest_december_daily_mean_in_hko_daily_series_through_2025.value_c))}°C</strong> on ${e(longDate(records.highest_december_daily_mean_in_hko_daily_series_through_2025.date))}.</p>
              <p>The difference is ${e(round1(meanGap))}°C. This comparison is calculated from HKO’s daily-mean series. It was not the statement in the press bulletin.</p>
            </article>
          </div>
          <h3>Observatory readings for 3 December</h3>
          <p>From Yesterday’s Weather report, bulletin time ${e(yday.bulletin_hkt || "the 3 December report")}. The headquarters maximum is the record. Other stations in the same report were hotter. Those station maxima are not the since-1884 December record.</p>
          <div class="chips">
            <span class="chip">Maximum <strong>${e(yday.HKOReadingsMaxTemp)}°C</strong></span>
            <span class="chip">Minimum <strong>${e(yday.HKOReadingsMinTemp)}°C</strong></span>
            <span class="chip">Rainfall <strong>${e(yday.HKOReadingsRainfall)} mm</strong></span>
            <span class="chip">RH <strong>${e(yday.HKOReadingsMinRH)}–${e(yday.HKOReadingsMaxRH)}%</strong></span>
            <span class="chip">Grass minimum <strong>${e(yday.HKOReadingsMinGrassTemp)}°C</strong></span>
            <span class="chip">King’s Park sunshine <strong>${e(yday.KingsParkReadingsSunShine)}</strong></span>
            <span class="chip">King’s Park UV max / mean <strong>${e(yday.KingsParkReadingsMaxUVIndex)} / ${e(yday.KingsParkReadingsMeanUVIndex)}</strong></span>
          </div>
          <div class="table-wrap">
            <table class="data">
              <caption>Station maxima and minima for 3 December in Yesterday’s Weather report. The Observatory row is the record cited by the bulletin.</caption>
              <thead><tr><th>Station</th><th>Maximum °C</th><th>Minimum °C</th></tr></thead>
              <tbody>
                ${yStations.map((row) => `<tr class="${row.station === "Hong Kong Observatory" ? "is-hko" : ""}"><th scope="row">${e(row.station)}</th><td>${e(row.max)}</td><td>${e(row.min)}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
          <p class="muted">Highest maximum in this station list: ${e(yStations[0].station)} ${e(yStations[0].max)}°C. Lowest minimum in this list: ${e(yStations.slice().sort((a, b) => Number(a.min) - Number(b.min))[0].station)} ${e(yStations.slice().sort((a, b) => Number(a.min) - Number(b.min))[0].min)}°C.</p>

          <h3>1–3 December against the December normal</h3>
          <div class="table-wrap table-wrap--plain">
            <table class="data">
              <caption>Means for 1–3 December 2026 and the December 1991–2020 normals, both from the HKO Daily Extract. Differences are calculated from those rounded figures. The rainfall normal is for the whole month.</caption>
              <thead><tr><th></th><th>1–3 Dec 2026</th><th>December normal</th><th>Difference</th></tr></thead>
              <tbody>
                ${[
                  ["Mean daily maximum °C", early.abs_daily_max_c, decNormal.abs_daily_max_c],
                  ["Daily mean °C", early.daily_mean_c, decNormal.daily_mean_c],
                  ["Mean daily minimum °C", early.abs_daily_min_c, decNormal.abs_daily_min_c]
                ].map(([label, value, normal]) => `<tr><th scope="row">${e(label)}</th><td>${e(climate(value))}</td><td>${e(climate(normal))}</td><td>${e(signed1(Number(value) - Number(normal)))}</td></tr>`).join("")}
                <tr><th scope="row">Rainfall mm</th><td>${e(climate(early.total_rainfall_mm))}</td><td>${e(climate(decNormal.total_rainfall_mm))} for the month</td><td>—</td></tr>
              </tbody>
            </table>
          </div>
          <div class="table-wrap">
            <table class="data">
              <caption>${e(data.recent_daily.december_columns_note)} December rows available in the extract at collection time stop at 3 December. 4 December was still in progress.</caption>
              <thead>
                <tr>
                  <th>December</th><th>Pressure hPa</th><th>Max °C</th><th>Mean °C</th><th>Min °C</th><th>Dew point °C</th><th>RH %</th><th>Cloud %</th><th>Rain mm</th>
                </tr>
              </thead>
              <tbody>
                ${dec.days.map((day) => dailyRow(String(Number(day.day)), day, day.day === "03")).join("")}
                ${dailyRow("Mean / total", early, false)}
                ${dailyRow("Normal", decNormal, false)}
              </tbody>
            </table>
          </div>
          <details class="fold">
            <summary>November 2026, day by day</summary>
            <p>November mean ${e(tempText(nov.mean_total.daily_mean_c))}°C against a normal of ${e(tempText(nov.normal.daily_mean_c))}°C. Rainfall ${e(nov.mean_total.total_rainfall_mm)} mm against a normal of ${e(nov.normal.total_rainfall_mm)} mm.${novWetDays.length ? " Wettest day in the extract: " + novWetDays.map((day) => e(Number(day.day)) + " November, " + e(day.total_rainfall_mm) + " mm").join("; ") + "." : ""}</p>
            <div class="table-wrap">
              <table class="data">
                <caption>HKO Daily Extract for November 2026, including the published mean/total and normal rows.</caption>
                <thead>
                  <tr><th>November</th><th>Pressure hPa</th><th>Max °C</th><th>Mean °C</th><th>Min °C</th><th>Dew point °C</th><th>RH %</th><th>Cloud %</th><th>Rain mm</th></tr>
                </thead>
                <tbody>
                  ${nov.days.map((day) => dailyRow(String(Number(day.day)), day, false)).join("")}
                  ${dailyRow("Mean / total", nov.mean_total, false)}
                  ${dailyRow("Normal", nov.normal, false)}
                </tbody>
              </table>
            </div>
          </details>
        </section>

        <section class="block wrap" id="climate">
          <p class="section-kicker">06 — 2026 so far</p>
          <h2>A warm year, then a warm December start</h2>
          <p class="lede">${e(above.length)} of the ${e(months.length)} months from January to November 2026 had a monthly mean above the ${e(data.monthly_2026_vs_normals.normals_period)} normal.${below.length ? " " + below.map((month) => e(month.month) + " was " + e(signed1(month.mean_anomaly_c)) + "°C").join("; ") + "." : ""} The largest anomalies were ${anomalyLeaders.map((month) => e(month.month) + " " + e(signed1(month.mean_anomaly_c)) + "°C").join(", ")}.</p>
          <div class="card">
            <h3>Monthly mean anomaly, °C</h3>
            <div class="anomaly" role="img" aria-label="Monthly mean temperature anomaly from January to November 2026.">
              ${months.map((month) => {
                const value = Number(month.mean_anomaly_c);
                const start = Math.min(zeroPos, anomalyPos(value));
                const width = Math.abs(anomalyPos(value) - zeroPos);
                return `<div class="anomaly__row"><span>${e(month.month)}</span><span class="anomaly__track"><span class="anomaly__zero" style="left:${zeroPos.toFixed(2)}%"></span><span class="anomaly__bar ${value < 0 ? "anomaly__bar--neg" : "anomaly__bar--pos"}" style="left:${start.toFixed(2)}%;width:${Math.max(width, 0.8).toFixed(2)}%"></span></span><span class="anomaly__v">${e(signed1(value))}</span></div>`;
              }).join("")}
            </div>
            <p class="muted">Zero is the ${e(data.monthly_2026_vs_normals.normals_period)} normal. The scale runs from ${e(round1(anomalyMin))} to ${e(round1(anomalyMax))}°C. The number is the anomaly published in the monthly file.</p>
          </div>
          <div class="table-wrap">
            <table class="data">
              <caption>Temperature, January–November 2026, from the monthly file. Normals are ${e(data.monthly_2026_vs_normals.normals_period)}. December is not a completed month in this file.</caption>
              <thead>
                <tr>
                  <th>Month</th><th>Mean °C</th><th>Normal</th><th>Anomaly</th><th>Mean max</th><th>Normal max</th><th>Mean min</th><th>Normal min</th><th>Absolute max</th><th>Pressure hPa</th>
                </tr>
              </thead>
              <tbody>
                ${months.map((month) => `<tr>
                  <th scope="row">${e(month.month)}</th>
                  <td>${e(climate(month.monthly_mean_c))}</td>
                  <td>${e(climate(month.normal_monthly_mean_c))}</td>
                  <td>${e(signed1(month.mean_anomaly_c))}</td>
                  <td>${e(climate(month.mean_daily_max_c))}</td>
                  <td>${e(climate(month.normal_mean_daily_max_c))}</td>
                  <td>${e(climate(month.mean_daily_min_c))}</td>
                  <td>${e(climate(month.normal_mean_daily_min_c))}</td>
                  <td>${e(climate(month.absolute_max_c))}</td>
                  <td>${e(climate(month.mean_pressure_hpa))}</td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>
          <h3>Rainfall</h3>
          <p>Largest surplus versus the monthly normal, calculated from the file: ${e(wettestDeparture.month)}, ${e(wettestDeparture.rainfall_mm)} mm against ${e(wettestDeparture.normal_rainfall_mm)} mm (${e(signed1(wettestDeparture.diff))} mm). Largest deficit: ${e(driestDeparture.month)}, ${e(driestDeparture.rainfall_mm)} mm against ${e(driestDeparture.normal_rainfall_mm)} mm (${e(signed1(driestDeparture.diff))} mm).</p>
          <div class="table-wrap table-wrap--plain">
            <table class="data">
              <caption>Monthly rainfall against the ${e(data.monthly_2026_vs_normals.normals_period)} normal. Bar length is the share of the larger figure in the table, ${e(rainMax)} mm.</caption>
              <thead><tr><th>Month</th><th>2026 mm</th><th></th><th>Normal mm</th><th></th><th>Difference</th></tr></thead>
              <tbody>
                ${months.map((month) => `<tr>
                  <th scope="row">${e(month.month)}</th>
                  <td>${e(climate(month.rainfall_mm))}</td>
                  <td><span class="rainbar" aria-hidden="true"><span style="width:${(Number(month.rainfall_mm) / rainMax * 100).toFixed(1)}%"></span></span></td>
                  <td>${e(climate(month.normal_rainfall_mm))}</td>
                  <td><span class="rainbar rainbar--normal" aria-hidden="true"><span style="width:${(Number(month.normal_rainfall_mm) / rainMax * 100).toFixed(1)}%"></span></span></td>
                  <td>${e(signed1(Number(month.rainfall_mm) - Number(month.normal_rainfall_mm)))}</td>
                </tr>`).join("")}
              </tbody>
            </table>
          </div>
          <p>Year-to-date rainfall to 3 December in Yesterday’s Weather report: <strong>${e(yday.HKOReadingsAccumRainfall)} mm</strong>, against an average of <strong>${e(yday.HKOReadingsAvgRainfall)} mm</strong> (${e(signed1(ytd - ytdAverage))} mm, calculated from those two figures).${monthRainAgrees ? " The January–November rainfall figures sum to " + e(round1(monthRainSum)) + " mm, and 1–3 December rainfall in the daily extract is " + e(early.total_rainfall_mm) + " mm, which agrees with that year-to-date total." : ""}</p>

          <div id="outlook">
            <p class="section-kicker">Winter 2026/27</p>
            <h2>Seasonal outlook</h2>
            <div class="grid-3">
              <article class="card"><h3>Temperature</h3><p>${e(data.seasonal_forecast_winter_2026_27.temperature)}</p></article>
              <article class="card"><h3>Rainfall</h3><p>${e(data.seasonal_forecast_winter_2026_27.rainfall)}</p></article>
              <article class="card"><h3>Cold days expected</h3><p>${e(data.seasonal_forecast_winter_2026_27.cold_days_expected)}</p></article>
            </div>
            <p>${e(data.seasonal_forecast_winter_2026_27.context)}</p>
            <p class="muted">Assessed ${e(longDate(data.seasonal_forecast_winter_2026_27.assessed))}. Source: HKO seasonal forecast for winter 2026/27.</p>
          </div>
        </section>

        <section class="block wrap" id="tides">
          <p class="section-kicker">07 — Quarry Bay</p>
          <h2>Predicted tides, 4–13 December</h2>
          <p class="lede">${e(data.tides_quarry_bay.note)} Heights are metres above chart datum. The file lists the extrema HKO published for these dates. 4 December has ${e(dec4Tides.length)} times because the next low falls after midnight.</p>
          <p>Highest in this window: ${tideHighs.map((row) => e(row.height_m_chart_datum) + " m at " + e(row.time_hkt) + " on " + e(shortMonthDay(row.date))).join("; ")}. Lowest: ${tideLows.map((row) => e(row.height_m_chart_datum) + " m at " + e(row.time_hkt) + " on " + e(shortMonthDay(row.date))).join("; ")}.</p>
          <div class="card">
            ${tidesByDate.map((group) => `
              <article class="tide-day">
                <h3>${e(weekdayFromAnchor(group.date, anchor.date, anchor.weekday).slice(0, 3))} ${e(shortMonthDay(group.date))}</h3>
                <div class="tide-bars">
                  ${group.rows.map((row) => {
                    const passed = group.date === "2026-12-04" && row.time_hkt < "13:30";
                    const ahead = group.date === "2026-12-04" && row.time_hkt >= "13:30";
                    const when = passed ? "Before 13:30" : ahead ? "After 13:30" : "";
                    return `<div class="tide">
                      <span class="tide__h">${e(row.height_m_chart_datum)} m</span>
                      <span class="tide__col" aria-hidden="true"><span class="tide__fill" style="height:${(Number(row.height_m_chart_datum) / tideScale * 100).toFixed(1)}%"></span></span>
                      <span class="tide__t">${e(row.time_hkt)}</span>
                      ${when ? `<span class="tide__when">${when}</span>` : ""}
                    </div>`;
                  }).join("")}
                </div>
              </article>`).join("")}
          </div>
          <p class="muted">“Before 13:30” and “After 13:30” compare the predicted time with the snapshot clock on 4 December only.</p>
          <details class="fold">
            <summary>Tide table</summary>
            <div class="table-wrap table-wrap--plain">
              <table class="data">
                <caption>Every Quarry Bay extremum in the tide file.</caption>
                <thead><tr><th>Date</th><th>Time HKT</th><th>Height m</th></tr></thead>
                <tbody>
                  ${csv.tides.map((row) => `<tr><td>${e(longDate(row.date))}</td><td>${e(row.time_hkt)}</td><td>${e(row.height_m_chart_datum)}</td></tr>`).join("")}
                </tbody>
              </table>
            </div>
          </details>
        </section>

        <section class="block wrap" id="implications">
          <p class="section-kicker">08 — What it means outside</p>
          <h2>Planning from this snapshot</h2>
          <div class="grid-3">
            <article class="card">
              <h3>This afternoon and Saturday morning</h3>
              <p>No warnings were in force at 13:30 HKT. The local forecast still said: “${e(local.forecast)}”</p>
              <p>Saturday’s wind in the 9-day forecast: ${e(byDate["2026-12-05"].wind)}</p>
            </article>
            <article class="card">
              <h3>Weekend into Tuesday</h3>
              <p>HKO’s 9-day outlook says a humid southerly airstream replaces the easterly, with hot days and a few showers. Days whose forecast text says hot: ${hotNamed.map((day) => e(day.weekday)).join(", ")}.</p>
              <p>${e(byDate["2026-12-05"].weather)} ${e(byDate["2026-12-06"].weather)}</p>
              <p>${e(byDate["2026-12-07"].weather)} ${e(byDate["2026-12-08"].weather)}</p>
            </article>
            <article class="card">
              <h3>Midweek cold front</h3>
              <p>The forecast low goes from ${e(tempText(tuesday.min_temp_c))}°C on Tuesday to ${e(tempText(friday.min_temp_c))}°C on Friday, a drop of ${e(round1(lowDrop))}°C. Wednesday’s text: “${e(wednesday.weather)}”</p>
              <p>${e(byDate["2026-12-10"].weather)} ${e(byDate["2026-12-11"].weather)}</p>
              <p>The snapshot analysis suggests a layer for outdoor plans late next week.</p>
            </article>
          </div>
          <p class="note">This is a reading of one Observatory snapshot. It is not a warning, and it will not update if HKO changes the forecast.</p>
        </section>

        <section class="block wrap" id="sources">
          <p class="section-kicker">09 — Sources and files</p>
          <h2>Where the figures come from</h2>
          <p class="lede">Every figure on this page is from the Hong Kong Observatory products below, or is calculated from those figures and labelled as a difference. Record-confirmation wording is from HKO’s own press weather bulletin. Collected ${e(data.snapshot_collected_hkt)}.</p>
          <h3>Files loaded by this page</h3>
          <ul class="file-list">
            ${Object.entries({
              "JSON snapshot": FILES.json,
              "Weather stations": FILES.aws,
              "9-day forecast": FILES.forecast,
              "Daily extract": FILES.daily,
              "Monthly 2026": FILES.monthly,
              "Quarry Bay tides": FILES.tides,
              "Analysis notes": FILES.notes
            }).map(([label, path]) => `<li><a href="${e(path)}">${e(label)}</a></li>`).join("")}
          </ul>
          ${csvError ? `<p class="callout callout--alert">A data file failed to load: ${e(csvError)}. Tables that depend on it may be missing.</p>` : ""}
          <h3>File check</h3>
          <ul class="checks">
            ${checks.map((check) => `<li>${e(check.label)}: ${e(check.compared)} rows compared, ${e(check.mismatchCount)} mismatch${check.mismatchCount === 1 ? "" : "es"}.${check.mismatchCount ? " " + e(check.mismatches.join("; ")) : ""}</li>`).join("")}
          </ul>
          <div class="note">
            <p><strong>Data gaps noted when the snapshot was collected.</strong> The HKO open-data daily climate series (CLMTEMP, CLMMAXT and CLMMINT) ended in October 2026, so November and December daily values are from the HKO Daily Extract. No 1-minute regional wind file was available because the endpoint redirected. The 10-minute mean wind file was used instead.</p>
          </div>
          ${[...grouped.entries()].map(([group, sources]) => `
            <h3>${e(group)}</h3>
            <ul class="sources">
              ${sources.map((source) => `<li><a href="${e(source.url)}">${e(source.name)}</a></li>`).join("")}
            </ul>`).join("")}
          <p class="muted">Analysis notes shipped with this snapshot: <a href="${e(FILES.notes)}">analysis_notes.md</a>. They describe the same products and are not a separate measurement.</p>
        </section>
      </main>
      <footer class="footer">
        <div class="wrap">
          <p><strong>Hong Kong Weather Desk</strong> is an unofficial static briefing. It is not published by, and is not affiliated with, the Hong Kong Observatory.</p>
          <p>Data from the Hong Kong Observatory and the HKO press bulletin on info.gov.hk. Snapshot ${e(data.snapshot_collected_hkt)}. The page does not refresh.</p>
          <p><a href="https://www.hko.gov.hk/en/index.html">Hong Kong Observatory</a> · <a href="https://github.com/kingtmc314/hong-kong-weather">Source repository</a></p>
        </div>
      </footer>`;

    renderStationTable();
    app.setAttribute("aria-busy", "false");
  }

  document.getElementById("app").addEventListener("input", (event) => {
    if (event.target.id === "station-search" || event.target.id === "station-sort") renderStationTable();
  });

  document.getElementById("app").addEventListener("click", (event) => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;
    stationFilter = button.getAttribute("data-filter");
    document.querySelectorAll("[data-filter]").forEach((item) => {
      item.setAttribute("aria-pressed", item === button ? "true" : "false");
    });
    renderStationTable();
  });

  async function main() {
    const status = document.getElementById("status");
    try {
      const data = JSON.parse(await fetchText(FILES.json));
      let csvError = null;
      const csv = {};
      try {
        csv.aws = parseCSV(await fetchText(FILES.aws));
        csv.forecast = parseCSV(await fetchText(FILES.forecast));
        csv.daily = parseCSV(await fetchText(FILES.daily));
        csv.monthly = parseCSV(await fetchText(FILES.monthly));
        csv.tides = parseCSV(await fetchText(FILES.tides));
        await fetchText(FILES.notes);
      } catch (error) {
        csvError = error.message;
      }
      if (csvError) throw new Error(csvError);
      render(data, csv, buildChecks(data, csv), null);
    } catch (error) {
      app.setAttribute("aria-busy", "false");
      if (status) status.remove();
      app.innerHTML = `<div class="error-panel"><h1>The snapshot did not load.</h1><p>${e(error.message)}</p><p><a href="${e(FILES.json)}">Open the JSON file</a></p></div>`;
    }
  }

  main();
})();
