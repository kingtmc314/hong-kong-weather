(function () {
  let LANG = "tc";
  let D = null;
  let STATION_SOURCES = [];
  const STN_LABELS = {
    station_information: ["HKO Information of Weather Station (station coordinates, bilingual names, elements measured)", "天文台氣象站資料（氣象站座標、中英文名稱、量度元素）"],
    aws_climate_station_list: ["HKO Automatic Weather Observations: station list and data coverage", "天文台自動氣象觀測：氣象站清單及數據涵蓋期間"],
    rainfall_station_locations_spatial: ["Spatial data for the HKO 'Rainfall in the past hour' dataset (HKO dataset on the CSDI geoportal), used for coordinates of rainfall-only stations", "天文台「過去一小時雨量」數據集的空間數據（空間數據共享平台上的天文台數據集），用作只有雨量的氣象站座標"],
    regional_portal_station_config: ["HKO regional weather portal station configuration (Sai Wan Ho, Hong Kong Sea School)", "天文台分區天氣網頁氣象站設定（西灣河、香港航海學校）"],
    regional_temperature: ["Regional weather: latest 1-minute mean air temperature", "分區天氣：最新一分鐘平均氣溫"],
    regional_humidity: ["Regional weather: latest 1-minute mean relative humidity", "分區天氣：最新一分鐘平均相對濕度"],
    regional_wind_10min: ["Regional weather: latest 10-minute mean wind", "分區天氣：最新十分鐘平均風"],
    regional_pressure: ["Regional weather: latest 1-minute mean sea-level pressure", "分區天氣：最新一分鐘平均海平面氣壓"],
    regional_max_min_since_midnight: ["Regional weather: maximum and minimum temperature since midnight", "分區天氣：午夜至今最高及最低氣溫"],
    regional_visibility: ["Regional weather: latest 10-minute mean visibility", "分區天氣：最新十分鐘平均能見度"],
    regional_solar_radiation: ["Regional weather: latest 1-minute mean global solar radiation", "分區天氣：最新一分鐘平均太陽總輻射"],
    aws_latest_readings: ["Latest readings of automatic weather stations", "自動氣象站最新讀數"],
    rainfall_past_hour_stations: ["Rainfall in the past hour from automatic weather stations (English and Traditional Chinese)", "自動氣象站過去一小時雨量（英文及繁體中文）"]
  };
  function loadStationSources() {
    return fetch("data/stations/manifest.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : null).then(m => {
      if (!m) return;
      const rows = [];
      let climOk = 0, climBad = 0, climTime = "";
      for (const k in m.products) {
        const p = m.products[k];
        if (k.startsWith("station_climate_")) { if (p.ok) climOk++; else climBad++; climTime = p.retrieved_hkt; continue; }
        const lab = STN_LABELS[k] || [k, k];
        const fail_en = p.ok ? "" : " [update failed, previous data kept]";
        const fail_tc = p.ok ? "" : "［更新失敗，保留先前數據］";
        rows.push({ url: p.url, content_en: lab[0] + fail_en, content_tc: lab[1] + fail_tc, retrieved_hkt: p.retrieved_hkt });
      }
      if (climOk + climBad) {
        rows.push({
          url: "https://www.hko.gov.hk/cis/aws/awsDailyExtract.htm",
          content_en: `HKO Automatic Weather Observations: yearly, monthly and daily extracts and daily data for single element, per station (${climOk} station files${climBad ? `, ${climBad} failed, previous data kept` : ""})`,
          content_tc: `天文台自動氣象觀測：各氣象站的每年、每月、每日數據摘錄及單一氣象元素的每日數據（${climOk} 個氣象站檔案${climBad ? `，${climBad} 個更新失敗，保留先前數據` : ""}）`,
          retrieved_hkt: climTime
        });
      }
      STATION_SOURCES = rows;
    }).catch(() => {});
  }

  const $ = s => document.querySelector(s);
  const t = k => { const a = window.I18N[LANG] || {}; if (a[k] != null) return a[k]; const b = window.I18N.en || {}; return b[k] != null ? b[k] : k; };
  const tc = () => LANG === "tc";

  function fmtDate(iso) {
    if (!iso) return "";
    const [y, m, d] = iso.split("-").map(Number);
    if (tc()) return `${y} 年 ${m} 月 ${d} 日`;
    const mon = ["January","February","March","April","May","June","July","August","September","October","November","December"][m - 1];
    return `${d} ${mon} ${y}`;
  }
  function fmtShort(iso) {
    const [, m, d] = iso.split("-").map(Number);
    if (tc()) return `${m}/${d}`;
    const mon = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][m - 1];
    return `${d} ${mon}`;
  }
  function fmtIssued(s) {
    // "2026-12-04 11:30 HKT"
    const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/.exec(s || "");
    if (!m) return s || "";
    return tc() ? `${fmtDate(m[1])} ${m[2]}` : `${m[2]} HKT, ${fmtDate(m[1])}`;
  }
  function addDays(iso, n) {
    const d = new Date(iso + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  const C = { max: "#e05336", mean: "#0284c7", min: "#2563eb", fc: "#d97706", band: "rgba(217,119,6,0.16)", normal: "#7c8ea6", trend: "#9333ea", trend2: "#16a34a", hl: "#dc2626", bar: "#2563eb",
              anomPos: "#e05336", anomNeg: "#2563eb", decHist: "#6482a8", zero: "#8fa1ba", vline: "#8fa1ba" };
  function syncChartColors() {
    const dark = window.HKTheme && window.HKTheme.isDark();
    C.mean = cssVar("--accent", dark ? "#38bdf8" : "#0284c7");
    C.max = cssVar("--hot", dark ? "#ff7b5c" : "#e05336");
    C.min = cssVar("--cold", dark ? "#6aa8ff" : "#2563eb");
    C.fc = cssVar("--warn", dark ? "#f5b942" : "#d97706");
    C.band = dark ? "rgba(245,185,66,0.18)" : "rgba(217,119,6,0.15)";
    C.hl = cssVar("--alert", dark ? "#ff5470" : "#dc2626");
    C.bar = cssVar("--rain", dark ? "#5b9cf5" : "#2563eb");
    C.anomPos = C.max;
    C.anomNeg = C.bar;
    C.normal = cssVar("--faint", dark ? "#8d9bb0" : "#64748b");
    C.trend = dark ? "#c792ea" : "#7c3aed";
    C.trend2 = dark ? "#4ade80" : "#15803d";
    C.decHist = dark ? "#5f7fa6" : "#6482a8";
    C.zero = cssVar("--chart-axis", "#8fa1ba");
    C.vline = cssVar("--chart-vline", "#8fa1ba");
  }

  // ---------- language ----------
  function detectLang() {
    const q = new URLSearchParams(location.search).get("lang");
    if (q === "tc" || q === "en") return q;
    try { const s = localStorage.getItem("hk-weather-lang"); if (s === "tc" || s === "en") return s; } catch (e) {}
    const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ""];
    for (const l of langs) { if (/^zh/i.test(l)) return "tc"; if (/^en/i.test(l)) return "en"; }
    return "tc";
  }
  function setLang(l) {
    LANG = l;
    try { localStorage.setItem("hk-weather-lang", l); } catch (e) {}
    document.documentElement.lang = l === "tc" ? "zh-HK" : "en";
    document.querySelectorAll("[data-lang]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lang === l)));
    renderAll();
  }
  function applyStatic() {
    const vars = textVars();
    document.querySelectorAll("[data-i18n-placeholder]").forEach(n => { n.setAttribute("placeholder", t(n.dataset.i18nPlaceholder)); });
    document.querySelectorAll("[data-i18n]").forEach(n => {
      let s = t(n.dataset.i18n);
      for (const k in vars) s = s.split("{" + k + "}").join(vars[k]);
      n.textContent = s;
    });
    document.querySelectorAll("[data-i18n-aria]").forEach(n => n.setAttribute("aria-label", t(n.dataset.i18nAria)));
    document.title = t("title");
  }
  function fillVars(s) {
    const vars = textVars();
    for (const k in vars) s = s.split("{" + k + "}").join(vars[k]);
    return s;
  }
  function textVars() {
    const meta = D.meta || {};
    return {
      obs: fmtDate(meta.observed_through),
      retrieved: meta.retrieved_hkt || "",
      fc_issued: fmtIssued(meta.forecast_issued),
      t1: signed(D.trend_lines.annual_mean_temp_1885_2025.slope_per_decade, 2),
      t2: signed(D.trend_lines.annual_mean_temp_1996_2025.slope_per_decade, 2),
      r1: (D.trend_lines.annual_rainfall_1884_2025.slope_per_decade / 10).toFixed(1),
      ytd: D.year_to_date ? D.year_to_date.rainfall_mm.toFixed(1) : ""
    };
  }
  function signed(v, n) { return (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(n); }

  // ---------- briefing ----------
  function renderBriefing() {
    const ul = $("#brief-list");
    const items = (D.briefing && D.briefing[LANG]) || [];
    ul.innerHTML = items.map(s => `<li>${esc(s)}</li>`).join("");
    const kv = $("#now-kv");
    if (kv && D.current) {
      const c = D.current;
      const rows = [
        [t("now_warnings"), tc() ? c.warnings_tc : c.warnings_en, c.report_issued],
        [t("now_local"), tc() ? c.local_forecast_tc : c.local_forecast_en, c.local_forecast_issued],
        [t("now_outlook"), tc() ? c.outlook_tc : c.outlook_en, ""]
      ];
      kv.innerHTML = rows.filter(r => r[1]).map(r => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}${r[2] ? ` <span class="note">(${esc(r[2])})</span>` : ""}</dd>`).join("");
    }
  }

  // ---------- chart 1: annual mean temperature ----------
  function renderAnnualTemp() {
    const rows = D.annual.rows;
    const data = rows.map(r => [r[0], r[1]]);
    const vals = data.map(p => p[1]).filter(v => v != null);
    const ymin = Math.floor(Math.min(...vals) * 2) / 2 - 0.2, ymax = Math.ceil(Math.max(...vals) * 2) / 2 + 0.2;
    const series = [];
    series.push({ type: "line", data, color: C.mean, width: 1.4, tips: data.map(p => `${p[0]}: ${p[1] == null ? "—" : p[1].toFixed(1)} °C`) });
    const tl = D.trend_lines;
    if ($("#c1-trend-long").checked) {
      const a = tl.annual_mean_temp_1885_2025;
      series.push({ type: "line", data: [[a.from, a.intercept + a.slope * a.from], [a.to, a.intercept + a.slope * a.to]], color: C.trend, dash: "dashed", width: 1.6 });
    }
    if ($("#c1-trend-recent").checked) {
      const a = tl.annual_mean_temp_1996_2025;
      series.push({ type: "line", data: [[a.from, a.intercept + a.slope * a.from], [a.to, a.intercept + a.slope * a.to]], color: C.trend2, dash: "dashed", width: 1.6 });
    }
    if ($("#c1-normal").checked) {
      series.push({ type: "hline", y: D.annual_normals_1991_2020.annual_mean_temp_c, color: C.normal, dash: "dotted", label: t("legend_normal") + " " + D.annual_normals_1991_2020.annual_mean_temp_c.toFixed(1) + " °C" });
    }
    const xticks = []; for (let y = 1890; y <= 2020; y += 10) xticks.push(y);
    Charts.draw($("#chart-annual-temp"), {
      x: { type: "linear", min: 1883, max: 2027, ticks: xticks, label: t("year_axis") },
      y: { min: ymin, max: ymax, label: t("temp_axis") },
      series, ariaLabel: t("c1_title")
    });
    const lg = legendFor("chart-annual-temp");
    const items = [{ label: t("legend_obs_annual_temp"), color: C.mean }];
    if ($("#c1-trend-long").checked) items.push({ label: t("legend_trend_long"), color: C.trend, kind: "dashed" });
    if ($("#c1-trend-recent").checked) items.push({ label: t("legend_trend_recent"), color: C.trend2, kind: "dashed" });
    if ($("#c1-normal").checked) items.push({ label: t("legend_normal"), color: C.normal, kind: "dotted" });
    Charts.legend(lg, items);
  }

  function legendFor(id) {
    const plot = document.getElementById(id);
    let lg = plot.parentNode.querySelector(".legend");
    if (!lg) { lg = document.createElement("div"); lg.className = "legend"; plot.parentNode.insertBefore(lg, plot.nextSibling); }
    return lg;
  }

  // ---------- chart 2: annual rainfall ----------
  function renderAnnualRain() {
    const rows = D.annual.rows;
    const data = rows.map(r => [r[0], r[4]]);
    const ytd = D.year_to_date;
    const out = outlookAnnual();
    const range = out && out.annual_rainfall && out.annual_rainfall.range_mm;
    const ymax = Math.ceil(Math.max(...data.map(p => p[1] || 0), range ? range[1] : 0) / 500) * 500 + 100;
    const series = [{ type: "bars", data, color: C.bar, tips: data.map(p => `${p[0]}: ${p[1] == null ? "—" : p[1].toFixed(1)} mm`) }];
    series.push({ type: "hline", y: D.annual_normals_1991_2020.annual_rainfall_mm, color: C.normal, dash: "dotted" });
    if (ytd) {
      series.push({ type: "bars", data: [[ytd.year, ytd.rainfall_mm]], color: C.mean, barWidth: 6, tips: [`${ytd.year} → ${fmtDate(ytd.through)}: ${ytd.rainfall_mm.toFixed(1)} mm`] });
    }
    if (range) {
      series.push({ type: "segment", x: 2026, y1: range[0], y2: range[1], color: C.fc, width: 3, tips: `${t("legend_outlook_rain")}` });
    }
    const xticks = []; for (let y = 1890; y <= 2020; y += 10) xticks.push(y); xticks.push(2026);
    Charts.draw($("#chart-annual-rain"), {
      x: { type: "linear", min: 1882, max: 2028, ticks: xticks, label: t("year_axis") },
      y: { min: 0, max: ymax, label: t("rain_axis") },
      series, ariaLabel: t("c2_title")
    });
    const items = [{ label: t("legend_obs_rain"), color: C.bar, kind: "box" }, { label: t("legend_normal") + " " + D.annual_normals_1991_2020.annual_rainfall_mm.toFixed(1) + " mm", color: C.normal, kind: "dotted" }];
    if (ytd) items.push({ label: fillVars(t("legend_ytd")), color: C.mean, kind: "box" });
    if (range) items.push({ label: t("legend_outlook_rain"), color: C.fc });
    Charts.legend(legendFor("chart-annual-rain"), items);
  }
  function outlookAnnual() {
    const p = (D.outlooks && D.outlooks.products) || [];
    return p.find(x => x.product === "Annual Outlook");
  }

  // ---------- chart 3: monthly anomalies ----------
  function renderMonthlyAnom() {
    const sel = $("#c3-year");
    const year = Number(sel.value);
    const norm = {};
    D.normals_monthly.rows.forEach(r => { norm[r[0]] = r; });
    const rows = D.monthly.rows.filter(r => r[0] === year);
    const data = [], tips = [];
    for (let m = 1; m <= 12; m++) {
      const r = rows.find(x => x[1] === m);
      const v = r && r[2] != null && norm[m] ? Math.round((r[2] - norm[m][2]) * 10) / 10 : null;
      data.push([m, v, v == null ? null : v >= 0 ? C.anomPos : C.anomNeg]);
      tips.push(`${monthName(m)} ${year}: ${r && r[2] != null ? r[2].toFixed(1) : "—"} °C, ${tc() ? "正常值" : "normal"} ${norm[m] ? norm[m][2].toFixed(1) : "—"} °C, ${tc() ? "相差" : "difference"} ${v == null ? "—" : signed(v, 1)} °C`);
    }
    const vals = data.map(p => p[1]).filter(v => v != null);
    const ymax = Math.max(3.5, Math.ceil(Math.max(...vals, 0) + 0.5)), ymin = Math.min(-3.5, Math.floor(Math.min(...vals, 0) - 0.5));
    Charts.draw($("#chart-monthly-anom"), {
      x: { type: "linear", min: 0.4, max: 12.6, ticks: [1,2,3,4,5,6,7,8,9,10,11,12], format: monthShort },
      y: { min: ymin, max: ymax, label: t("anomaly_axis") },
      series: [{ type: "hline", y: 0, color: C.zero }, { type: "bars", data, barWidth: 34, tips }],
      ariaLabel: t("c3_title")
    });
    Charts.legend(legendFor("chart-monthly-anom"), [
      { label: tc() ? "高於正常值" : "Above normal", color: C.anomPos, kind: "box" },
      { label: tc() ? "低於正常值" : "Below normal", color: C.anomNeg, kind: "box" }
    ]);
  }
  function monthName(m) { return tc() ? `${m} 月` : ["January","February","March","April","May","June","July","August","September","October","November","December"][m - 1]; }
  function monthShort(m) { return tc() ? `${m}月` : ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][m - 1]; }

  // ---------- chart 4: daily observed + 9-day forecast with bounds ----------
  function renderDaily() {
    const start = $("#c4-start").value;
    const obs = D.recent_daily.rows.filter(r => r[0] >= start);
    const fc = D.forecast_9day.rows;
    const dn = {};
    D.daily_normals.rows.forEach(r => { dn[r[0]] = r; });
    const lastObs = D.meta.observed_through;
    const endX = fc.length ? fc[fc.length - 1][0] : lastObs;
    const mk = (rows, i) => rows.map(r => [r[0], r[i]]);
    const series = [];
    if ($("#c4-normal").checked) {
      const days = [];
      for (let d = start; d <= endX; d = addDays(d, 1)) { const k = d.slice(5); if (dn[k]) days.push([d, dn[k]]); }
      series.push({ type: "line", data: days.map(p => [p[0], p[1][1]]), color: C.normal, dash: "dotted", width: 1 });
      series.push({ type: "line", data: days.map(p => [p[0], p[1][2]]), color: C.normal, dash: "dotted", width: 1 });
      series.push({ type: "line", data: days.map(p => [p[0], p[1][3]]), color: C.normal, dash: "dotted", width: 1 });
    }
    series.push({ type: "line", data: mk(obs, 1), color: C.max, tips: obs.map(r => `${fmtDate(r[0])} · ${t("observed")} · ${tc() ? "最高" : "max"} ${fmt1(r[1])} °C`) });
    series.push({ type: "line", data: mk(obs, 2), color: C.mean, width: 2.2, tips: obs.map(r => `${fmtDate(r[0])} · ${t("observed")} · ${tc() ? "平均" : "mean"} ${fmt1(r[2])} °C`) });
    series.push({ type: "line", data: mk(obs, 3), color: C.min, tips: obs.map(r => `${fmtDate(r[0])} · ${t("observed")} · ${tc() ? "最低" : "min"} ${fmt1(r[3])} °C`) });

    // forecast band and bounds, connected from last observed daily max/min so the eye follows the series
    const lastRow = obs[obs.length - 1];
    const bandData = [], upData = [], loData = [], upTips = [], loTips = [];
    if (lastRow && fc.length && lastRow[0] < fc[0][0]) {
      bandData.push([lastRow[0], lastRow[1], lastRow[3]]);
      upData.push([lastRow[0], lastRow[1]]); loData.push([lastRow[0], lastRow[3]]);
      upTips.push(""); loTips.push("");
    }
    fc.forEach(r => {
      bandData.push([r[0], r[2], r[1]]);
      upData.push([r[0], r[2]]); loData.push([r[0], r[1]]);
      upTips.push(`${fmtDate(r[0])} · ${t("forecast")} · ${tc() ? "最高" : "max"} ${r[2]} °C`);
      loTips.push(`${fmtDate(r[0])} · ${t("forecast")} · ${tc() ? "最低" : "min"} ${r[1]} °C`);
    });
    series.push({ type: "band", data: bandData, fill: C.band });
    series.push({ type: "line", data: upData, color: C.fc, dash: "dashed", width: 2, tips: upTips });
    series.push({ type: "line", data: loData, color: C.fc, dash: "dashed", width: 2, tips: loTips });
    // divider at end of observed
    const divX = midpoint(lastObs, addDays(lastObs, 1));
    series.push({ type: "vline", x: divX, color: C.vline, dash: "dashed", label: t("legend_forecast_divider") });

    const all = obs.flatMap(r => [r[1], r[3]]).concat(fc.flatMap(r => [r[1], r[2]])).filter(v => v != null);
    const ymin = Math.floor(Math.min(...all) - 1), ymax = Math.ceil(Math.max(...all) + 1);
    const xticks = [];
    for (let d = start; d <= endX; d = addDays(d, 1)) { if (Number(d.slice(8)) % 5 === 0 || d === start) xticks.push(d); }
    Charts.draw($("#chart-daily"), {
      x: { type: "time", min: start, max: addDays(endX, 1), ticks: xticks, format: fmtShort },
      y: { min: ymin, max: ymax, label: t("temp_axis") },
      series, ariaLabel: t("c4_title")
    });
    const items = [
      { label: t("legend_obs_max"), color: C.max },
      { label: t("legend_obs_mean"), color: C.mean },
      { label: t("legend_obs_min"), color: C.min },
      { label: t("legend_fc_upper") + " / " + t("legend_fc_lower"), color: C.fc, kind: "dashed" },
      { label: t("legend_fc_band"), color: "rgba(210,105,30,0.35)", kind: "box" }
    ];
    if ($("#c4-normal").checked) items.push({ label: t("legend_daily_normal"), color: C.normal, kind: "dotted" });
    Charts.legend(legendFor("chart-daily"), items);
  }
  function midpoint(a, b) {
    const ta = +new Date(a + "T00:00:00Z"), tb = +new Date(b + "T00:00:00Z");
    return new Date((ta + tb) / 2).toISOString().slice(0, 19).replace("T", " ");
  }
  function fmt1(v) { return v == null ? "—" : Number(v).toFixed(1); }

  // ---------- chart 5: December extremes by year ----------
  function renderDecExtremes() {
    const v = $("#c5-var").value;
    const rows = D.december_extremes_by_year.rows;
    const idx = v === "max" ? 1 : 3, didx = v === "max" ? 2 : 4;
    const pts = rows.map(r => [r[0], r[idx], r[0] === 2026 ? C.hl : C.mean, r[0] === 2026 ? 5 : 2.5]);
    const tips = rows.map(r => `${r[0]}${r[7] < 28 ? t("partial") : ""}: ${fmt1(r[idx])} °C (${(r[didx] || []).map(x => x.replace("-", "/")).join(", ")})`);
    const vals = pts.map(p => p[1]).filter(x => x != null);
    const xticks = []; for (let y = 1890; y <= 2020; y += 10) xticks.push(y);
    Charts.draw($("#chart-dec-extremes"), {
      x: { type: "linear", min: 1882, max: 2028, ticks: xticks, label: t("year_axis") },
      y: { min: Math.floor(Math.min(...vals) - 1), max: Math.ceil(Math.max(...vals) + 1), label: t("temp_axis") },
      series: [{ type: "points", data: pts, tips }],
      ariaLabel: t("c5_title")
    });
    Charts.legend(legendFor("chart-dec-extremes"), [
      { label: t("legend_dec_hist"), color: C.mean, kind: "dot" },
      { label: t("legend_dec_2026") + t("partial"), color: C.hl, kind: "dot" }
    ]);
  }

  // ---------- chart 6: all December daily values ----------
  function renderDecDaily() {
    const v = $("#c6-var").value;
    const idx = v === "max" ? 1 : v === "mean" ? 2 : 3;
    const rows = D.december_daily.rows;
    const hist = [], cur = [], htips = [], ctips = [];
    rows.forEach(r => {
      const y = Number(r[0].slice(0, 4)), day = Number(r[0].slice(8));
      // small deterministic horizontal offset by year to reduce overlap
      const off = ((y * 37) % 11 - 5) * 0.06;
      const label = `${fmtDate(r[0])}: ${fmt1(r[idx])} °C`;
      if (y === 2026) { cur.push([day + off, r[idx]]); ctips.push(label); }
      else { hist.push([day + off, r[idx]]); htips.push(label); }
    });
    const vals = rows.map(r => r[idx]).filter(x => x != null);
    Charts.draw($("#chart-dec-daily"), {
      x: { type: "linear", min: 0, max: 32, ticks: [1, 5, 10, 15, 20, 25, 31], label: t("dec_day_axis") },
      y: { min: Math.floor(Math.min(...vals) - 1), max: Math.ceil(Math.max(...vals) + 1), label: t("temp_axis") },
      series: [
        { type: "points", data: hist, color: C.decHist, r: 2, opacity: 0.7, tips: htips },
        { type: "points", data: cur, color: C.hl, r: 5, opacity: 1, stroke: "#ffffff", tips: ctips }
      ],
      ariaLabel: t("c6_title")
    });
    Charts.legend(legendFor("chart-dec-daily"), [
      { label: t("legend_dec_hist"), color: C.decHist, kind: "dot" },
      { label: t("legend_dec_2026"), color: C.hl, kind: "dot" }
    ]);
  }

  // ---------- tables ----------
  function renderF9() {
    const rows = D.forecast_9day.rows;
    let h = `<thead><tr><th>${t("th_date")}</th><th>${t("th_day")}</th><th>${t("th_min")}</th><th>${t("th_max")}</th><th>${t("th_psr")}</th><th>${t("th_weather")}</th></tr></thead><tbody>`;
    rows.forEach(r => {
      h += `<tr><td class="nowrap">${esc(fmtDate(r[0]))}</td><td class="nowrap">${esc(tc() ? r[7] : r[6])}</td><td class="num">${r[1]}</td><td class="num">${r[2]}</td><td>${esc(psr(r[3]))}</td><td>${esc(tc() ? r[5] : r[4])}</td></tr>`;
    });
    $("#f9-table").innerHTML = h + "</tbody>";
  }
  function psr(s) {
    if (!tc()) return s;
    return { "Low": "低", "Medium Low": "中低", "Medium": "中", "Medium High": "中高", "High": "高" }[s] || s;
  }
  function renderOutlooks() {
    const ps = (D.outlooks && D.outlooks.products) || [];
    let h = `<thead><tr><th>${t("th_product")}</th><th>${t("th_period")}</th><th>${t("th_assessed")}</th><th>${t("th_temp")}</th><th>${t("th_rain")}</th><th>${t("th_other")}</th></tr></thead><tbody>`;
    const L = tc() ? "tc" : "en";
    ps.forEach(p => {
      let temp = "", rain = "", other = "";
      if (p.temperature) temp = p.temperature[L];
      if (p.rainfall) rain = p.rainfall[L];
      if (p.annual_mean_temperature) temp = p.annual_mean_temperature[L];
      if (p.annual_rainfall) rain = p.annual_rainfall[L];
      if (p.cold_days) other = (tc() ? "寒冷天氣日數：" : "Cold days: ") + p.cold_days[L];
      if (p.tropical_cyclones_within_500km) other = (tc() ? "進入香港 500 公里範圍內的熱帶氣旋數目：" : "Tropical cyclones entering 500 km of Hong Kong: ") + p.tropical_cyclones_within_500km[L];
      const name = tc() ? ({ "Monthly Forecast": "月預報", "Seasonal Forecast": "季度預報", "Annual Outlook": "全年展望" }[p.product] || p.product) : p.product;
      const url = tc() ? p.source_url_tc : p.source_url_en;
      let statusNote = "";
      if (p.display_status === "not_currently_shown") {
        const vs = tc() ? p.visible_status_tc : p.visible_status_en;
        statusNote = `<br><span class="note">${esc(t("outlook_not_shown"))}${vs ? " " + esc(vs) : ""}</span>`;
      }
      h += `<tr><td><span class="nowrap"><a href="${esc(url)}">${esc(name)}</a></span>${statusNote}</td><td>${esc(tc() ? (p.valid_period_tc || p.valid_period) : p.valid_period)}</td><td>${esc(fmtDate(p.assessment_date))}</td><td>${esc(temp)}</td><td>${esc(rain)}</td><td>${esc(other)}</td></tr>`;
    });
    $("#outlook-table").innerHTML = h + "</tbody>";
  }
  function renderUpdateStatus() {
    const el = $("#update-status");
    const meta = D.meta || {};
    if (!meta.last_auto_update_hkt) { el.hidden = true; return; }
    const failed = meta.update_failed_products || [];
    let txt = t("upd_ok").split("{upd}").join(meta.last_auto_update_hkt);
    if (failed.length) {
      txt += " " + t("upd_fail").split("{upd}").join(meta.last_auto_update_hkt).split("{failed}").join(failed.join(tc() ? "、" : ", "));
    }
    el.textContent = txt;
    el.hidden = false;
  }
  function renderSources() {
    const src = D.sources || [];
    let h = `<thead><tr><th>${t("th_source")}</th><th>${t("th_content")}</th><th>${t("th_retrieved")}</th></tr></thead><tbody>`;
    const seen = new Set();
    src.concat(STATION_SOURCES, window.HKObsSources ? window.HKObsSources() : []).filter(s => {
      const k = s.url + "\u0000" + (s.content_en || "");
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    }).forEach(s => {
      h += `<tr><td><a href="${esc(s.url)}">${esc(s.url)}</a></td><td>${esc(tc() ? s.content_tc : s.content_en)}</td><td class="nowrap">${esc(s.retrieved_hkt)}</td></tr>`;
    });
    $("#sources-table").innerHTML = h + "</tbody>";
  }

  function renderAll() {
    if (!D) return;
    syncChartColors();
    applyStatic();
    renderBriefing();
    renderAnnualTemp();
    renderAnnualRain();
    renderMonthlyAnom();
    renderDaily();
    renderDecExtremes();
    renderDecDaily();
    renderF9();
    renderOutlooks();
    renderSources();
    renderUpdateStatus();
  }

  // "Show from" options for the daily chart: first days of the months covered by recent_daily,
  // plus the 15th of the previous month, so the list follows the data as it grows.
  function fillDailyStartSelect() {
    const sel = $("#c4-start");
    const rows = D.recent_daily.rows;
    if (!rows.length) return;
    const first = rows[0][0], last = D.meta.observed_through || rows[rows.length - 1][0];
    const opts = [];
    let y = +first.slice(0, 4), m = +first.slice(5, 7);
    while (true) {
      const d = `${y}-${String(m).padStart(2, "0")}-01`;
      if (d > last) break;
      if (d >= first) opts.push(d);
      m += 1; if (m > 12) { m = 1; y += 1; }
    }
    const ld = new Date(last + "T00:00:00Z");
    const pm = new Date(Date.UTC(ld.getUTCFullYear(), ld.getUTCMonth() - 1, 15)).toISOString().slice(0, 10);
    if (pm >= first && pm <= last && !opts.includes(pm)) opts.push(pm);
    opts.sort();
    const prev = sel.value;
    sel.innerHTML = opts.map(d => `<option value="${d}">${d}</option>`).join("");
    // default: first day of the month before the latest observed month (about 30-60 days of observations)
    const def = opts.find(d => d === new Date(Date.UTC(ld.getUTCFullYear(), ld.getUTCMonth() - 1, 1)).toISOString().slice(0, 10)) || opts[0];
    sel.value = opts.includes(prev) ? prev : def;
  }

  function fillYearSelect() {
    const sel = $("#c3-year");
    const years = [...new Set(D.monthly.rows.map(r => r[0]))].sort((a, b) => b - a);
    sel.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join("");
    sel.value = String(Math.max(...years));
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-lang]").forEach(b => b.addEventListener("click", () => setLang(b.dataset.lang)));
    ["c1-trend-long", "c1-trend-recent", "c1-normal"].forEach(id => $("#" + id).addEventListener("change", renderAnnualTemp));
    $("#c3-year").addEventListener("change", renderMonthlyAnom);
    $("#c4-start").addEventListener("change", renderDaily);
    $("#c4-normal").addEventListener("change", renderDaily);
    $("#c5-var").addEventListener("change", renderDecExtremes);
    $("#c6-var").addEventListener("change", renderDecDaily);
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(renderAll, 150); });
    window.addEventListener("hk-theme-change", () => renderAll());
    loadStationSources().then(() => {
    fetch("data/history_forecast.json", { cache: "no-cache" })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(j => {
        D = j;
        fillYearSelect();
        fillDailyStartSelect();
        LANG = detectLang();
        document.documentElement.lang = LANG === "tc" ? "zh-HK" : "en";
        document.querySelectorAll("[data-lang]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.lang === LANG)));
        renderAll();
      })
      .catch(() => { $("#brief-list").innerHTML = `<li>${t("loading_error")}</li>`; });
    });
  });
})();
