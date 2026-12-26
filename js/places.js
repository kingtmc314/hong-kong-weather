/* Place analysis (per-station analysis of official HKO series) and combined chart (compare places).
   Data: data/stations.json, data/stations/climate/<CODE>.json, data/history_forecast.json (headquarters),
   data/regions.json (navigation grouping only). All values are official HKO values; figures computed by
   this site from those values are labelled as computed. */
(function () {
  const $ = s => document.querySelector(s);
  let LANG = document.documentElement.lang === "en" ? "en" : "tc";
  const tc = () => LANG === "tc";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const cache = {};
  let currentCode = null;
  let pScale = null;      // place chart scale
  let pVar = {};          // place chart variable per scale
  let cmp = [];           // comparison station codes (max 4)
  let cmpEl = "tmean";
  let cmpScale = "yearly";
  let cmpMode = "live";   // live | trend | diff | season | rank
  let cmpBase = "";       // baseline station code for diff mode
  let rankMetric = "temperature_c";
  let rankOrder = "desc";
  let rankRegion = "all";
  const MAX_CMP = 4;

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  function getCmpColors() {
    const dark = window.HKTheme && window.HKTheme.isDark();
    const c1 = cssVar("--accent", dark ? "#38bdf8" : "#0284c7");
    const c2 = dark ? "#f5b942" : "#d97706";
    const c3 = dark ? "#ff7b5c" : "#e11d48";
    const c4 = dark ? "#c084fc" : "#7c3aed";
    return [c1, c2, c3, c4];
  }

  const T = {
    tc: {
      tag_none: "尚未選擇地方",
      empty: "尚未選擇地方。請在上方地圖先選區域，再從清單或地圖選擇地方；也可以用網址 #station=站號 直接開啟。",
      go_map: "前往地圖選擇地方",
      region: "區域（導覽）",
      kind: { manned: "有人氣象站", aws: "自動氣象站", buoy: "自動氣象浮標", wind: "自動測風站", rainfall: "自動雨量站", rainfall_hourly: "過去一小時雨量站", visibility: "能見度站" },
      hq_suffix: "（總部）",
      add_cmp: "加入比較", in_cmp: "已在比較中", cmp_full: "比較已滿（最多 4 個地方）",
      latest_h: "最新讀數（天文台）",
      no_current: "天文台目前沒有在最新讀數產品中提供此站的讀數。",
      analysis_h: "簡短分析",
      chart_h: "歷年官方數據圖表",
      tab_daily: "每日", tab_monthly: "每月", tab_yearly: "每年",
      variable: "變量",
      official: "天文台官方數據", computed: "本研究以天文台每日數據計算",
      coverage_h: "數據涵蓋範圍", period: "期間", source: "來源類型",
      no_climate: "天文台氣候資訊服務沒有為此地方提供歷年氣候數據，因此沒有此地方的歷年圖表及分析。上方列出天文台目前提供的最新讀數。",
      no_climate_short: "沒有歷年氣候數據",
      no_climate_analysis: "沒有此地方的歷年官方氣候數據，因此不作歷年分析。",
      loading: "載入中…", load_err: "未能載入此地方的氣候數據。",
      hq_note: "天文台總部的長期氣候紀錄（1884 年起）亦載於「歷年圖表」、「預測」及「十二月紀錄」部分。",
      hq_link: "前往全港（總部）歷年圖表",
      fc_note: "天文台九日天氣預報及季節展望是全港預測，並非個別地方的預測。",
      fc_link: "前往全港九日預報",
      cur: {
        temperature_c: ["氣溫", "°C"], rh_pct: ["相對濕度", "%"], mslp_hpa: ["平均海平面氣壓", "百帕斯卡"],
        max_temp_since_midnight_c: ["午夜至今最高氣溫", "°C"], min_temp_since_midnight_c: ["午夜至今最低氣溫", "°C"],
        wind_dir_compass: ["風向", ""], wind_dir_deg: ["風向（度）", "°"], wind_speed_kmh: ["風速", "公里/小時"], wind_gust_kmh: ["陣風", "公里/小時"],
        rainfall_past_hour_mm: ["過去一小時雨量", "毫米"], visibility: ["能見度", ""], solar_global_wm2: ["太陽總輻射", "瓦/平方米"],
        grass_temp_c: ["草地溫度", "°C"], grass_min_temp_c: ["草地最低溫度", "°C"], heat_index: ["酷熱指數", ""], temp_change_24h_c: ["24 小時氣溫變化", "°C"]
      },
      compass: { North: "北", Northeast: "東北", East: "東", Southeast: "東南", South: "南", Southwest: "西南", West: "西", Northwest: "西北", Calm: "無風", Variable: "風向不定" },
      vars: {
        pressure_hpa: "平均氣壓 (百帕斯卡)", abs_daily_max_temp_c: "絕對每日最高氣溫 (°C)", mean_daily_max_temp_c: "平均每日最高氣溫 (°C)",
        mean_temp_c: "平均氣溫 (°C)", mean_daily_min_temp_c: "平均每日最低氣溫 (°C)", abs_daily_min_temp_c: "絕對每日最低氣溫 (°C)",
        dew_point_c: "平均露點溫度 (°C)", rh_pct: "平均相對濕度 (%)", cloud_pct: "平均雲量 (%)", rainfall_mm: "總雨量 (毫米)",
        sunshine_hours: "總日照時間 (小時)", wind_speed_kmh: "平均風速 (公里/小時)",
        daily_max_temp_c: "每日最高氣溫 (°C)", daily_mean_temp_c: "每日平均氣溫 (°C)", daily_min_temp_c: "每日最低氣溫 (°C)",
        annual_mean_temp_c: "每年平均氣溫 (°C)", mean_daily_max_c: "平均每日最高氣溫 (°C)", mean_daily_min_c: "平均每日最低氣溫 (°C)",
        annual_rainfall_mm: "每年總雨量 (毫米)", abs_daily_max_c: "絕對每日最高氣溫 (°C)", abs_daily_min_c: "絕對每日最低氣溫 (°C)",
        monthly_mean_temp_c: "每月平均氣溫 (°C)", monthly_rainfall_mm: "每月總雨量 (毫米)", daily_max_c: "每日最高氣溫 (°C)",
        daily_mean_c: "每日平均氣溫 (°C)", daily_min_c: "每日最低氣溫 (°C)", sunshine_hours_d: "日照時間 (小時)"
      },
      incomplete: "不完整", trace: "微量", not_computed: "未計算（部分日子缺數據）",
      inc_legend: "不完整的數值（按原文顯示）",
      implausible: "天文台數據包含明顯不合理的數值（{list}）。本頁按原文顯示，沒有修改；此數值不納入本研究計算的平均值。",
      offscale: "天文台數據包含明顯不合理的數值（{list}），超出圖表刻度範圍；本頁按原文列出，沒有修改。",
      a_period: "官方歷年數據涵蓋：{parts}。",
      a_part: "{scale} {a}–{b}（{kind}）",
      a_latest_year: "最近一個有完整數值的年份 {y}：{el} {v}{u}。",
      a_record: "本身完整年份的紀錄平均（{a}–{b}，共 {n} 年；本研究以該站天文台數據計算）：{v}{u}。{y} 年與這個平均相差 {d}{u}。",
      a_recent: "最近 {k} 個完整年份（{ra}–{rb}）平均 {rv}{u}，較早的完整年份（{ea}–{eb}，共 {en} 年）平均 {ev}{u}，相差 {d}{u}（本研究計算）。",
      a_extreme_hi: "紀錄內最高的{el}：{v}{u}（{y} 年）；最低：{w}{u}（{z} 年）。",
      a_hq_normal: "天文台總部 1991–2020 年正常值：每年平均氣溫 {t}°C，每年總雨量 {r} 毫米（天文台官方正常值）。",
      a_hq_latest: "{y} 年天文台總部每年平均氣溫 {v}°C，與 1991–2020 正常值相差 {d}°C（本研究計算）。",
      a_hq_rain: "{y} 年天文台總部每年總雨量 {v} 毫米，與 1991–2020 正常值相差 {d} 毫米（本研究計算）。",
      a_few: "此地方的完整每年數值只有 {n} 年，不足以比較近期與較長紀錄。",
      a_excluded: "標記為「不完整」的數值及明顯不合理的數值不納入上述平均值。",
      a_no_normals: "天文台沒有為此站發布氣候正常值，因此只與該站本身的紀錄比較，不會與天文台總部的正常值比較。",
      a_monthly_only: "此地方沒有每年數據，只有每月或每日數據；可在左方圖表選擇時間尺度查看。",
      a_more_table: "其他元素（雨量、風速等，如有）的每年數據摘要見下表。",
      stats_h: "每年數據摘要（本研究以天文台數據計算）",
      st_years: "年",
      st_element: "元素", st_latest: "最近完整年份", st_record: "紀錄平均", st_diff: "相差", st_recent: "最近 10 個完整年份平均", st_n: "完整年份數",
      // comparison studio
      cmp_modes: {
        live: "即時多維對比",
        trend: "歷年趨勢折線",
        diff: "站間差值分析",
        season: "12 個月氣候季節曲線",
        rank: "全港即時排行"
      },
      preset_label: "快速組合：",
      preset_classic: "經典四站",
      preset_coast: "海島 vs 內陸",
      preset_clear: "清空",
      cmp_series_h: "比較中的地方",
      cmp_none: "尚未加入地方。請選擇區域及地方後按「加入比較」，或點選右側快速組合／全港即時排行一鍵加入。",
      cmp_remove: "從比較中移除",
      cmp_full_msg: "最多可比較 4 個地方，請先移除一個。",
      cmp_pick_ph: "選擇地方…",
      cmp_all: "全部區域",
      cmp_missing: "此地方沒有這項官方數據",
      cmp_el: {
        tmean: "平均氣溫", tmax: "平均每日最高氣溫", tmin: "平均每日最低氣溫",
        abs_tmax: "絕對最高氣溫", abs_tmin: "絕對最低氣溫", trange: "平均日溫差（最高−最低）",
        dew: "平均露點溫度", rh: "平均相對濕度", rain: "總雨量",
        wind: "平均風速", pressure: "平均氣壓", sunshine: "總日照時間", cloud: "平均雲量"
      },
      cmp_el_daily: {
        tmean: "每日平均氣溫", tmax: "每日最高氣溫", tmin: "每日最低氣溫",
        abs_tmax: "每日最高氣溫", abs_tmin: "每日最低氣溫", trange: "每日溫差（最高−最低）",
        dew: "每日平均露點", rh: "每日平均相對濕度", rain: "每日總雨量",
        wind: "每日平均風速", pressure: "每日平均氣壓", sunshine: "每日日照時間", cloud: "每日平均雲量"
      },
      units: {
        tmean: "°C", tmax: "°C", tmin: "°C", abs_tmax: "°C", abs_tmin: "°C", trange: "°C",
        dew: "°C", rh: "%", rain: "毫米", wind: "公里/小時", pressure: "百帕斯卡", sunshine: "小時", cloud: "%"
      },
      cmp_note_align: "各線只在該站有官方數據的期間繪出；開始較遲的數列在圖中亦較遲開始。",
      cmp_note_start: "{name}：{scale}數據由 {a} 起。",
      cmp_note_missing: "{name}：沒有{scale}{el}的官方數據，因此沒有繪出。",
      cmp_note_computed: "{name}：{scale}數值為本研究以天文台每日數據計算。",
      cmp_note_trange: "日溫差為本研究以天文台官方最高與最低氣溫相減計算。",
      cmp_note_hq: "天文台總部：長期紀錄（1884 年起）；每日數據只包括近期日子。",
      cmp_note_none: "所選地方都沒有這項官方數據。請選擇其他變量或時間尺度。",
      cmp_note_empty: "加入 1–4 個地方即可進行多維比較。",
      cmp_diff_need2: "站間差值分析需要至少 2 個有該項數據的地方。請加入更多地方或切換變量。",
      cmp_diff_no_overlap: "所選地方與基準站沒有重疊的時間段。",
      cmp_diff_note: "正值表示該站高於基準站（{base}），負值表示低於基準站。",
      cmp_season_note: "12 個月氣候季節曲線為各站所有完整月份的多年平均（1 月至 12 月，本研究計算）。",
      cmp_radar_title: "6 軸即時雷達圖（相對全港即時範圍標準化）",
      cmp_bars_title: "即時分項橫向對比",
      cmp_live_note: "雷達圖各軸以現時全港氣象站的觀測上下限標準化，滑鼠移至頂點或查看右側條圖可見天文台原始讀數。",
      rank_count: "共 {n} 個氣象站有即時數據",
      rank_add: "+ 加入比較",
      rank_added: "✓ 已加入",
      year: "年份",
      month_axis: "月份",
      amp: "年較差",
      kpi_avg: "紀錄平均",
      kpi_latest: "最新",
      kpi_range: "高 / 低",
      kpi_trend: "每十年趨勢",
      kpi_diff_mean: "平均差值",
      kpi_diff_overlap: "重疊期數",
      kpi_diff_ext: "最大正 / 負差",
      scale_daily: "每日", scale_monthly: "每月", scale_yearly: "每年"
    },
    en: {
      tag_none: "No place selected",
      empty: "No place selected. Choose a region and then a place from the list or the map above, or open #station=CODE directly.",
      go_map: "Go to the map to choose a place",
      region: "Region (navigation)",
      kind: { manned: "Manned weather station", aws: "Automatic weather station", buoy: "Automatic weather buoy", wind: "Automatic wind station", rainfall: "Automatic rainfall station", rainfall_hourly: "Past-hour rainfall station", visibility: "Visibility station" },
      hq_suffix: " (headquarters)",
      add_cmp: "Add to comparison", in_cmp: "In comparison", cmp_full: "Comparison full (max. 4 places)",
      latest_h: "Latest readings (HKO)",
      no_current: "HKO does not currently provide readings for this station in its latest-readings products.",
      analysis_h: "Short analysis",
      chart_h: "Charts of official historical data",
      tab_daily: "Daily", tab_monthly: "Monthly", tab_yearly: "Yearly",
      variable: "Variable",
      official: "Official HKO data", computed: "Computed by this study from HKO daily data",
      coverage_h: "Data coverage", period: "Period", source: "Source",
      no_climate: "The HKO climatological information service does not provide a long-term climate series for this place, so there are no historical charts or analysis for it. The latest official readings available from HKO are listed above.",
      no_climate_short: "No long-term climate series",
      no_climate_analysis: "No long-term official climate series is available for this place, so no historical analysis is given.",
      loading: "Loading…", load_err: "Could not load the climate data for this place.",
      hq_note: "The long-term record of the Observatory headquarters (from 1884) is also shown in the Historical charts, Forecast and December records sections.",
      hq_link: "Go to territory-wide (headquarters) historical charts",
      fc_note: "The HKO 9-day weather forecast and seasonal outlooks are territory-wide forecasts, not forecasts for individual places.",
      fc_link: "Go to the territory-wide 9-day forecast",
      cur: {
        temperature_c: ["Temperature", "°C"], rh_pct: ["Relative humidity", "%"], mslp_hpa: ["Mean sea-level pressure", "hPa"],
        max_temp_since_midnight_c: ["Max. temp. since midnight", "°C"], min_temp_since_midnight_c: ["Min. temp. since midnight", "°C"],
        wind_dir_compass: ["Wind direction", ""], wind_dir_deg: ["Wind direction (degrees)", "°"], wind_speed_kmh: ["Wind speed", "km/h"], wind_gust_kmh: ["Gust", "km/h"],
        rainfall_past_hour_mm: ["Rainfall in the past hour", "mm"], visibility: ["Visibility", ""], solar_global_wm2: ["Global solar radiation", "W/m²"],
        grass_temp_c: ["Grass temperature", "°C"], grass_min_temp_c: ["Grass minimum temperature", "°C"], heat_index: ["Heat index", ""], temp_change_24h_c: ["24-hour temperature change", "°C"]
      },
      compass: {},
      vars: {
        pressure_hpa: "Mean pressure (hPa)", abs_daily_max_temp_c: "Absolute daily maximum temperature (°C)", mean_daily_max_temp_c: "Mean daily maximum temperature (°C)",
        mean_temp_c: "Mean temperature (°C)", mean_daily_min_temp_c: "Mean daily minimum temperature (°C)", abs_daily_min_temp_c: "Absolute daily minimum temperature (°C)",
        dew_point_c: "Mean dew point (°C)", rh_pct: "Mean relative humidity (%)", cloud_pct: "Mean cloud amount (%)", rainfall_mm: "Total rainfall (mm)",
        sunshine_hours: "Total sunshine (hours)", wind_speed_kmh: "Mean wind speed (km/h)",
        daily_max_temp_c: "Daily maximum temperature (°C)", daily_mean_temp_c: "Daily mean temperature (°C)", daily_min_temp_c: "Daily minimum temperature (°C)",
        annual_mean_temp_c: "Annual mean temperature (°C)", mean_daily_max_c: "Mean daily maximum temperature (°C)", mean_daily_min_c: "Mean daily minimum temperature (°C)",
        annual_rainfall_mm: "Annual total rainfall (mm)", abs_daily_max_c: "Absolute daily maximum temperature (°C)", abs_daily_min_c: "Absolute daily minimum temperature (°C)",
        monthly_mean_temp_c: "Monthly mean temperature (°C)", monthly_rainfall_mm: "Monthly total rainfall (mm)", daily_max_c: "Daily maximum temperature (°C)",
        daily_mean_c: "Daily mean temperature (°C)", daily_min_c: "Daily minimum temperature (°C)"
      },
      incomplete: "incomplete", trace: "trace", not_computed: "not computed (some days missing)",
      inc_legend: "Incomplete value (shown as published)",
      implausible: "The HKO data contains a clearly implausible value ({list}). It is shown as published and has not been altered; it is not included in averages computed by this study.",
      offscale: "The HKO data contains a clearly implausible value ({list}) beyond the chart scale. It is listed as published and has not been altered.",
      a_period: "Official historical data coverage: {parts}.",
      a_part: "{scale} {a}–{b} ({kind})",
      a_latest_year: "Latest year with a complete value, {y}: {el} {v}{u}.",
      a_record: "Average over this station's own complete years ({a}–{b}, {n} years; computed by this study from this station's HKO data): {v}{u}. {y} differs from this average by {d}{u}.",
      a_recent: "Average of the latest {k} complete years ({ra}–{rb}): {rv}{u}; average of the earlier complete years ({ea}–{eb}, {en} years): {ev}{u}; difference {d}{u} (computed by this study).",
      a_extreme_hi: "Highest {el} in the record: {v}{u} ({y}); lowest: {w}{u} ({z}).",
      a_hq_normal: "Observatory headquarters 1991–2020 normals: annual mean temperature {t}°C, annual rainfall {r} mm (official HKO normals).",
      a_hq_latest: "{y} annual mean temperature at the Observatory headquarters: {v}°C, {d}°C relative to the 1991–2020 normal (computed by this study).",
      a_hq_rain: "{y} annual rainfall at the Observatory headquarters: {v} mm, {d} mm relative to the 1991–2020 normal (computed by this study).",
      a_few: "This place has only {n} complete yearly values, too few to compare recent years with a longer record.",
      a_excluded: "Values flagged “incomplete” and clearly implausible values are not included in the averages above.",
      a_no_normals: "HKO does not publish climate normals for this station, so it is compared only with its own record, not with the Observatory headquarters normals.",
      a_monthly_only: "No yearly data are available for this place, only monthly or daily data; choose the time scale in the chart on the left.",
      a_more_table: "Summaries of other yearly elements (rainfall, wind speed, where available) are in the table below.",
      stats_h: "Summary of yearly data (computed by this study from HKO data)",
      st_years: "years",
      st_element: "Element", st_latest: "Latest complete year", st_record: "Record average", st_diff: "Difference", st_recent: "Latest 10 complete years, average", st_n: "Complete years",
      // comparison studio
      cmp_modes: {
        live: "Live Multi-Axis",
        trend: "Historical Trends",
        diff: "Station Difference",
        season: "12-Month Seasonal",
        rank: "Territory Ranking"
      },
      preset_label: "Presets:",
      preset_classic: "Classic 4",
      preset_coast: "Island vs Inland",
      preset_clear: "Clear",
      cmp_series_h: "Places in comparison",
      cmp_none: "No places added yet. Choose a region and a place above, use a preset, or add directly from Territory Ranking.",
      cmp_remove: "Remove from comparison",
      cmp_full_msg: "Up to 4 places can be compared; remove one first.",
      cmp_pick_ph: "Choose a place…",
      cmp_all: "All regions",
      cmp_missing: "No official data for this element at this place",
      cmp_el: {
        tmean: "Mean temperature", tmax: "Mean daily maximum temp.", tmin: "Mean daily minimum temp.",
        abs_tmax: "Absolute maximum temp.", abs_tmin: "Absolute minimum temp.", trange: "Diurnal temp. range (max−min)",
        dew: "Mean dew point", rh: "Mean relative humidity", rain: "Total rainfall",
        wind: "Mean wind speed", pressure: "Mean pressure", sunshine: "Total bright sunshine", cloud: "Mean cloud amount"
      },
      cmp_el_daily: {
        tmean: "Daily mean temperature", tmax: "Daily maximum temperature", tmin: "Daily minimum temperature",
        abs_tmax: "Daily maximum temperature", abs_tmin: "Daily minimum temperature", trange: "Daily temp. range (max−min)",
        dew: "Daily mean dew point", rh: "Daily mean relative humidity", rain: "Daily total rainfall",
        wind: "Daily mean wind speed", pressure: "Daily mean pressure", sunshine: "Daily bright sunshine", cloud: "Daily mean cloud amount"
      },
      units: {
        tmean: "°C", tmax: "°C", tmin: "°C", abs_tmax: "°C", abs_tmin: "°C", trange: "°C",
        dew: "°C", rh: "%", rain: "mm", wind: "km/h", pressure: "hPa", sunshine: "h", cloud: "%"
      },
      cmp_note_align: "Each line is drawn only for the period in which that station has official data; a series that starts later also starts later on the chart.",
      cmp_note_start: "{name}: {scale} data from {a}.",
      cmp_note_missing: "{name}: no official {scale} {el} data, so it is not drawn.",
      cmp_note_computed: "{name}: {scale} values computed by this study from HKO daily data.",
      cmp_note_trange: "Diurnal temperature range is computed as official maximum minus minimum temperature.",
      cmp_note_hq: "Observatory headquarters: long-term record (from 1884); daily data covers recent days only.",
      cmp_note_none: "None of the selected places has official data for this element. Choose another variable or time scale.",
      cmp_note_empty: "Add 1–4 places to compare them across multiple dimensions.",
      cmp_diff_need2: "Station difference analysis requires at least 2 places with data for this variable.",
      cmp_diff_no_overlap: "Selected places do not share overlapping periods with the baseline station.",
      cmp_diff_note: "Positive values indicate higher readings than the baseline ({base}); negative values indicate lower readings.",
      cmp_season_note: "12-month seasonal curves show the multi-year climatological mean for each calendar month (Jan–Dec, computed from complete monthly records).",
      cmp_radar_title: "6-Axis Live Radar (normalised to live territory range)",
      cmp_bars_title: "Live Metric Breakdown",
      cmp_live_note: "Each radar axis is normalised against the current Hong Kong station range; hover vertices or view the bars for exact official HKO readings.",
      rank_count: "{n} stations with live readings",
      rank_add: "+ Compare",
      rank_added: "✓ Added",
      year: "Year",
      month_axis: "Month",
      amp: "Amplitude",
      kpi_avg: "Record avg",
      kpi_latest: "Latest",
      kpi_range: "High / Low",
      kpi_trend: "Trend / decade",
      kpi_diff_mean: "Mean diff",
      kpi_diff_overlap: "Overlap",
      kpi_diff_ext: "Max + / −",
      scale_daily: "Daily", scale_monthly: "Monthly", scale_yearly: "Yearly"
    }
  };
  const tt = k => T[LANG][k];
  const fill = (s, vars) => { for (const k in vars) s = s.split("{" + k + "}").join(vars[k]); return s; };

  const stations = () => (window.HKMap ? window.HKMap.stations() : []);
  const stn = code => stations().find(s => s.code === code);
  const name = s => (tc() ? s.name_tc : s.name_en) + (s.is_hq ? tt("hq_suffix") : "");
  const regionName = code => {
    if (!window.HKMap) return "";
    const r = window.HKMap.regionOf(code);
    return r ? window.HKMap.regionName(r) : "";
  };

  // ---------- data helpers ----------
  function partToRows(part) {
    if (!part) return [];
    if (part.rows) return part.rows;
    const cols = part.columns || [];
    const vals = part.values || {};
    const n = Math.max(0, ...cols.map(c => (vals[c] || []).length));
    const out = [];
    for (let i = 0; i < n; i++) {
      const r = {};
      cols.forEach(c => { r[c] = (vals[c] || [])[i]; });
      const fl = {};
      for (const k in (part.flags || {})) if (part.flags[k][String(i)] != null) fl[k] = part.flags[k][String(i)];
      if (Object.keys(fl).length) r.flags = fl;
      out.push(r);
    }
    return out;
  }
  function hqParts() {
    const HQ = window.HKMap && window.HKMap.hq();
    if (!HQ) return null;
    const toRows = tbl => tbl.rows.map(r => { const o = {}; tbl.cols.forEach((c, i) => { o[c] = r[i]; }); return o; });
    return {
      yearly: { kind: "official_yearly_extract", rows: toRows(HQ.annual) },
      monthly: { kind: "official_monthly_extract", rows: toRows(HQ.monthly) },
      daily: { kind: "official_daily", rows: toRows(HQ.recent_daily) }
    };
  }
  function loadParts(code) {
    const s = stn(code);
    if (!s) return Promise.resolve(null);
    if (s.is_hq) return Promise.resolve(hqParts());
    if (!s.climate_file) return Promise.resolve(null);
    if (cache[code]) return Promise.resolve(cache[code]);
    const p = window.HKMap.loadClimate(s).then(c => {
      if (!c) return null;
      const parts = { daily: c.daily, monthly: c.monthly, yearly: c.yearly };
      cache[code] = parts;
      return parts;
    });
    return p;
  }
  const SCALES = ["daily", "monthly", "yearly"];
  function periodOf(r, scale) {
    if (scale === "daily") return r.date;
    if (scale === "monthly") return `${r.year}-${String(r.month).padStart(2, "0")}`;
    return r.year;
  }
  function numericVars(rows) {
    const skip = new Set(["year", "month", "date", "computed_from_daily", "flags", "wind_dir_deg", "rainfall_flag"]);
    const out = [];
    rows.forEach(r => { for (const k in r) if (!skip.has(k) && typeof r[k] === "number" && !out.includes(k)) out.push(k); });
    return out;
  }
  const VAR_PREF = ["mean_temp_c", "annual_mean_temp_c", "monthly_mean_temp_c", "daily_mean_temp_c", "daily_mean_c", "rainfall_mm", "annual_rainfall_mm", "monthly_rainfall_mm"];
  function defaultVar(vars) { return VAR_PREF.find(v => vars.includes(v)) || vars[0]; }
  function isRain(v) { return /rainfall/.test(v); }
  function isTemp(v) { return /temp|dew/.test(v); }
  function unitOf(v) {
    if (/rainfall/.test(v)) return tc() ? "毫米" : "mm";
    if (/temp|dew/.test(v)) return "°C";
    if (/rh|cloud/.test(v)) return "%";
    if (/pressure/.test(v)) return tc() ? "百帕斯卡" : "hPa";
    if (/wind_speed/.test(v)) return tc() ? "公里/小時" : "km/h";
    if (/sunshine/.test(v)) return tc() ? "小時" : "h";
    return "";
  }
  function unitSp(v) { const u = unitOf(v); return u === "°C" || u === "%" || !u ? u : " " + u; }
  function flagOf(r, v) { return r.flags && r.flags[v] ? String(r.flags[v]) : ""; }
  function implausibleVal(v, x) { return isTemp(v) && typeof x === "number" && (x > 45 || x < -30); }
  // usable for statistics computed by this study: numeric, not flagged incomplete / not computed, not implausible
  function usable(r, v) {
    const x = r[v];
    if (typeof x !== "number") return false;
    const f = flagOf(r, v);
    if (f && f !== "trace") return false;
    if (implausibleVal(v, x)) return false;
    return true;
  }
  function kindText(kind) { return kind === "computed_from_daily" ? tt("computed") : tt("official"); }
  function flagText(f) {
    if (!f) return "";
    if (f === "incomplete") return tt("incomplete");
    if (f === "trace") return tt("trace");
    if (String(f).startsWith("not_computed")) return tt("not_computed");
    return f;
  }
  const r1 = v => (Math.round(v * 10) / 10).toFixed(1);
  function signed(v, u) {
    const a = Math.abs(v);
    const s = a < 0.05 ? "0.0" : r1(a);
    return (v >= 0.05 ? "+" : v <= -0.05 ? "−" : "") + s + (u || "");
  }
  const mean = arr => arr.reduce((a, b) => a + b, 0) / arr.length;

  // element mapping for comparison: 13 historical variables (station files and HQ)
  const CMP_VARS = {
    tmean:    { yearly: ["mean_temp_c", "annual_mean_temp_c"], monthly: ["mean_temp_c", "monthly_mean_temp_c"], daily: ["daily_mean_temp_c", "daily_mean_c"] },
    tmax:     { yearly: ["mean_daily_max_temp_c", "mean_daily_max_c"], monthly: ["mean_daily_max_temp_c", "mean_daily_max_c"], daily: ["daily_max_temp_c", "daily_max_c"] },
    tmin:     { yearly: ["mean_daily_min_temp_c", "mean_daily_min_c"], monthly: ["mean_daily_min_temp_c", "mean_daily_min_c"], daily: ["daily_min_temp_c", "daily_min_c"] },
    abs_tmax: { yearly: ["abs_daily_max_temp_c", "abs_daily_max_c"], monthly: ["abs_daily_max_temp_c", "abs_daily_max_c"], daily: ["daily_max_temp_c", "daily_max_c"] },
    abs_tmin: { yearly: ["abs_daily_min_temp_c", "abs_daily_min_c"], monthly: ["abs_daily_min_temp_c", "abs_daily_min_c"], daily: ["daily_min_temp_c", "daily_min_c"] },
    trange:   { derived: true },
    dew:      { yearly: ["dew_point_c"], monthly: ["dew_point_c"], daily: ["dew_point_c"] },
    rh:       { yearly: ["rh_pct"], monthly: ["rh_pct"], daily: ["rh_pct"] },
    rain:     { yearly: ["rainfall_mm", "annual_rainfall_mm"], monthly: ["rainfall_mm", "monthly_rainfall_mm"], daily: ["rainfall_mm"] },
    wind:     { yearly: ["wind_speed_kmh"], monthly: ["wind_speed_kmh"], daily: ["wind_speed_kmh"] },
    pressure: { yearly: ["pressure_hpa"], monthly: ["pressure_hpa"], daily: ["pressure_hpa"] },
    sunshine: { yearly: ["sunshine_hours"], monthly: ["sunshine_hours"], daily: ["sunshine_hours", "sunshine_hours_d"] },
    cloud:    { yearly: ["cloud_pct"], monthly: ["cloud_pct"], daily: ["cloud_pct"] }
  };
  const CMP_ELS = ["tmean", "tmax", "tmin", "abs_tmax", "abs_tmin", "trange", "dew", "rh", "rain", "wind", "pressure", "sunshine", "cloud"];
  function varKey(rows, el, scale) {
    const spec = CMP_VARS[el];
    if (!spec || spec.derived) return null;
    const cands = spec[scale] || [];
    return cands.find(k => rows.some(r => typeof r[k] === "number")) || null;
  }
  function cmpElLabel(el, scale) {
    return (scale === "daily" ? tt("cmp_el_daily")[el] : tt("cmp_el")[el]);
  }

  // ======================= PLACE ANALYSIS =======================
  function renderPlace() {
    const view = $("#place-view");
    if (!view) return;
    const code = currentCode;
    const s = code ? stn(code) : null;
    const tag = $("#place-tag");
    if (!s) {
      if (tag) tag.textContent = tt("tag_none");
      view.innerHTML = `<div class="place-empty">${esc(tt("empty"))} <a href="#map-section">${esc(tt("go_map"))}</a></div>`;
      return;
    }
    if (tag) tag.textContent = `${s.code} · ${name(s)}`;
    const rg = regionName(s.code);
    const REG = window.HKMap.regions();
    const rn = REG && REG.station_notes ? REG.station_notes[s.code] : null;
    const inCmp = cmp.includes(s.code);
    let h = `<div class="place-head">
      <div class="place-head__row"><h3>${esc(name(s))}</h3><span class="stn-code">${esc(s.code)}</span>
        <span class="stn-kind">${esc(tt("kind")[s.kind] || s.kind)}</span>
        ${rg ? `<span class="stn-kind">· ${esc(tt("region"))}: ${esc(rg)}</span>` : ""}
        ${rn ? `<span class="stn-kind region-note-inline">${esc(tc() ? rn.note_tc : rn.note_en)}</span>` : ""}
        <button type="button" class="btn-mini" id="place-add-cmp" style="margin-left:auto" ${(!inCmp && cmp.length >= MAX_CMP) ? "disabled" : ""}>${esc(inCmp ? tt("in_cmp") : (cmp.length >= MAX_CMP ? tt("cmp_full") : tt("add_cmp")))}</button>
      </div>
    </div>
    <div class="place-grid">
      <div class="place-main">
        <h4>${esc(tt("chart_h"))}</h4>
        <div id="place-chart-ui"><p class="note">${esc(tt("loading"))}</p></div>
      </div>
      <div class="place-side">
        <h4>${esc(tt("latest_h"))}</h4>
        <div id="place-latest">${latestHtml(s)}</div>
        <h4 style="margin-top:14px">${esc(tt("analysis_h"))}</h4>
        <div id="place-analysis"><p class="note">${esc(tt("loading"))}</p></div>
        <div class="callout">${esc(tt("fc_note"))} <a href="#forecast">${esc(tt("fc_link"))}</a></div>
      </div>
    </div>`;
    view.innerHTML = h;
    const b = $("#place-add-cmp");
    if (b) b.addEventListener("click", () => {
      if (cmp.includes(s.code)) { removeCmp(s.code); }
      else addCmp(s.code);
    });

    loadParts(s.code).then(parts => {
      if (currentCode !== s.code) return;
      renderPlaceChart(s, parts);
      renderAnalysis(s, parts);
    }).catch(() => {
      if (currentCode !== s.code) return;
      $("#place-chart-ui").innerHTML = `<p class="note">${esc(tt("load_err"))}</p>`;
      $("#place-analysis").innerHTML = `<p class="note">${esc(tt("load_err"))}</p>`;
    });
  }

  const CUR_ORDER = ["temperature_c", "max_temp_since_midnight_c", "min_temp_since_midnight_c", "temp_change_24h_c", "rh_pct", "mslp_hpa",
    "rainfall_past_hour_mm", "wind_dir_compass", "wind_speed_kmh", "wind_gust_kmh", "visibility", "solar_global_wm2",
    "grass_temp_c", "grass_min_temp_c", "heat_index"];
  function fmtVal(v) {
    if (v == null) return "—";
    if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
    return String(v);
  }
  function latestHtml(s) {
    const cur = s.current || {};
    const keys = CUR_ORDER.filter(k => cur[k]);
    if (!keys.length) return `<p class="note">${esc(tt("no_current"))}</p>`;
    return `<div class="obs-grid">` + keys.map(k => {
      const o = cur[k];
      let v = o.value;
      if (k === "wind_dir_compass" && tc()) v = tt("compass")[v] || v;
      const unit = tt("cur")[k][1];
      const shown = o.flag === "unavailable" || v == null ? "—" : esc(fmtVal(v));
      return `<div class="obs"><div class="obs__k">${esc(tt("cur")[k][0])}</div><div class="obs__v">${shown}${unit && shown !== "—" ? `<small>${esc(unit)}</small>` : ""}</div><div class="obs__t">${esc((o.time_hkt || "").replace(" HKT", ""))}</div></div>`;
    }).join("") + `</div>`;
  }

  function availableScales(parts) {
    if (!parts) return [];
    return SCALES.filter(k => partToRows(parts[k]).some(r => numericVars([r]).length));
  }

  function renderPlaceChart(s, parts) {
    const el = $("#place-chart-ui");
    const avail = availableScales(parts);
    if (!avail.length) {
      el.innerHTML = `<div class="callout">${esc(tt("no_climate"))}</div>`;
      return;
    }
    if (!pScale || !avail.includes(pScale)) pScale = avail.includes("yearly") ? "yearly" : avail[avail.length - 1];
    const rows = partToRows(parts[pScale]);
    const vars = numericVars(rows);
    if (!pVar[pScale] || !vars.includes(pVar[pScale])) pVar[pScale] = defaultVar(vars);
    let h = "";
    if (s.is_hq) h += `<div class="callout" style="margin:0 0 8px">${esc(tt("hq_note"))} <a href="#history">${esc(tt("hq_link"))}</a></div>`;
    h += `<div class="tabs" role="tablist">` + SCALES.map(k =>
      `<button type="button" role="tab" data-pscale="${k}" aria-selected="${pScale === k}" ${avail.includes(k) ? "" : "disabled"}>${esc(tt("tab_" + k))}</button>`).join("") + `</div>`;
    h += `<div class="ctl-row"><label>${esc(tt("variable"))} <select id="place-var">${vars.map(v => `<option value="${esc(v)}" ${v === pVar[pScale] ? "selected" : ""}>${esc(tt("vars")[v] || v)}</option>`).join("")}</select></label>`;
    h += `<span class="note">${esc(kindText(parts[pScale].kind))}</span></div>`;
    h += `<div class="place-chart" id="place-chart"></div><div class="legend" id="place-legend"></div><div id="place-chart-notes"></div>`;
    h += `<div style="margin-top:10px">${coverageTable(parts)}</div>`;
    el.innerHTML = h;
    el.querySelectorAll("button[data-pscale]").forEach(b => b.addEventListener("click", () => {
      if (b.disabled) return;
      pScale = b.dataset.pscale;
      renderPlaceChart(s, parts);
    }));
    const vs = $("#place-var");
    if (vs) vs.addEventListener("change", () => { pVar[pScale] = vs.value; drawPlaceChart(rows, pScale, vs.value); });
    if (vars.length) drawPlaceChart(rows, pScale, pVar[pScale]);
  }

  function coverageTable(parts) {
    let h = `<table class="coverage"><thead><tr><th>${esc(tt("coverage_h"))}</th><th>${esc(tt("period"))}</th><th>${esc(tt("source"))}</th></tr></thead><tbody>`;
    SCALES.forEach(k => {
      const p = parts[k];
      const rows = partToRows(p);
      if (!rows.length) return;
      const a = periodOf(rows[0], k), b = periodOf(rows[rows.length - 1], k);
      h += `<tr><td>${esc(tt("tab_" + k))}</td><td class="mono">${esc(a)} – ${esc(b)}</td><td>${esc(kindText(p.kind))}</td></tr>`;
    });
    return h + `</tbody></table>`;
  }

  // single-series chart for the place analysis
  function drawPlaceChart(rows, scale, v) {
    const container = $("#place-chart");
    if (!container) return;
    const byX = {};
    rows.forEach(r => { const x = periodOf(r, scale); if (x != null) byX[x] = r; });
    const keys = Object.keys(byX).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const pts = keys.length ? continuousPeriods(scale, scale === "yearly" ? +keys[0] : keys[0], scale === "yearly" ? +keys[keys.length - 1] : keys[keys.length - 1])
      .map(x => { const r = byX[x] || {}; return { x, v: typeof r[v] === "number" ? r[v] : null, r }; }) : [];
    const bad = pts.filter(p => p.v != null && implausibleVal(v, p.v));
    const plotted = pts.map(p => ({ x: p.x, v: (p.v != null && implausibleVal(v, p.v)) ? null : p.v, r: p.r }));
    const nums = plotted.map(p => p.v).filter(x => x != null);
    const notes = $("#place-chart-notes");
    if (notes) notes.innerHTML = "";
    if (!nums.length) { container.innerHTML = `<p class="note">—</p>`; return; }
    let ymin = Math.min(...nums), ymax = Math.max(...nums);
    if (isRain(v)) ymin = 0;
    else { const pad = Math.max(1.5, (ymax - ymin) * 0.12); ymin = Math.floor((ymin - pad) * 10) / 10; ymax = Math.ceil((ymax + pad) * 10) / 10; }
    if (!isRain(v) && ymax <= ymin) ymax = ymin + 2;
    const xspec = xSpec(scale, pts.map(p => p.x), container);
    const data = plotted.map(p => [xval(scale, p.x), p.v]);
    const tips = pts.map(p => {
      const f = flagOf(p.r, v) ? ` (${flagText(flagOf(p.r, v))})` : "";
      return `${p.x}: ${p.v == null ? "—" : p.v}${p.v != null && unitOf(v) ? " " + unitOf(v) : ""}${f}`;
    });
    const series = [];
    if (isRain(v)) series.push({ type: "bars", data, color: cssVar("--rain", "#2563eb"), tips });
    else series.push({ type: "line", data, color: /min/.test(v) ? cssVar("--cold", "#2563eb") : /max/.test(v) ? cssVar("--hot", "#e05336") : cssVar("--accent", "#0284c7"), width: data.length > 240 ? 1.1 : 1.8, tips });
    const inc = plotted.filter(p => p.v != null && flagOf(p.r, v) && flagOf(p.r, v) !== "trace").map(p => [xval(scale, p.x), p.v]);
    if (inc.length) series.push({ type: "points", data: inc, color: cssVar("--warn", "#d97706"), r: 3, stroke: cssVar("--surface", "#ffffff") });
    Charts.draw(container, {
      x: xspec, y: { min: ymin, max: ymax, label: tt("vars")[v] || v }, series,
      margin: { left: 56, right: 14, top: 12, bottom: 40 }, ariaLabel: tt("vars")[v] || v
    });
    const items = [];
    if (inc.length) items.push({ label: tt("inc_legend"), color: cssVar("--warn", "#d97706"), kind: "dot" });
    Charts.legend($("#place-legend"), items);
    if (bad.length && notes) {
      const list = bad.map(p => `${p.x}: ${p.v} °C`).join(tc() ? "；" : "; ");
      notes.innerHTML = `<div class="callout callout--warn">${esc(fill(tt("offscale"), { list }))}</div>`;
    }
  }

  function continuousPeriods(scale, a, b) {
    const out = [];
    if (a == null || b == null) return out;
    if (scale === "yearly") { for (let y = +a; y <= +b; y++) out.push(y); return out; }
    if (scale === "monthly") {
      let y = +String(a).slice(0, 4), m = +String(a).slice(5, 7);
      while (true) {
        const x = `${y}-${String(m).padStart(2, "0")}`;
        out.push(x);
        if (x === b) break;
        m++; if (m === 13) { m = 1; y++; }
        if (out.length > 5000) break;
      }
      return out;
    }
    let d = new Date(a + "T00:00:00Z");
    while (true) {
      const x = d.toISOString().slice(0, 10);
      out.push(x);
      if (x === b || out.length > 5000) break;
      d = new Date(d.getTime() + 86400000);
    }
    return out;
  }

  function xval(scale, x) {
    if (scale === "yearly") return x;
    if (scale === "monthly") return x + "-15";
    return x;
  }
  function xSpec(scale, xs, container) {
    if (scale === "yearly") {
      const y0 = xs[0], y1 = xs[xs.length - 1];
      const span = y1 - y0;
      const step = span > 80 ? 20 : span > 30 ? 10 : span > 12 ? 5 : span > 5 ? 2 : 1;
      const ticks = [];
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) ticks.push(y);
      return { type: "linear", min: y0 - 1, max: y1 + 1, ticks, label: tt("year") };
    }
    if (scale === "monthly") {
      const span = (+xs[xs.length - 1].slice(0, 4)) - (+xs[0].slice(0, 4));
      const step = span > 80 ? 20 : span > 30 ? 10 : span > 12 ? 5 : span > 5 ? 2 : 1;
      const ticks = [];
      xs.forEach(x => { if (x.endsWith("-01") && (+x.slice(0, 4)) % step === 0) ticks.push(x + "-01"); });
      return { type: "time", min: xs[0] + "-01", max: xs[xs.length - 1] + "-28", ticks, format: x => String(x).slice(0, 4) };
    }
    const ticks = [];
    const n = container && container.clientWidth < 480 ? 4 : 8;
    xs.forEach((x, i) => { if (i % Math.ceil(xs.length / n) === 0) ticks.push(x); });
    const narrow = container && container.clientWidth < 480;
    return { type: "time", min: xs[0], max: xs[xs.length - 1], ticks, format: x => narrow ? String(x).slice(2, 7) : String(x).slice(0, 7) };
  }

  // ---------- short analysis ----------
  // Elements summarised: yearly mean temperature, yearly rainfall, yearly mean wind speed (those available).
  const AN_ELS = [
    { el: "tmean", tc: "每年平均氣溫", en: "annual mean temperature" },
    { el: "rain", tc: "每年總雨量", en: "annual total rainfall" },
    { el: "wind", tc: "每年平均風速", en: "annual mean wind speed" }
  ];
  function yearlyStats(parts, el) {
    const rows = partToRows(parts && parts.yearly);
    const k = varKey(rows, el, "yearly");
    if (!k) return null;
    const use = rows.filter(r => usable(r, k)).map(r => ({ y: r.year, v: r[k] }));
    if (!use.length) return null;
    const latest = use[use.length - 1];
    const rec = mean(use.map(p => p.v));
    const hi = use.reduce((a, b) => (b.v > a.v ? b : a));
    const lo = use.reduce((a, b) => (b.v < a.v ? b : a));
    let recent = null;
    if (use.length >= 15) {
      const last = use.slice(-10), earlier = use.slice(0, -10);
      recent = { k: last.length, ra: last[0].y, rb: last[last.length - 1].y, rv: mean(last.map(p => p.v)),
        ea: earlier[0].y, eb: earlier[earlier.length - 1].y, en: earlier.length, ev: mean(earlier.map(p => p.v)) };
    }
    return { key: k, n: use.length, a: use[0].y, b: use[use.length - 1].y, latest, rec, hi, lo, recent };
  }

  function coverageSentence(parts) {
    const ps = [];
    SCALES.slice().reverse().forEach(k => {
      const rows = partToRows(parts[k]);
      if (!rows.length) return;
      ps.push(fill(tt("a_part"), { scale: tt("tab_" + k), a: periodOf(rows[0], k), b: periodOf(rows[rows.length - 1], k), kind: kindText(parts[k].kind) }));
    });
    return fill(tt("a_period"), { parts: ps.join(tc() ? "；" : "; ") });
  }

  function renderAnalysis(s, parts) {
    const el = $("#place-analysis");
    if (!el) return;
    if (!parts || !availableScales(parts).length) {
      el.innerHTML = `<p class="note">${esc(tt("no_climate_analysis"))}</p>`;
      return;
    }
    const items = [coverageSentence(parts)];
    const statsRows = [];
    const yrows = partToRows(parts.yearly);
    // Primary element for the narrative: annual mean temperature, else annual rainfall, else annual wind speed.
    const stats = AN_ELS.map(({ el: e, tc: ltc, en: len }) => ({ e, lab: tc() ? ltc : len, st: yearlyStats(parts, e) })).filter(x => x.st);
    stats.forEach(x => statsRows.push({ lab: x.lab, u: unitSp(x.st.key), st: x.st }));
    if (stats.length) {
      const { lab, st } = stats[0];
      const u = unitSp(st.key);
      items.push(fill(tt("a_latest_year"), { y: st.latest.y, el: lab, v: r1(st.latest.v), u }));
      if (st.n >= 3) items.push(fill(tt("a_record"), { a: st.a, b: st.b, n: st.n, v: r1(st.rec), u, y: st.latest.y, d: signed(st.latest.v - st.rec, "") }));
      if (st.recent) {
        items.push(fill(tt("a_recent"), { k: st.recent.k, ra: st.recent.ra, rb: st.recent.rb, rv: r1(st.recent.rv), u,
          ea: st.recent.ea, eb: st.recent.eb, en: st.recent.en, ev: r1(st.recent.ev), d: signed(st.recent.rv - st.recent.ev, "") }));
      }
      if (st.n >= 3) items.push(fill(tt("a_extreme_hi"), { el: lab, v: r1(st.hi.v), u, y: st.hi.y, w: r1(st.lo.v), z: st.lo.y }));
      if (stats.length > 1) items.push(tt("a_more_table"));
    }
    if (s.is_hq) {
      const HQ = window.HKMap.hq();
      const nm = HQ && HQ.annual_normals_1991_2020;
      if (nm) {
        items.push(fill(tt("a_hq_normal"), { t: r1(nm.annual_mean_temp_c), r: r1(nm.annual_rainfall_mm) }));
        const t = yearlyStats(parts, "tmean"), rr = yearlyStats(parts, "rain");
        if (t) items.push(fill(tt("a_hq_latest"), { y: t.latest.y, v: r1(t.latest.v), d: signed(t.latest.v - nm.annual_mean_temp_c, "") }));
        if (rr) items.push(fill(tt("a_hq_rain"), { y: rr.latest.y, v: r1(rr.latest.v), d: signed(rr.latest.v - nm.annual_rainfall_mm, "") }));
      }
    } else if (statsRows.length) {
      items.push(tt("a_no_normals"));
    }
    if (!yrows.length) items.push(tt("a_monthly_only"));
    else if (statsRows.length && statsRows.every(x => x.st.n < 3)) items.push(fill(tt("a_few"), { n: Math.max(...statsRows.map(x => x.st.n)) }));
    // implausible values in yearly data
    const bad = [];
    yrows.forEach(r => { for (const k in r) if (implausibleVal(k, r[k])) bad.push(`${r.year}: ${r[k]} °C`); });
    let h = `<ul class="analysis">` + items.map(x => `<li>${esc(x)}</li>`).join("") + `</ul>`;
    if (statsRows.length) h += `<p class="note" style="margin:6px 0 0">${esc(tt("a_excluded"))}</p>`;
    if (bad.length) h += `<div class="callout callout--warn">${esc(fill(tt("implausible"), { list: bad.join(tc() ? "；" : "; ") }))}</div>`;
    if (statsRows.length) {
      h += `<div style="margin-top:10px"><table class="stats"><tbody>`;
      statsRows.forEach(({ lab, u, st }) => {
        h += `<tr class="st-block"><td><div class="st-name">${esc(lab)}</div><div class="st-grid">` +
          `<div><span>${esc(tt("st_latest"))}</span><b>${esc(st.latest.y)}: ${r1(st.latest.v)}${esc(u)}</b></div>` +
          `<div><span>${esc(tt("st_record"))} (${st.n} ${esc(tt("st_years"))})</span><b>${st.n >= 3 ? r1(st.rec) + esc(u) : "—"}</b></div>` +
          `<div><span>${esc(tt("st_diff"))}</span><b>${st.n >= 3 ? signed(st.latest.v - st.rec, "") : "—"}</b></div>` +
          `<div><span>${esc(tt("st_recent"))}</span><b>${st.recent ? r1(st.recent.rv) + esc(u) : "—"}</b></div>` +
          `</div></td></tr>`;
      });
      h += `</tbody></table><p class="note" style="margin:4px 0 0">${esc(tt("stats_h"))}</p></div>`;
    }
    el.innerHTML = h;
  }

  // ======================= MULTI-DIMENSIONAL COMPARISON STUDIO =======================
  const CMP_MODES = ["live", "trend", "diff", "season", "rank"];
  const LIVE_AXES = [
    { key: "temperature_c",           tc: "氣溫",       en: "Temp.",     unitTc: "°C",    unitEn: "°C",   minFloor: 5,   maxCeil: 38 },
    { key: "rh_pct",                  tc: "相對濕度",   en: "Humidity",  unitTc: "%",     unitEn: "%",    minFloor: 20,  maxCeil: 100 },
    { key: "wind_speed_kmh",          tc: "風速",       en: "Wind",      unitTc: "km/h",  unitEn: "km/h", minFloor: 0,   maxCeil: 40 },
    { key: "wind_gust_kmh",           tc: "陣風",       en: "Gust",      unitTc: "km/h",  unitEn: "km/h", minFloor: 0,   maxCeil: 65 },
    { key: "rainfall_past_hour_mm",   tc: "1小時雨量",  en: "1h Rain",   unitTc: "毫米",  unitEn: "mm",   minFloor: 0,   maxCeil: 20 },
    { key: "mslp_hpa",                tc: "海平面氣壓", en: "Pressure",  unitTc: "百帕",  unitEn: "hPa",  minFloor: 1000, maxCeil: 1025 }
  ];
  const RANK_METRICS = [
    { key: "temperature_c",             tc: "即時氣溫",       en: "Air temperature",        unitTc: "°C",    unitEn: "°C" },
    { key: "rh_pct",                    tc: "相對濕度",       en: "Relative humidity",      unitTc: "%",     unitEn: "%" },
    { key: "wind_speed_kmh",            tc: "10 分鐘平均風速", en: "10-min mean wind",       unitTc: "km/h",  unitEn: "km/h" },
    { key: "wind_gust_kmh",             tc: "陣風",           en: "Wind gust",              unitTc: "km/h",  unitEn: "km/h" },
    { key: "rainfall_past_hour_mm",     tc: "過去一小時雨量", en: "Past-hour rainfall",     unitTc: "毫米",  unitEn: "mm" },
    { key: "mslp_hpa",                  tc: "平均海平面氣壓", en: "Mean sea-level pressure", unitTc: "百帕", unitEn: "hPa" },
    { key: "max_temp_since_midnight_c", tc: "午夜至今最高溫", en: "Max temp since midnight", unitTc: "°C",   unitEn: "°C" },
    { key: "min_temp_since_midnight_c", tc: "午夜至今最低溫", en: "Min temp since midnight", unitTc: "°C",   unitEn: "°C" },
    { key: "temp_change_24h_c",         tc: "24 小時氣溫變化", en: "24h temp change",        unitTc: "°C",   unitEn: "°C" }
  ];

  let cmpRegion = "all";

  function liveNum(s, key) {
    const o = s && s.current && s.current[key];
    if (!o || o.value == null || o.flag === "unavailable") return null;
    return typeof o.value === "number" && Number.isFinite(o.value) ? o.value : null;
  }

  function linearSlopePerDecade(pts) {
    const valid = pts.filter(p => typeof p.x === "number" && p.v != null && !p.bad && (!p.f || p.f === "trace"));
    if (valid.length < 10) return null;
    const mx = mean(valid.map(p => p.x)), my = mean(valid.map(p => p.v));
    let num = 0, den = 0;
    valid.forEach(p => { num += (p.x - mx) * (p.v - my); den += (p.x - mx) * (p.x - mx); });
    return den ? (num / den) * 10 : null;
  }

  function renderCmpControls() {
    // 5 visualization mode tabs
    const modesEl = $("#cmp-modes");
    if (modesEl) {
      modesEl.innerHTML = CMP_MODES.map(m =>
        `<button type="button" role="tab" class="cmp-mode-btn" data-cmode="${m}" aria-selected="${cmpMode === m}">${esc(tt("cmp_modes")[m])}</button>`
      ).join("");
      modesEl.querySelectorAll("button[data-cmode]").forEach(b => b.addEventListener("click", () => {
        cmpMode = b.dataset.cmode;
        renderCompare();
        writeCmpHash();
      }));
    }

    // Presets
    const prEl = $("#cmp-presets");
    if (prEl) {
      prEl.innerHTML = `<span class="cmp-preset-label">${esc(tt("preset_label"))}</span>` +
        `<button type="button" class="cmp-preset-btn" data-preset="classic">${esc(tt("preset_classic"))}</button>` +
        `<button type="button" class="cmp-preset-btn" data-preset="coast">${esc(tt("preset_coast"))}</button>` +
        `<button type="button" class="cmp-preset-btn" data-preset="clear">${esc(tt("preset_clear"))}</button>`;
      prEl.querySelectorAll("[data-preset]").forEach(b => b.addEventListener("click", () => {
        const p = b.dataset.preset;
        if (p === "classic") cmp = ["KP", "HKO", "SHA", "HKA"].filter(c => stn(c));
        else if (p === "coast") cmp = ["WGL", "PEN", "TKL", "WLP"].filter(c => stn(c));
        else if (p === "clear") cmp = [];
        renderCompare();
        renderPlace();
        writeCmpHash();
      }));
    }

    const rs = $("#cmp-region"), ss = $("#cmp-station");
    if (rs && ss) {
      const REG = window.HKMap.regions();
      const ids = ["all"].concat(REG ? REG.regions.map(r => r.id) : []);
      rs.innerHTML = ids.map(id => `<option value="${esc(id)}">${esc(id === "all" ? tt("cmp_all") : window.HKMap.regionName(id))}</option>`).join("");
      rs.value = cmpRegion;
      const list = stations().filter(s => cmpRegion === "all" || window.HKMap.regionOf(s.code) === cmpRegion);
      ss.innerHTML = `<option value="">${esc(tt("cmp_pick_ph"))}</option>` + list.map(s => `<option value="${esc(s.code)}">${esc(s.code)} · ${esc(name(s))}</option>`).join("");
    }

    // Toggle control rows by mode
    const histCtl = $("#cmp-hist-ctl");
    const scaleWrap = $("#cmp-scale-wrap");
    const baseWrap = $("#cmp-base-wrap");
    const rankCtl = $("#cmp-rank-ctl");
    const addRow = $("#cmp-add-row");

    if (addRow) addRow.hidden = (cmpMode === "rank");
    if (histCtl) histCtl.hidden = !(cmpMode === "trend" || cmpMode === "diff" || cmpMode === "season");
    if (scaleWrap) scaleWrap.hidden = (cmpMode === "season");
    if (baseWrap) baseWrap.hidden = (cmpMode !== "diff");
    if (rankCtl) rankCtl.hidden = (cmpMode !== "rank");

    const es = $("#cmp-el");
    if (es) {
      const lblScale = cmpMode === "season" ? "monthly" : cmpScale;
      es.innerHTML = CMP_ELS.map(e => `<option value="${e}">${esc(cmpElLabel(e, lblScale))}</option>`).join("");
      es.value = cmpEl;
    }

    const sc = $("#cmp-scale");
    if (sc) {
      sc.innerHTML = ["yearly", "monthly", "daily"].map(k => `<button type="button" data-cscale="${k}" aria-pressed="${cmpScale === k}">${esc(tt("scale_" + k))}</button>`).join("");
      sc.querySelectorAll("button").forEach(b => b.addEventListener("click", () => { cmpScale = b.dataset.cscale; renderCompare(); writeCmpHash(); }));
    }

    // Baseline selector for diff mode
    const bs = $("#cmp-base");
    if (bs) {
      if (!cmpBase || !cmp.includes(cmpBase)) cmpBase = cmp[0] || "";
      bs.innerHTML = cmp.map(c => {
        const s = stn(c);
        return s ? `<option value="${esc(c)}">${esc(s.code)} · ${esc(name(s))}</option>` : "";
      }).join("");
      bs.value = cmpBase;
    }

    // Ranking controls
    const rm = $("#rank-metric"), rr = $("#rank-region"), ro = $("#rank-order");
    if (rm) {
      rm.innerHTML = RANK_METRICS.map(m => `<option value="${m.key}">${esc(tc() ? m.tc : m.en)} (${esc(tc() ? m.unitTc : m.unitEn)})</option>`).join("");
      rm.value = rankMetric;
    }
    if (rr) {
      const REG = window.HKMap.regions();
      const ids = ["all"].concat(REG ? REG.regions.map(r => r.id) : []);
      rr.innerHTML = ids.map(id => `<option value="${esc(id)}">${esc(id === "all" ? tt("cmp_all") : window.HKMap.regionName(id))}</option>`).join("");
      rr.value = rankRegion;
    }
    if (ro) {
      ro.querySelectorAll("button[data-order]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.order === rankOrder)));
    }
  }

  function renderChips(missingSet) {
    const box = $("#cmp-series");
    if (!box) return;
    const colors = getCmpColors();
    const chips = cmp.map((code, i) => {
      const s = stn(code);
      if (!s) return "";
      const color = colors[i % colors.length];
      const isMissing = missingSet && missingSet.has(code);
      return `<span class="cmp-chip ${isMissing ? "missing" : ""}"><i style="background:${color}"></i><span class="code">${esc(s.code)}</span><span>${esc(name(s))}</span>${isMissing ? `<span class="note">· ${esc(tt("cmp_missing"))}</span>` : ""}<button type="button" data-rm="${esc(s.code)}" aria-label="${esc(tt("cmp_remove"))}" title="${esc(tt("cmp_remove"))}">✕</button></span>`;
    }).filter(Boolean);
    box.innerHTML = chips.length ? chips.join("") : `<span class="cmp-empty">${esc(tt("cmp_none"))}</span>`;
    box.querySelectorAll("button[data-rm]").forEach(b => b.addEventListener("click", () => removeCmp(b.dataset.rm)));
  }

  function addCmp(code) {
    if (!stn(code)) return false;
    if (cmp.includes(code)) return true;
    if (cmp.length >= MAX_CMP) { renderCompare(); return false; }
    cmp.push(code);
    renderCompare();
    renderPlace();
    writeCmpHash();
    return true;
  }
  function removeCmp(code) {
    cmp = cmp.filter(c => c !== code);
    if (cmpBase === code) cmpBase = cmp[0] || "";
    renderCompare();
    renderPlace();
    writeCmpHash();
  }

  function seriesFor(parts, el, scale) {
    if (!parts || !parts[scale]) return null;
    const rows = partToRows(parts[scale]);
    if (el === "trange") {
      const kMax = varKey(rows, "tmax", scale);
      const kMin = varKey(rows, "tmin", scale);
      if (!kMax || !kMin) return null;
      const pts = [];
      rows.forEach(r => {
        const x = periodOf(r, scale);
        if (x == null) return;
        const hi = typeof r[kMax] === "number" ? r[kMax] : null;
        const lo = typeof r[kMin] === "number" ? r[kMin] : null;
        const fMax = flagOf(r, kMax), fMin = flagOf(r, kMin);
        const bad = (hi != null && implausibleVal(kMax, hi)) || (lo != null && implausibleVal(kMin, lo));
        const v = (hi != null && lo != null && !bad) ? Math.round((hi - lo) * 100) / 100 : null;
        pts.push({ x, v, f: fMax || fMin, bad });
      });
      if (!pts.some(p => p.v != null)) return null;
      return { key: "trange", pts, kind: parts[scale].kind, derived: true };
    }
    const k = varKey(rows, el, scale);
    if (!k) return null;
    const pts = [];
    rows.forEach(r => {
      const x = periodOf(r, scale);
      if (x == null) return;
      const v = typeof r[k] === "number" ? r[k] : null;
      pts.push({ x, v, f: flagOf(r, k), bad: v != null && implausibleVal(k, v) });
    });
    if (!pts.some(p => p.v != null && !p.bad)) return null;
    return { key: k, pts, kind: parts[scale].kind };
  }

  function renderCompare() {
    const box = $("#cmp-series");
    if (!box) return;
    renderCmpControls();
    const kpis = $("#cmp-kpis");
    if (kpis) { kpis.innerHTML = ""; kpis.hidden = true; }

    if (cmpMode === "live") {
      renderChips(null);
      renderLiveMode();
      return;
    }
    if (cmpMode === "rank") {
      renderChips(null);
      renderRankMode();
      return;
    }
    Promise.all(cmp.map(c => loadParts(c).then(p => ({ code: c, parts: p })).catch(() => ({ code: c, parts: null })))).then(loaded => {
      if (cmpMode === "trend") drawTrendMode(loaded);
      else if (cmpMode === "diff") drawDiffMode(loaded);
      else if (cmpMode === "season") drawSeasonMode(loaded);
    });
  }

  // ---------- MODE 1: Live Multi-Axis (6-Axis SVG Radar + Horizontal Bars) ----------
  function renderLiveMode() {
    const stage = $("#cmp-stage"), legend = $("#cmp-legend"), notes = $("#cmp-notes");
    const colors = getCmpColors();
    if (!cmp.length) {
      stage.innerHTML = `<p class="note" style="padding:18px 8px">${esc(tt("cmp_note_empty"))}</p>`;
      legend.innerHTML = "";
      notes.innerHTML = "";
      return;
    }
    const selStns = cmp.map((c, i) => ({ s: stn(c), color: colors[i % colors.length] })).filter(x => x.s);
    // Compute territory-wide min/max per axis for meaningful normalization
    const bounds = LIVE_AXES.map(ax => {
      const vals = stations().map(s => liveNum(s, ax.key)).filter(v => v != null);
      let lo = vals.length ? Math.min(...vals) : ax.minFloor;
      let hi = vals.length ? Math.max(...vals) : ax.maxCeil;
      if (ax.key === "rainfall_past_hour_mm" || ax.key === "wind_speed_kmh" || ax.key === "wind_gust_kmh") lo = 0;
      if (hi - lo < 1) { lo = Math.min(lo, ax.minFloor); hi = Math.max(hi, ax.maxCeil); }
      return { lo, hi };
    });

    stage.innerHTML = `<div class="cmp-live-grid">
      <div class="cmp-radar-box">
        <div class="cmp-box-title">${esc(tt("cmp_radar_title"))}</div>
        <div id="cmp-radar-svg"></div>
      </div>
      <div class="cmp-bars-box">
        <div class="cmp-box-title">${esc(tt("cmp_bars_title"))}</div>
        <div id="cmp-bars-body"></div>
      </div>
    </div>`;

    drawRadarSVG($("#cmp-radar-svg"), selStns, bounds);
    renderLiveBars($("#cmp-bars-body"), selStns, bounds);
    Charts.legend(legend, selStns.map(x => ({ label: `${name(x.s)} (${x.s.code})`, color: x.color })));
    notes.innerHTML = `<p class="note">${esc(tt("cmp_live_note"))}</p>`;
  }

  function drawRadarSVG(container, selStns, bounds) {
    const NS = "http://www.w3.org/2000/svg";
    const el = (n, a, p) => { const e = document.createElementNS(NS, n); for (const k in a || {}) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };
    const W = 420, H = 370, cx = W / 2, cy = H / 2 + 4, R = 122;
    const gridCol = cssVar("--chart-grid", "#d8e2ee");
    const axisCol = cssVar("--chart-axis", "#8da0b8");
    const textCol = cssVar("--chart-text", "#475d75");
    const surfCol = cssVar("--surface", "#ffffff");
    const N = LIVE_AXES.length;
    const angle = i => -Math.PI / 2 + (i * 2 * Math.PI) / N;
    const hiddenColors = new Set();
    let activeColor = null;
    let lockedColor = null;

    container.classList.add("chart-host");

    function renderRadar() {
      const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": tt("cmp_radar_title") });
      const focusCol = lockedColor || activeColor;

      // Concentric rings
      [0.25, 0.5, 0.75, 1].forEach(f => {
        const pts = [];
        for (let i = 0; i < N; i++) pts.push(`${(cx + Math.cos(angle(i)) * R * f).toFixed(1)},${(cy + Math.sin(angle(i)) * R * f).toFixed(1)}`);
        el("polygon", { points: pts.join(" "), fill: "none", stroke: f === 1 ? axisCol : gridCol, "stroke-width": f === 1 ? 1.2 : 1 }, svg);
      });

      // Spokes & labels
      LIVE_AXES.forEach((ax, i) => {
        const a = angle(i);
        const x2 = cx + Math.cos(a) * R, y2 = cy + Math.sin(a) * R;
        el("line", { x1: cx, y1: cy, x2: x2.toFixed(1), y2: y2.toFixed(1), stroke: gridCol, "stroke-width": 1 }, svg);
        const lx = cx + Math.cos(a) * (R + 22), ly = cy + Math.sin(a) * (R + 22);
        const anchor = Math.abs(Math.cos(a)) < 0.2 ? "middle" : (Math.cos(a) > 0 ? "start" : "end");
        const t1 = el("text", { x: lx.toFixed(1), y: (ly - 2).toFixed(1), "text-anchor": anchor, "font-size": 11.5, "font-weight": 650, fill: textCol }, svg);
        t1.textContent = tc() ? ax.tc : ax.en;
        const b = bounds[i];
        const t2 = el("text", { x: lx.toFixed(1), y: (ly + 11).toFixed(1), "text-anchor": anchor, "font-size": 9.5, fill: axisCol }, svg);
        t2.textContent = `${fmtVal(b.lo)}–${fmtVal(b.hi)} ${tc() ? ax.unitTc : ax.unitEn}`;
      });

      const tip = document.querySelector(".tip");
      const showRadarTip = (e, html) => {
        if (!tip) return;
        tip.innerHTML = html;
        tip.style.display = "block";
        const vw = window.scrollX + document.documentElement.clientWidth;
        let left = e.pageX + 14;
        if (left + tip.offsetWidth > vw - 10) left = Math.max(window.scrollX + 8, e.pageX - tip.offsetWidth - 14);
        tip.style.left = left + "px";
        tip.style.top = (e.pageY + 14) + "px";
      };
      const hideRadarTip = () => { if (tip) tip.style.display = "none"; };

      // Station polygons (draw focused station last so it sits on top)
      const ordered = selStns.slice().sort((a, b) => (a.color === focusCol ? 1 : b.color === focusCol ? -1 : 0));
      ordered.forEach(item => {
        if (hiddenColors.has(item.color)) return;
        const isFocus = focusCol && item.color === focusCol;
        const isDim = focusCol && item.color !== focusCol;
        const g = el("g", { style: "cursor:pointer", opacity: isDim ? 0.22 : 1 }, svg);
        const coords = [];
        const dots = [];
        LIVE_AXES.forEach((ax, i) => {
          const v = liveNum(item.s, ax.key);
          const b = bounds[i];
          const norm = v == null ? 0.08 : Math.max(0.08, Math.min(1, (v - b.lo) / (b.hi - b.lo || 1)));
          const a = angle(i);
          const px = cx + Math.cos(a) * R * norm, py = cy + Math.sin(a) * R * norm;
          coords.push(`${px.toFixed(1)},${py.toFixed(1)}`);
          dots.push({ px, py, ax, v });
        });

        const summaryHtml = `<div class="tip__pin" style="color:${esc(item.color)}">${esc(name(item.s))} (${esc(item.s.code)})</div>` +
          dots.map(d => {
            const u = tc() ? d.ax.unitTc : d.ax.unitEn;
            return `<div class="tip__row"><i style="background:${esc(item.color)}"></i><span>${esc(tc() ? d.ax.tc : d.ax.en)}: ${d.v == null ? "—" : esc(fmtVal(d.v) + " " + u)}</span></div>`;
          }).join("");

        const poly = el("polygon", {
          points: coords.join(" "),
          fill: item.color, "fill-opacity": isFocus ? 0.3 : 0.16,
          stroke: item.color, "stroke-width": isFocus ? 3 : 2.1, "stroke-linejoin": "round"
        }, g);

        poly.addEventListener("mouseenter", () => { if (activeColor !== item.color) { activeColor = item.color; renderRadar(); } });
        poly.addEventListener("mousemove", e => showRadarTip(e, summaryHtml));
        poly.addEventListener("mouseleave", () => { hideRadarTip(); if (activeColor === item.color) { activeColor = null; renderRadar(); } });
        poly.addEventListener("click", () => { lockedColor = lockedColor === item.color ? null : item.color; renderRadar(); });

        dots.forEach(d => {
          const c = el("circle", {
            cx: d.px.toFixed(1), cy: d.py.toFixed(1),
            r: d.v == null ? 2.6 : (isFocus ? 5.2 : 4.2),
            fill: d.v == null ? surfCol : item.color,
            stroke: d.v == null ? item.color : surfCol,
            "stroke-width": 1.7
          }, g);
          const unit = tc() ? d.ax.unitTc : d.ax.unitEn;
          const dotHtml = `<div class="tip__row"><i style="background:${esc(item.color)}"></i><span><b>${esc(name(item.s))}</b> · ${esc(tc() ? d.ax.tc : d.ax.en)}: ${d.v == null ? "—" : esc(fmtVal(d.v) + " " + unit)}</span></div>`;
          c.addEventListener("mousemove", e => { e.stopPropagation(); showRadarTip(e, dotHtml); });
          c.addEventListener("mouseleave", hideRadarTip);
        });
      });

      container.innerHTML = "";
      container.appendChild(svg);
    }

    container._chartApi = {
      toggleColor(col) {
        if (hiddenColors.has(col)) hiddenColors.delete(col);
        else hiddenColors.add(col);
        renderRadar();
        return hiddenColors.has(col);
      },
      highlightColor(col) {
        activeColor = col || null;
        renderRadar();
      },
      isHidden(col) {
        return hiddenColors.has(col);
      }
    };

    renderRadar();
  }

  function renderLiveBars(container, selStns, bounds) {
    let h = "";
    LIVE_AXES.forEach((ax, i) => {
      const b = bounds[i];
      const unit = tc() ? ax.unitTc : ax.unitEn;
      h += `<div class="cmp-bar-group"><div class="cmp-bar-group__h"><span>${esc(tc() ? ax.tc : ax.en)}</span><span class="cmp-bar-group__u">${esc(unit)}</span></div>`;
      selStns.forEach(item => {
        const v = liveNum(item.s, ax.key);
        const pct = v == null ? 0 : Math.max(4, Math.min(100, ((v - b.lo) / (b.hi - b.lo || 1)) * 100));
        h += `<div class="cmp-bar-row">
          <span class="cmp-bar-row__lbl" title="${esc(name(item.s))}">${esc(name(item.s))}</span>
          <div class="cmp-bar-track"><div class="cmp-bar-fill" style="width:${pct.toFixed(1)}%;background:${item.color}"></div></div>
          <span class="cmp-bar-val">${v == null ? "—" : esc(fmtVal(v))}</span>
        </div>`;
      });
      h += `</div>`;
    });
    container.innerHTML = h;
  }

  // ---------- MODE 2: Historical Trends (+ Summary KPI Cards) ----------
  function drawTrendMode(loaded) {
    const stage = $("#cmp-stage"), kpis = $("#cmp-kpis"), notes = $("#cmp-notes"), legend = $("#cmp-legend");
    const colors = getCmpColors();
    const drawn = [], noteList = [], missingSet = new Set();

    loaded.forEach((L, i) => {
      const s = stn(L.code);
      if (!s) return;
      const color = colors[i % colors.length];
      const ser = seriesFor(L.parts, cmpEl, cmpScale);
      if (ser) drawn.push({ s, color, ser });
      else {
        missingSet.add(s.code);
        noteList.push(fill(tt("cmp_note_missing"), { name: `${name(s)} (${s.code})`, scale: tt("scale_" + cmpScale), el: cmpElLabel(cmpEl, cmpScale) }));
      }
      if (ser && ser.kind === "computed_from_daily") noteList.push(fill(tt("cmp_note_computed"), { name: `${name(s)} (${s.code})`, scale: tt("scale_" + cmpScale) }));
      if (s.is_hq && cmpScale === "daily") noteList.push(tt("cmp_note_hq"));
    });
    renderChips(missingSet);

    if (!drawn.length) {
      stage.innerHTML = `<p class="note" style="padding:18px 8px">${esc(cmp.length ? tt("cmp_note_none") : tt("cmp_note_empty"))}</p>`;
      legend.innerHTML = "";
      notes.innerHTML = noteList.map(n => `<p class="note">${esc(n)}</p>`).join("");
      return;
    }

    // Render KPI summary cards
    const unit = tt("units")[cmpEl];
    const uSp = (unit === "°C" || unit === "%") ? unit : " " + unit;
    if (kpis) {
      kpis.innerHTML = drawn.map(d => {
        const valid = d.ser.pts.filter(p => p.v != null && !p.bad && (!p.f || p.f === "trace"));
        if (!valid.length) return "";
        const avg = mean(valid.map(p => p.v));
        const latest = valid[valid.length - 1];
        const hi = valid.reduce((a, b) => b.v > a.v ? b : a);
        const lo = valid.reduce((a, b) => b.v < a.v ? b : a);
        const slope = cmpScale === "yearly" ? linearSlopePerDecade(valid) : null;
        return `<div class="kpi-card" style="border-top-color:${d.color}">
          <div class="kpi-card__head"><span class="kpi-card__name">${esc(name(d.s))}</span><span class="kpi-card__code">${esc(d.s.code)}</span></div>
          <div class="kpi-card__main">${r1(avg)}<small style="font-size:0.78rem;font-weight:500;color:var(--muted)">${esc(uSp)}</small></div>
          <div class="kpi-card__sub">
            <span>${esc(tt("kpi_latest"))} (${esc(latest.x)}): <b>${r1(latest.v)}${esc(uSp)}</b></span>
            <span>${esc(tt("kpi_range"))}: <b>${r1(hi.v)}</b> / <b>${r1(lo.v)}</b></span>
            ${slope != null ? `<span>${esc(tt("kpi_trend"))}: <b>${signed(slope, uSp)}</b></span>` : ""}
          </div>
        </div>`;
      }).join("");
      kpis.hidden = !kpis.innerHTML;
    }

    stage.innerHTML = `<div id="chart-compare" class="chart__plot"></div>`;
    const plot = $("#chart-compare");

    const allX = new Set();
    drawn.forEach(d => d.ser.pts.forEach(p => { if (p.v != null) allX.add(p.x); }));
    const present = [...allX].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const xs = continuousPeriods(cmpScale, present[0], present[present.length - 1]);
    const badList = [];
    let anyInc = false;
    const vals = [];
    drawn.forEach(d => d.ser.pts.forEach(p => {
      if (p.v == null) return;
      if (p.bad) badList.push(`${name(d.s)} ${p.x}: ${p.v} °C`);
      else vals.push(p.v);
    }));
    const isR = cmpEl === "rain";
    let ymin = Math.min(...vals), ymax = Math.max(...vals);
    if (isR) ymin = 0;
    else { const pad = Math.max(0.8, (ymax - ymin) * 0.1); ymin = Math.floor((ymin - pad) * 10) / 10; ymax = Math.ceil((ymax + pad) * 10) / 10; }
    if (!isR && ymax <= ymin) ymax = ymin + 2;

    const warnCol = cssVar("--warn", "#d97706"), surfCol = cssVar("--surface", "#ffffff");
    const series = [], legendItems = [], starts = [];
    drawn.forEach(d => {
      const m = {};
      d.ser.pts.forEach(p => { m[p.x] = p; });
      const data = [], tips = [];
      xs.forEach(x => {
        const p = m[x];
        const v = p && p.v != null && !p.bad ? p.v : null;
        data.push([xval(cmpScale, x), v]);
        const f = p && p.f ? ` (${flagText(p.f)})` : "";
        tips.push(`${name(d.s)} · ${x}: ${p && p.v != null ? p.v : "—"}${p && p.v != null ? " " + unit : ""}${f}`);
      });
      series.push({ type: "line", data, color: d.color, width: xs.length > 400 ? 1.1 : 1.9, tips });
      const inc = xs.filter(x => m[x] && m[x].v != null && !m[x].bad && m[x].f && m[x].f !== "trace").map(x => [xval(cmpScale, x), m[x].v]);
      if (inc.length) { series.push({ type: "points", data: inc, color: warnCol, r: 3, stroke: surfCol, opacity: 1 }); anyInc = true; }
      legendItems.push({ label: `${name(d.s)} (${d.s.code})`, color: d.color });
      const first = d.ser.pts.find(p => p.v != null && !p.bad);
      if (first) starts.push({ s: d.s, a: first.x });
    });

    const xspec = xSpec(cmpScale, xs, plot);
    Charts.draw(plot, {
      x: xspec, y: { min: ymin, max: ymax, label: `${cmpElLabel(cmpEl, cmpScale)} (${unit})` }, series,
      margin: { left: 58, right: 16, top: 12, bottom: 42 }, ariaLabel: cmpElLabel(cmpEl, cmpScale)
    });
    if (anyInc) legendItems.push({ label: tt("inc_legend"), color: warnCol, kind: "dot" });
    Charts.legend(legend, legendItems);

    const out = [tt("cmp_note_align")];
    if (cmpEl === "trange") out.push(tt("cmp_note_trange"));
    if (starts.length > 1) {
      const uniq = new Set(starts.map(x => String(x.a)));
      if (uniq.size > 1) starts.forEach(x => out.push(fill(tt("cmp_note_start"), { name: `${name(x.s)} (${x.s.code})`, scale: tt("scale_" + cmpScale), a: x.a })));
    }
    out.push(...noteList);
    if (badList.length) out.push(fill(tt("offscale"), { list: badList.join(tc() ? "；" : "; ") }));
    notes.innerHTML = out.map(n => `<p class="note">${esc(n)}</p>`).join("");
  }

  // ---------- MODE 3: Station Difference Analysis (Station X - Baseline) ----------
  function drawDiffMode(loaded) {
    const stage = $("#cmp-stage"), kpis = $("#cmp-kpis"), notes = $("#cmp-notes"), legend = $("#cmp-legend");
    const colors = getCmpColors();
    const drawn = [], missingSet = new Set();
    loaded.forEach((L, i) => {
      const s = stn(L.code);
      if (!s) return;
      const ser = seriesFor(L.parts, cmpEl, cmpScale);
      if (ser) drawn.push({ s, color: colors[i % colors.length], ser });
      else missingSet.add(s.code);
    });
    renderChips(missingSet);

    if (drawn.length < 2) {
      stage.innerHTML = `<p class="note" style="padding:18px 8px">${esc(tt("cmp_diff_need2"))}</p>`;
      legend.innerHTML = "";
      notes.innerHTML = "";
      return;
    }

    const baseObj = drawn.find(d => d.s.code === cmpBase) || drawn[0];
    const others = drawn.filter(d => d.s.code !== baseObj.s.code);
    const baseMap = {};
    baseObj.ser.pts.forEach(p => { if (p.v != null && !p.bad) baseMap[p.x] = p.v; });

    const diffSeries = [];
    const allX = new Set();
    others.forEach(o => {
      const pts = [];
      o.ser.pts.forEach(p => {
        if (p.v == null || p.bad || baseMap[p.x] == null) return;
        const dv = Math.round((p.v - baseMap[p.x]) * 100) / 100;
        pts.push({ x: p.x, v: dv });
        allX.add(p.x);
      });
      if (pts.length) diffSeries.push({ s: o.s, color: o.color, pts });
    });

    if (!diffSeries.length) {
      stage.innerHTML = `<p class="note" style="padding:18px 8px">${esc(tt("cmp_diff_no_overlap"))}</p>`;
      legend.innerHTML = "";
      notes.innerHTML = "";
      return;
    }

    const unit = tt("units")[cmpEl];
    const uSp = (unit === "°C" || unit === "%") ? unit : " " + unit;
    if (kpis) {
      kpis.innerHTML = diffSeries.map(ds => {
        const vals = ds.pts.map(p => p.v);
        const avg = mean(vals);
        const hi = Math.max(...vals), lo = Math.min(...vals);
        return `<div class="kpi-card" style="border-top-color:${ds.color}">
          <div class="kpi-card__head"><span class="kpi-card__name">${esc(name(ds.s))} − ${esc(name(baseObj.s))}</span><span class="kpi-card__code">${esc(ds.s.code)}</span></div>
          <div class="kpi-card__main">${esc(signed(avg, uSp))}</div>
          <div class="kpi-card__sub">
            <span>${esc(tt("kpi_diff_overlap"))}: <b>${ds.pts.length}</b></span>
            <span>${esc(tt("kpi_diff_ext"))}: <b>${esc(signed(hi, ""))}</b> / <b>${esc(signed(lo, ""))}</b></span>
          </div>
        </div>`;
      }).join("");
      kpis.hidden = false;
    }

    stage.innerHTML = `<div id="chart-compare" class="chart__plot"></div>`;
    const plot = $("#chart-compare");
    const present = [...allX].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const xs = continuousPeriods(cmpScale, present[0], present[present.length - 1]);
    const allVals = diffSeries.flatMap(d => d.pts.map(p => p.v));
    const maxAbs = Math.max(0.5, ...allVals.map(v => Math.abs(v)));
    const pad = Math.max(0.4, maxAbs * 0.15);
    const ymin = Math.floor((-maxAbs - pad) * 10) / 10;
    const ymax = Math.ceil((maxAbs + pad) * 10) / 10;

    const series = [{ type: "hline", y: 0, color: cssVar("--chart-axis", "#8da0b8"), dash: "dashed", label: `0 (${baseObj.s.code})` }];
    const legendItems = [];
    const useBars = diffSeries.length === 1 && xs.length <= 80;
    const hotCol = cssVar("--hot", "#e05336"), coldCol = cssVar("--cold", "#2563eb");

    diffSeries.forEach(ds => {
      const m = {};
      ds.pts.forEach(p => { m[p.x] = p.v; });
      const data = [], tips = [];
      xs.forEach(x => {
        const v = m[x] != null ? m[x] : null;
        data.push(useBars ? [xval(cmpScale, x), v, v == null ? null : (v >= 0 ? hotCol : coldCol)] : [xval(cmpScale, x), v]);
        tips.push(`${name(ds.s)} − ${name(baseObj.s)} · ${x}: ${v == null ? "—" : signed(v, uSp)}`);
      });
      if (useBars) {
        series.push({ type: "bars", data, base: 0, tips });
        legendItems.push({ label: `${name(ds.s)} > ${name(baseObj.s)}`, color: hotCol, kind: "box" });
        legendItems.push({ label: `${name(ds.s)} < ${name(baseObj.s)}`, color: coldCol, kind: "box" });
      } else {
        series.push({ type: "line", data, color: ds.color, width: xs.length > 400 ? 1.1 : 1.9, tips });
        legendItems.push({ label: `${name(ds.s)} − ${name(baseObj.s)}`, color: ds.color });
      }
    });

    Charts.draw(plot, {
      x: xSpec(cmpScale, xs, plot),
      y: { min: ymin, max: ymax, label: `Δ ${cmpElLabel(cmpEl, cmpScale)} (${unit})` },
      series,
      margin: { left: 58, right: 16, top: 12, bottom: 42 },
      ariaLabel: tt("cmp_modes").diff
    });
    Charts.legend(legend, legendItems);
    notes.innerHTML = `<p class="note">${esc(fill(tt("cmp_diff_note"), { base: `${name(baseObj.s)} (${baseObj.s.code})` }))}</p>`;
  }

  // ---------- MODE 4: 12-Month Climatological Seasonal Curve ----------
  function drawSeasonMode(loaded) {
    const stage = $("#cmp-stage"), notes = $("#cmp-notes"), legend = $("#cmp-legend");
    const colors = getCmpColors();
    const drawn = [], missingSet = new Set();

    loaded.forEach((L, i) => {
      const s = stn(L.code);
      if (!s) return;
      const ser = seriesFor(L.parts, cmpEl, "monthly");
      if (!ser) { missingSet.add(s.code); return; }
      const buckets = Array.from({ length: 12 }, () => []);
      ser.pts.forEach(p => {
        if (p.v == null || p.bad || (p.f && p.f !== "trace")) return;
        const m = parseInt(String(p.x).slice(5, 7), 10);
        if (m >= 1 && m <= 12) buckets[m - 1].push(p.v);
      });
      const monthlyMeans = buckets.map(b => b.length ? Math.round(mean(b) * 100) / 100 : null);
      const counts = buckets.map(b => b.length);
      if (monthlyMeans.some(v => v != null)) {
        drawn.push({ s, color: colors[i % colors.length], monthlyMeans, counts });
      } else {
        missingSet.add(s.code);
      }
    });
    renderChips(missingSet);

    if (!drawn.length) {
      stage.innerHTML = `<p class="note" style="padding:18px 8px">${esc(cmp.length ? tt("cmp_note_none") : tt("cmp_note_empty"))}</p>`;
      legend.innerHTML = "";
      notes.innerHTML = "";
      return;
    }

    stage.innerHTML = `<div id="chart-compare" class="chart__plot"></div><div class="table-wrap cmp-season-wrap" id="cmp-season-table"></div>`;
    const plot = $("#chart-compare");
    const unit = tt("units")[cmpEl];
    const uSp = (unit === "°C" || unit === "%") ? unit : " " + unit;
    const allVals = drawn.flatMap(d => d.monthlyMeans).filter(v => v != null);
    const isR = cmpEl === "rain";
    let ymin = isR ? 0 : Math.floor((Math.min(...allVals) - Math.max(0.8, (Math.max(...allVals) - Math.min(...allVals)) * 0.12)) * 10) / 10;
    let ymax = Math.ceil((Math.max(...allVals) + Math.max(0.8, (Math.max(...allVals) - Math.min(...allVals)) * 0.12)) * 10) / 10;
    if (ymax <= ymin) ymax = ymin + 2;

    const monLbl = m => tc() ? `${m}月` : ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][m - 1];
    const series = [];
    const legendItems = [];
    const surfCol = cssVar("--surface", "#ffffff");
    drawn.forEach(d => {
      const data = [], tips = [];
      for (let m = 1; m <= 12; m++) {
        const v = d.monthlyMeans[m - 1];
        data.push([m, v]);
        tips.push(`${name(d.s)} · ${monLbl(m)}: ${v == null ? "—" : r1(v) + uSp} (n=${d.counts[m - 1]})`);
      }
      series.push({ type: "line", data, color: d.color, width: 2.3, tips });
      series.push({ type: "points", data: data.filter(p => p[1] != null), color: d.color, r: 3.8, stroke: surfCol, opacity: 1 });
      legendItems.push({ label: `${name(d.s)} (${d.s.code})`, color: d.color });
    });

    Charts.draw(plot, {
      x: { type: "linear", min: 0.6, max: 12.4, ticks: [1,2,3,4,5,6,7,8,9,10,11,12], format: monLbl, label: tt("month_axis") },
      y: { min: ymin, max: ymax, label: `${cmpElLabel(cmpEl, "monthly")} (${unit})` },
      series,
      margin: { left: 58, right: 16, top: 14, bottom: 42 },
      ariaLabel: tt("cmp_modes").season
    });
    Charts.legend(legend, legendItems);

    // 12-month summary table
    let tbl = `<table class="data cmp-season-table"><thead><tr><th>${esc(tc() ? "地方" : "Place")}</th>`;
    for (let m = 1; m <= 12; m++) tbl += `<th>${esc(monLbl(m))}</th>`;
    tbl += `<th>${esc(tt("amp"))}</th></tr></thead><tbody>`;
    drawn.forEach(d => {
      const valid = d.monthlyMeans.filter(v => v != null);
      const amp = valid.length >= 2 ? (Math.max(...valid) - Math.min(...valid)) : null;
      tbl += `<tr><td><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${d.color};margin-right:6px"></span>${esc(name(d.s))}</td>`;
      d.monthlyMeans.forEach(v => { tbl += `<td>${v == null ? "—" : r1(v)}</td>`; });
      tbl += `<td><b>${amp == null ? "—" : r1(amp)}</b></td></tr>`;
    });
    tbl += `</tbody></table>`;
    $("#cmp-season-table").innerHTML = tbl;
    notes.innerHTML = `<p class="note">${esc(tt("cmp_season_note"))}${cmpEl === "trange" ? " " + esc(tt("cmp_note_trange")) : ""}</p>`;
  }

  // ---------- MODE 5: Territory-Wide Live Ranking (with 1-click Add to Compare) ----------
  function renderRankMode() {
    const stage = $("#cmp-stage"), legend = $("#cmp-legend"), notes = $("#cmp-notes");
    const mObj = RANK_METRICS.find(m => m.key === rankMetric) || RANK_METRICS[0];
    const unit = tc() ? mObj.unitTc : mObj.unitEn;
    const rows = stations()
      .filter(s => rankRegion === "all" || window.HKMap.regionOf(s.code) === rankRegion)
      .map(s => ({ s, v: liveNum(s, rankMetric) }))
      .filter(x => x.v != null);

    rows.sort((a, b) => rankOrder === "desc" ? (b.v - a.v) : (a.v - b.v));

    if (!rows.length) {
      stage.innerHTML = `<p class="note" style="padding:18px 8px">${esc(tt("cmp_note_none"))}</p>`;
      legend.innerHTML = "";
      notes.innerHTML = "";
      return;
    }

    const vals = rows.map(r => r.v);
    const minV = Math.min(...vals), maxV = Math.max(...vals);
    const span = maxV - minV || 1;

    let h = `<div class="rank-list">`;
    rows.forEach((r, idx) => {
      const inC = cmp.includes(r.s.code);
      const full = !inC && cmp.length >= MAX_CMP;
      const pct = Math.max(6, ((r.v - minV) / span) * 100);
      const rg = regionName(r.s.code);
      h += `<div class="rank-row${inC ? " is-in-cmp" : ""}">
        <span class="rank-pos">${idx + 1}</span>
        <div class="rank-stn">
          <div class="rank-stn__name">${esc(name(r.s))}</div>
          <div class="rank-stn__meta">${esc(r.s.code)}${rg ? " · " + esc(rg) : ""}</div>
        </div>
        <div class="rank-bar-wrap"><div class="rank-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
        <div class="rank-val">${esc(fmtVal(r.v))} <small style="color:var(--muted);font-weight:500">${esc(unit)}</small></div>
        <button type="button" class="btn-rank-cmp${inC ? " is-added" : ""}" data-rank-code="${esc(r.s.code)}" ${full ? "disabled" : ""}>${esc(inC ? tt("rank_added") : tt("rank_add"))}</button>
      </div>`;
    });
    h += `</div>`;
    stage.innerHTML = h;
    stage.querySelectorAll("button[data-rank-code]").forEach(b => b.addEventListener("click", () => {
      const c = b.dataset.rankCode;
      if (cmp.includes(c)) removeCmp(c);
      else addCmp(c);
    }));
    legend.innerHTML = "";
    notes.innerHTML = `<p class="note">${esc(fill(tt("rank_count"), { n: rows.length }))}</p>`;
  }

  // ---------- hash ----------
  function writeCmpHash() {
    if (!window.HKMap) return;
    window.HKMap.writeHash({
      cmp: cmp.length ? cmp.join(",") : null,
      cel: cmp.length ? cmpEl : null,
      csc: cmp.length ? cmpScale : null,
      cmode: cmpMode !== "live" ? cmpMode : null
    });
  }
  function readCmpHash() {
    const h = window.HKMap.readHash();
    if (h.cmp) {
      cmp = h.cmp.split(",").map(x => x.trim()).filter(c => stn(c)).filter((c, i, a) => a.indexOf(c) === i).slice(0, MAX_CMP);
    } else {
      // Pre-populate a helpful 4-station comparison so the studio is immediately interactive
      cmp = ["KP", "HKO", "SHA", "HKA"].filter(c => stn(c));
    }
    if (h.cel && CMP_ELS.includes(h.cel)) cmpEl = h.cel;
    if (h.csc && SCALES.includes(h.csc)) cmpScale = h.csc;
    if (h.cmode && CMP_MODES.includes(h.cmode)) cmpMode = h.cmode;
  }

  // ---------- init ----------
  function syncSelection() {
    const code = window.HKMap.selected();
    if (code !== currentCode) { currentCode = code; pScale = null; }
    renderPlace();
  }

  function init() {
    LANG = document.documentElement.lang === "en" ? "en" : "tc";
    readCmpHash();
    currentCode = window.HKMap.selected();
    window.HKMap.onSelect(() => syncSelection());
    renderPlace();
    renderCompare();
    // Top-nav links point at section ids; keep station/comparison state in the hash and scroll instead.
    document.querySelectorAll('.topnav a[href^="#"]').forEach(a => a.addEventListener("click", e => {
      const h = window.HKMap.readHash();
      if (!h.station && !h.cmp) return;
      const target = document.getElementById(a.getAttribute("href").slice(1));
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView();
    }));
    $("#cmp-region").addEventListener("change", e => { cmpRegion = e.target.value; renderCmpControls(); });
    $("#cmp-add").addEventListener("click", () => {
      const v = $("#cmp-station").value;
      const msg = $("#cmp-msg");
      if (!v) return;
      if (!cmp.includes(v) && cmp.length >= MAX_CMP) { if (msg) { msg.textContent = tt("cmp_full_msg"); msg.hidden = false; } return; }
      if (msg) msg.hidden = true;
      addCmp(v);
    });
    $("#cmp-el").addEventListener("change", e => { cmpEl = e.target.value; renderCompare(); writeCmpHash(); });
    const bs = $("#cmp-base");
    if (bs) bs.addEventListener("change", e => { cmpBase = e.target.value; renderCompare(); });
    const rm = $("#rank-metric");
    if (rm) rm.addEventListener("change", e => { rankMetric = e.target.value; renderCompare(); });
    const rr = $("#rank-region");
    if (rr) rr.addEventListener("change", e => { rankRegion = e.target.value; renderCompare(); });
    const ro = $("#rank-order");
    if (ro) ro.querySelectorAll("button[data-order]").forEach(b => b.addEventListener("click", () => { rankOrder = b.dataset.order; renderCompare(); }));

    const syncLang = () => {
      const l = document.documentElement.lang === "en" ? "en" : "tc";
      if (l === LANG) return;
      LANG = l;
      renderPlace();
      renderCompare();
    };
    new MutationObserver(syncLang).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { renderPlace(); renderCompare(); }, 200); });
    window.addEventListener("hk-theme-change", () => { renderPlace(); renderCompare(); });
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (window.HKMap && window.HKMap.ready()) init();
    else document.addEventListener("hk-map-ready", init, { once: true });
  });

  window.HKPlaces = {
    addToComparison: c => addCmp(c),
    comparison: () => cmp.slice()
  };
})();
