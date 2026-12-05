/* Interactive Hong Kong weather-station map and station analysis panel.
   Data: data/stations.json (catalogue + latest readings) and data/stations/climate/<CODE>.json
   (official HKO station climate series). Headquarters long-term series: data/history_forecast.json. */
(function () {
  const $ = s => document.querySelector(s);
  let LANG = document.documentElement.lang === "en" ? "en" : "tc";
  let ST = null;            // stations.json
  let HQ = null;            // history_forecast.json
  let map = null;
  const markers = {};
  const climateCache = {};
  let selected = null;
  let metric = "temperature";
  let tab = null;           // daily | monthly | yearly
  let varChoice = {};       // per tab selected variable
  let searchText = "";
  let REG = null;           // data/regions.json (navigation aid only)
  let region = "all";       // selected region id or "all"
  const selectListeners = [];
  const regionListeners = [];

  // highlight the nav link of the section in view
  function setupNavSpy() {
    const links = [...document.querySelectorAll(".topnav__links a")];
    const secs = links.map(a => document.querySelector(a.getAttribute("href"))).filter(Boolean);
    if (!("IntersectionObserver" in window) || !secs.length) return;
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (!e.isIntersecting) return;
        links.forEach(a => a.classList.toggle("active", a.getAttribute("href") === "#" + e.target.id));
      });
    }, { rootMargin: "-20% 0px -70% 0px" });
    secs.forEach(s => io.observe(s));
  }

  const T = {
    tc: {
      kind: { manned: "有人氣象站", aws: "自動氣象站", buoy: "自動氣象浮標", wind: "自動測風站", rainfall: "自動雨量站", rainfall_hourly: "過去一小時雨量站", visibility: "能見度站" },
      metric: { temperature: "氣溫 (°C)", rain: "過去一小時雨量 (毫米)", wind: "10 分鐘平均風速 (公里/小時)",
        gust: "陣風 (公里/小時)", humidity: "相對濕度 (%)", pressure: "平均海平面氣壓 (百帕斯卡)", visibility: "10 分鐘平均能見度 (公里)",
        solar: "太陽總輻射 (瓦/平方米)", heat: "酷熱指數" },
      cur: {
        temperature_c: ["氣溫", "°C"], rh_pct: ["相對濕度", "%"], mslp_hpa: ["平均海平面氣壓", "百帕斯卡"],
        max_temp_since_midnight_c: ["午夜至今最高氣溫", "°C"], min_temp_since_midnight_c: ["午夜至今最低氣溫", "°C"],
        wind_dir_compass: ["風向", ""], wind_dir_deg: ["風向（度）", "°"], wind_speed_kmh: ["風速", "公里/小時"], wind_gust_kmh: ["陣風", "公里/小時"],
        rainfall_past_hour_mm: ["過去一小時雨量", "毫米"], visibility: ["能見度", ""], solar_global_wm2: ["太陽總輻射", "瓦/平方米"],
        grass_temp_c: ["草地溫度", "°C"], grass_min_temp_c: ["草地最低溫度", "°C"], heat_index: ["酷熱指數", ""], temp_change_24h_c: ["24 小時氣溫變化", "°C"]
      },
      vars: {
        pressure_hpa: "平均氣壓 (百帕斯卡)", abs_daily_max_temp_c: "絕對每日最高氣溫 (°C)", mean_daily_max_temp_c: "平均每日最高氣溫 (°C)",
        mean_temp_c: "平均氣溫 (°C)", mean_daily_min_temp_c: "平均每日最低氣溫 (°C)", abs_daily_min_temp_c: "絕對每日最低氣溫 (°C)",
        dew_point_c: "平均露點溫度 (°C)", rh_pct: "平均相對濕度 (%)", cloud_pct: "平均雲量 (%)", rainfall_mm: "總雨量 (毫米)",
        sunshine_hours: "總日照時間 (小時)", wind_dir_deg: "盛行風向 (度)", wind_speed_kmh: "平均風速 (公里/小時)",
        daily_max_temp_c: "每日最高氣溫 (°C)", daily_mean_temp_c: "每日平均氣溫 (°C)", daily_min_temp_c: "每日最低氣溫 (°C)",
        annual_mean_temp_c: "每年平均氣溫 (°C)", mean_daily_max_c: "平均每日最高氣溫 (°C)", mean_daily_min_c: "平均每日最低氣溫 (°C)",
        annual_rainfall_mm: "每年總雨量 (毫米)", abs_daily_max_c: "絕對每日最高氣溫 (°C)", abs_daily_min_c: "絕對每日最低氣溫 (°C)",
        monthly_mean_temp_c: "每月平均氣溫 (°C)", monthly_rainfall_mm: "每月總雨量 (毫米)", daily_max_c: "每日最高氣溫 (°C)",
        daily_mean_c: "每日平均氣溫 (°C)", daily_min_c: "每日最低氣溫 (°C)"
      },
      compass: { North: "北", Northeast: "東北", East: "東", Southeast: "東南", South: "南", Southwest: "西南", West: "西", Northwest: "西北", Calm: "無風", Variable: "風向不定" },
      list_h: "氣象站清單", list_hint: "點選地圖上的標記，或從清單選擇氣象站。",
      pick_ph: "選擇氣象站…",
      no_match: "沒有符合的氣象站。",
      latest_h: "最新讀數", no_current: "天文台目前沒有在最新讀數產品中提供此站的讀數。",
      kept_prev: "（上次更新擷取失敗，顯示先前讀數）",
      history_h: "歷年數據及圖表",
      tab_daily: "每日", tab_monthly: "每月", tab_yearly: "每年",
      variable: "變量",
      coverage_h: "數據涵蓋範圍",
      cov_daily: "每日", cov_monthly: "每月", cov_yearly: "每年",
      official: "天文台官方數據", computed: "本研究以天文台每日數據計算",
      no_climate: "天文台氣候資訊服務沒有為此站提供歷年氣候數據。此站只顯示最新讀數。",
      hq_note: "天文台總部的長期氣候紀錄（1884 年起）載於下方「歷年圖表」、「預測」及「十二月紀錄」部分。",
      hq_link: "前往全港（總部）歷年圖表",
      fc_note: "天文台九日天氣預報是全港預測，並非各氣象站的預測；預報及其官方上下限見下方「預測」部分。",
      fc_link: "前往九日預報",
      meta_code: "站號", meta_type: "站類", meta_op: "開始運作", meta_elev: "海拔（米）", meta_coord: "座標", meta_elements: "量度元素",
      remark: "天文台備註",
      legend_nodata: "此項沒有最新讀數", legend_shapes: "形狀：", shape_manned: "有人氣象站", shape_aws: "自動氣象站", shape_other: "測風／雨量／浮標／其他",
      type_legend: "站類",
      incomplete: "不完整", trace: "微量", not_computed: "未計算（部分日子缺數據）",
      loading: "載入中…", load_err: "未能載入氣象站數據。",
      elements: { wind: "風", temp: "氣溫", wet_bulb: "濕球溫度", dew_point: "露點", rh: "相對濕度", pressure: "氣壓", rainfall: "雨量", cloud: "雲量", visibility: "能見度", sunshine: "日照", solar: "太陽輻射", heat_index: "酷熱指數" },
      rain_id: "雨量站編號",
      hq_name_suffix: "（總部）",
      region_all: "全部",
      region_aria: "區域（導覽輔助）",
      region_note: "區域分組只作導覽輔助，並非天文台官方分區；地圖不繪製區域界線。",
      region_note_sel: "已選區域：{r}（{n} 個氣象站）。區域分組只作導覽輔助，並非天文台官方分區。",
      search_all_note: "搜尋範圍為全部區域的氣象站。",
      list_region_h: "{r}的氣象站",
      open_analysis: "查看地方分析 ↓",
      add_cmp: "加入比較",
      in_cmp: "已在比較中",
      meta_region: "區域（導覽）"
    },
    en: {
      kind: { manned: "Manned weather station", aws: "Automatic weather station", buoy: "Automatic weather buoy", wind: "Automatic wind station", rainfall: "Automatic rainfall station", rainfall_hourly: "Past-hour rainfall station", visibility: "Visibility station" },
      metric: { temperature: "Temperature (°C)", rain: "Rainfall in the past hour (mm)", wind: "10-minute mean wind speed (km/h)",
        gust: "Gust (km/h)", humidity: "Relative humidity (%)", pressure: "Mean sea-level pressure (hPa)", visibility: "10-minute mean visibility (km)",
        solar: "Global solar radiation (W/m²)", heat: "Heat index" },
      cur: {
        temperature_c: ["Air temperature", "°C"], rh_pct: ["Relative humidity", "%"], mslp_hpa: ["Mean sea-level pressure", "hPa"],
        max_temp_since_midnight_c: ["Max temperature since midnight", "°C"], min_temp_since_midnight_c: ["Min temperature since midnight", "°C"],
        wind_dir_compass: ["Wind direction", ""], wind_dir_deg: ["Wind direction (degrees)", "°"], wind_speed_kmh: ["Wind speed", "km/h"], wind_gust_kmh: ["Gust", "km/h"],
        rainfall_past_hour_mm: ["Rainfall in the past hour", "mm"], visibility: ["Visibility", ""], solar_global_wm2: ["Global solar radiation", "W/m²"],
        grass_temp_c: ["Grass temperature", "°C"], grass_min_temp_c: ["Grass minimum temperature", "°C"], heat_index: ["Heat index", ""], temp_change_24h_c: ["24-hour temperature change", "°C"]
      },
      vars: {
        pressure_hpa: "Mean pressure (hPa)", abs_daily_max_temp_c: "Absolute daily maximum temperature (°C)", mean_daily_max_temp_c: "Mean daily maximum temperature (°C)",
        mean_temp_c: "Mean temperature (°C)", mean_daily_min_temp_c: "Mean daily minimum temperature (°C)", abs_daily_min_temp_c: "Absolute daily minimum temperature (°C)",
        dew_point_c: "Mean dew point (°C)", rh_pct: "Mean relative humidity (%)", cloud_pct: "Mean cloud amount (%)", rainfall_mm: "Total rainfall (mm)",
        sunshine_hours: "Total bright sunshine (hours)", wind_dir_deg: "Prevailing wind direction (degrees)", wind_speed_kmh: "Mean wind speed (km/h)",
        daily_max_temp_c: "Daily maximum temperature (°C)", daily_mean_temp_c: "Daily mean temperature (°C)", daily_min_temp_c: "Daily minimum temperature (°C)",
        annual_mean_temp_c: "Annual mean temperature (°C)", mean_daily_max_c: "Mean daily maximum temperature (°C)", mean_daily_min_c: "Mean daily minimum temperature (°C)",
        annual_rainfall_mm: "Annual total rainfall (mm)", abs_daily_max_c: "Absolute daily maximum temperature (°C)", abs_daily_min_c: "Absolute daily minimum temperature (°C)",
        monthly_mean_temp_c: "Monthly mean temperature (°C)", monthly_rainfall_mm: "Monthly total rainfall (mm)", daily_max_c: "Daily maximum temperature (°C)",
        daily_mean_c: "Daily mean temperature (°C)", daily_min_c: "Daily minimum temperature (°C)"
      },
      compass: {},
      list_h: "Station list", list_hint: "Click a marker on the map, or choose a station from the list.",
      pick_ph: "Choose a station…",
      no_match: "No matching stations.",
      latest_h: "Latest readings", no_current: "HKO does not currently publish readings for this station in its latest-readings products.",
      kept_prev: " (latest update failed; previous readings shown)",
      history_h: "Historical data and charts",
      tab_daily: "Daily", tab_monthly: "Monthly", tab_yearly: "Yearly",
      variable: "Variable",
      coverage_h: "Data coverage",
      cov_daily: "Daily", cov_monthly: "Monthly", cov_yearly: "Yearly",
      official: "Official HKO data", computed: "Computed from HKO daily values",
      no_climate: "The HKO Climate Information Service does not provide historical climate data for this station. Only the latest readings are shown.",
      hq_note: "The long-term climate record of the Observatory headquarters (since 1884) is shown in the Historical charts, Forecast and December records sections below.",
      hq_link: "Go to territory-wide (headquarters) historical charts",
      fc_note: "The HKO 9-day weather forecast is a territory-wide forecast, not a station forecast; the forecast and its official upper and lower bounds are in the Forecast section below.",
      fc_link: "Go to the 9-day forecast",
      meta_code: "Code", meta_type: "Type", meta_op: "In operation since", meta_elev: "Elevation (m)", meta_coord: "Coordinates", meta_elements: "Elements measured",
      remark: "HKO remark",
      legend_nodata: "No latest reading for this item", legend_shapes: "Shape: ", shape_manned: "Manned", shape_aws: "Automatic weather station", shape_other: "Wind / rainfall / buoy / other",
      type_legend: "Station type",
      incomplete: "incomplete", trace: "trace", not_computed: "not computed (some days missing)",
      loading: "Loading…", load_err: "Could not load station data.",
      elements: { wind: "wind", temp: "temperature", wet_bulb: "wet bulb", dew_point: "dew point", rh: "relative humidity", pressure: "pressure", rainfall: "rainfall", cloud: "cloud", visibility: "visibility", sunshine: "sunshine", solar: "solar radiation", heat_index: "heat index" },
      rain_id: "Rainfall station ID",
      hq_name_suffix: " (headquarters)",
      region_all: "All",
      region_aria: "Region (navigation aid)",
      region_note: "The region grouping is a navigation aid only, not an official HKO district scheme; no region boundaries are drawn on the map.",
      region_note_sel: "Selected region: {r} ({n} stations). The region grouping is a navigation aid only, not an official HKO district scheme.",
      search_all_note: "Search covers stations in all regions.",
      list_region_h: "Stations in {r}",
      open_analysis: "Open place analysis ↓",
      add_cmp: "Add to comparison",
      in_cmp: "In comparison",
      meta_region: "Region (navigation)"
    }
  };
  const tt = k => T[LANG][k];
  const tc = () => LANG === "tc";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const name = s => (tc() ? s.name_tc : s.name_en) + (s.is_hq ? tt("hq_name_suffix") : "");

  // ---------- regions (navigation aid, from data/regions.json) ----------
  function regionOf(code) { return REG && REG.assignment ? REG.assignment[code] || null : null; }
  function regionObj(id) { return REG ? (REG.regions || []).find(r => r.id === id) : null; }
  function regionName(id) {
    if (id === "all") return tt("region_all");
    const r = regionObj(id);
    return r ? (tc() ? r.name_tc : r.name_en) : "";
  }
  function inRegion(s) { return region === "all" || regionOf(s.code) === region; }
  function renderRegionChips() {
    const box = $("#region-chips");
    if (!box || !REG) return;
    const ids = ["all"].concat((REG.regions || []).map(r => r.id));
    box.setAttribute("aria-label", tt("region_aria"));
    box.innerHTML = ids.map(id => {
      const n = id === "all" ? ST.stations.length : ST.stations.filter(s => regionOf(s.code) === id).length;
      return `<button type="button" data-region="${esc(id)}" aria-pressed="${region === id}">${esc(regionName(id))} <span class="cnt">${n}</span></button>`;
    }).join("");
    box.querySelectorAll("button[data-region]").forEach(b => b.addEventListener("click", () => setRegion(b.dataset.region)));
    const note = $("#region-note");
    if (note) {
      if (region === "all") note.textContent = tt("region_note");
      else note.textContent = tt("region_note_sel").split("{r}").join(regionName(region))
        .split("{n}").join(String(ST.stations.filter(s => regionOf(s.code) === region).length));
    }
  }
  function setRegion(id) {
    region = id || "all";
    renderRegionChips();
    refreshMarkers();
    renderPicker();
    if (!selected) renderList();
    regionListeners.forEach(f => { try { f(region); } catch (e) { console.error(e); } });
  }

  // ---------- colours ----------
  const TEMP_STOPS = [[10, "#3b6fd8"], [16, "#3fb6d9"], [21, "#5fd39a"], [25, "#e6d35a"], [29, "#f29a45"], [33, "#e8483f"]];
  const RAIN_STOPS = [[0, "#2b3d5c"], [0.5, "#3d6fb8"], [5, "#3fb6d9"], [10, "#5fd39a"], [20, "#e6d35a"], [30, "#f29a45"]];
  const WIND_STOPS = [[0, "#2b3d5c"], [10, "#3d8fb8"], [20, "#5fd39a"], [30, "#e6d35a"], [40, "#f29a45"], [60, "#e8483f"]];
  const TYPE_COLORS = { manned: "#f2b544", aws: "#4fd1e0", buoy: "#c792ea", wind: "#7ee0a3", rainfall: "#5b9cf5", rainfall_hourly: "#8fb8ff", visibility: "#ff9f7a" };
  function hex2rgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
  function ramp(stops, v) {
    if (v <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      if (v <= stops[i][0]) {
        const [a, ca] = stops[i - 1], [b, cb] = stops[i];
        const f = (v - a) / (b - a || 1);
        const A = hex2rgb(ca), B = hex2rgb(cb);
        return "#" + A.map((x, j) => Math.round(x + (B[j] - x) * f).toString(16).padStart(2, "0")).join("");
      }
    }
    return stops[stops.length - 1][1];
  }
  const METRIC_KEY = { temperature: "temperature_c", rain: "rainfall_past_hour_mm", wind: "wind_speed_kmh",
    gust: "wind_gust_kmh", humidity: "rh_pct", pressure: "mslp_hpa", visibility: "visibility", solar: "solar_global_wm2", heat: "heat_index" };
  const METRIC_STOPS = {
    temperature: TEMP_STOPS, rain: RAIN_STOPS, wind: WIND_STOPS,
    gust: [[0, "#2b3d5c"], [20, "#3d8fb8"], [40, "#5fd39a"], [60, "#e6d35a"], [80, "#f29a45"], [110, "#e8483f"]],
    humidity: [[30, "#e6d35a"], [50, "#5fd39a"], [70, "#3fb6d9"], [85, "#3d6fb8"], [100, "#3b4fa8"]],
    pressure: [[1000, "#c792ea"], [1008, "#5b9cf5"], [1014, "#3fb6d9"], [1018, "#5fd39a"], [1024, "#e6d35a"]],
    visibility: [[0, "#e8483f"], [2, "#f29a45"], [5, "#e6d35a"], [10, "#5fd39a"], [20, "#3fb6d9"], [40, "#3b6fd8"]],
    solar: [[0, "#2b3d5c"], [200, "#3d6fb8"], [400, "#3fb6d9"], [600, "#e6d35a"], [800, "#f29a45"], [1000, "#e8483f"]],
    heat: [[15, "#3b6fd8"], [20, "#3fb6d9"], [25, "#5fd39a"], [28, "#e6d35a"], [31, "#f29a45"], [34, "#e8483f"]]
  };
  // Official values are numbers, except visibility which HKO publishes as text such as "30 km".
  function numeric(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") { const m = /^\s*(\d+(?:\.\d+)?)\s*(km|公里)?\s*$/.exec(v); return m ? Number(m[1]) : null; }
    return null;
  }
  function metricValue(s) {
    const k = METRIC_KEY[metric];
    const c = (s.current || {})[k];
    if (!c || c.value == null) return null;
    return numeric(c.value);
  }
  function markerColor(s) {
    if (metric === "type") return TYPE_COLORS[s.kind] || "#8fa1ba";
    const v = metricValue(s);
    if (v == null) return null;
    return ramp(METRIC_STOPS[metric] || TEMP_STOPS, v);
  }
  function shapeClass(s) {
    if (s.kind === "manned") return "manned";
    if (s.kind === "aws") return "aws";
    return "other";
  }

  // ---------- basemaps (default: Esri World_Street_Map, no API key required) ----------
  const BASEMAP_KEY = "hk-weather-basemap";
  const ESRI_ATTR = 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, and the GIS user community';
  const BASEMAPS = {
    street: [
      { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", opts: { attribution: ESRI_ATTR, maxNativeZoom: 16 } }
    ],
    topo: [
      { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", opts: { attribution: ESRI_ATTR, maxNativeZoom: 16 } }
    ],
    satellite: [
      { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", opts: { attribution: ESRI_ATTR, maxNativeZoom: 16 } },
      { url: "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", opts: { maxNativeZoom: 16, pane: "overlayPane" } }
    ],
    light: [
      { url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}", opts: { attribution: ESRI_ATTR, maxNativeZoom: 16 } },
      { url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}", opts: { maxNativeZoom: 16, pane: "overlayPane" } }
    ],
    dark: [
      { url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", opts: { attribution: ESRI_ATTR, maxNativeZoom: 16 } },
      { url: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", opts: { maxNativeZoom: 16, pane: "overlayPane" } }
    ]
  };
  let basemapId = "street";
  let basemapLayers = [];
  let pickMode = false;
  let userLocMarker = null;

  function loadBasemapId() {
    try { const s = localStorage.getItem(BASEMAP_KEY); if (BASEMAPS[s]) return s; } catch (e) {}
    return "street";
  }
  function setBasemap(id) {
    if (!BASEMAPS[id]) return;
    basemapId = id;
    try { localStorage.setItem(BASEMAP_KEY, id); } catch (e) {}
    if (map) {
      basemapLayers.forEach(l => map.removeLayer(l));
      basemapLayers = BASEMAPS[id].map(spec => L.tileLayer(spec.url, spec.opts).addTo(map));
    }
    const bar = $("#map-basemap");
    if (bar) bar.querySelectorAll("button[data-basemap]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.basemap === id)));
  }

  // ---------- map ----------
  function initMap() {
    map = L.map("map", { zoomControl: true, minZoom: 9, maxZoom: 16, scrollWheelZoom: false });
    basemapId = loadBasemapId();
    setBasemap(basemapId);
    fitHK();
    map.on("click", e => {
      if (!pickMode) return;
      handleMapPick(e.latlng.lat, e.latlng.lng);
    });
    // enable wheel zoom only after the map is clicked, so page scrolling is not trapped
    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());
    ST.stations.forEach(s => {
      if (s.lat == null || s.lon == null) return;
      const m = L.marker([s.lat, s.lon], { icon: icon(s), keyboard: true, title: name(s), riseOnHover: true });
      m.on("click", e => {
        if (pickMode) {
          L.DomEvent.stopPropagation(e);
          handleMapPick(s.lat, s.lon);
          return;
        }
        const near = coLocated(s);
        if (near.length > 1) showChooser(near, m.getLatLng());
        else selectStation(s.code, { pan: false });
      });
      m.bindTooltip("", { className: "stn-tip", direction: "top", offset: [0, -8] });
      m.on("tooltipopen", () => m.setTooltipContent(tipHtml(s)));
      m.addTo(map);
      markers[s.code] = m;
    });
    updateLabels();
    map.on("zoomend", updateLabels);
  }
  function icon(s) {
    const col = markerColor(s);
    const cls = ["mk", shapeClass(s)];
    if (col == null) cls.push("nodata");
    if (s.is_hq) cls.push("hq");
    if (selected === s.code) cls.push("sel");
    if (!inRegion(s) && selected !== s.code) cls.push("dim");
    const style = col ? `background:${col}` : "";
    let val = "";
    if (metric !== "type") {
      const v = metricValue(s);
      if (v != null && map && map.getZoom() >= 12) val = `<span class="val">${metric === "rain" || metric === "pressure" ? v : Math.round(v)}</span>`;
    }
    return L.divIcon({ className: "stn-marker", iconSize: [22, 22], iconAnchor: [11, 11],
      html: `<span class="${cls.join(" ")}" style="${style}"></span>${val}<span class="lbl${(!inRegion(s) && selected !== s.code) ? " dim" : ""}">${esc(tc() ? s.name_tc : s.name_en)}</span>` });
  }
  // Fit the HKO station extent (outer islands to the northern New Territories) and never zoom out past it.
  const HK_BOUNDS = [[22.13, 113.80], [22.57, 114.45]];
  function fitHK() {
    map.invalidateSize();
    map.fitBounds(HK_BOUNDS, { padding: [8, 8] });
    map.setMinZoom(map.getZoom());
    map.setMaxBounds([[21.9, 113.5], [22.8, 114.75]]);
  }
  // Stations published at (almost) the same coordinates, e.g. CPH Ching Pak House and RF021 Cheung Ching.
  function coLocated(s) {
    return ST.stations.filter(o => o.lat != null && Math.abs(o.lat - s.lat) < 0.0004 && Math.abs(o.lon - s.lon) < 0.0004);
  }
  function showChooser(list, latlng) {
    const h = `<div class="chooser"><b>${tc() ? "此位置有多個氣象站" : "Several stations at this location"}</b>` +
      list.map(o => `<button type="button" data-code="${esc(o.code)}"><span class="mono">${esc(o.code)}</span> ${esc(name(o))} <span class="k">${esc(tt("kind")[o.kind] || o.kind)}</span></button>`).join("") + `</div>`;
    L.popup({ className: "stn-popup", closeButton: true, offset: [0, -6] }).setLatLng(latlng).setContent(h).openOn(map);
    setTimeout(() => {
      document.querySelectorAll(".chooser button[data-code]").forEach(b => b.addEventListener("click", () => { map.closePopup(); selectStation(b.dataset.code, { pan: false }); }));
    }, 0);
  }
  function updateLabels() {
    const show = map.getZoom() >= 12;
    document.querySelectorAll(".stn-marker .lbl").forEach(n => { n.style.display = show ? "" : "none"; });
  }
  function refreshMarkers() {
    ST.stations.forEach(s => { if (markers[s.code]) markers[s.code].setIcon(icon(s)); });
    updateLabels();
    renderLegend();
  }
  function tipHtml(s) {
    const rows = [];
    const cur = s.current || {};
    [["temperature_c"], ["rainfall_past_hour_mm"], ["wind_speed_kmh"]].forEach(([k]) => {
      if (cur[k] && cur[k].value != null) rows.push(`${esc(tt("cur")[k][0])}: <span class="mono">${esc(fmtVal(cur[k].value))}${tt("cur")[k][1] ? " " + esc(tt("cur")[k][1]) : ""}</span>`);
    });
    return `<b>${esc(name(s))}</b> <span class="mono">${esc(s.code)}</span><br>${esc(tt("kind")[s.kind] || s.kind)}${rows.length ? "<br>" + rows.join("<br>") : ""}`;
  }
  function renderLegend() {
    const el = $("#map-legend");
    let h = "";
    if (metric === "type") {
      h += `<div class="map-legend__title">${esc(tt("type_legend"))}</div><div class="map-legend__keys">`;
      Object.keys(TYPE_COLORS).forEach(k => {
        if (!ST.stations.some(s => s.kind === k)) return;
        h += `<span><i class="mk-key" style="background:${TYPE_COLORS[k]}"></i>${esc(tt("kind")[k])}</span>`;
      });
      h += `</div>`;
    } else {
      const stops = METRIC_STOPS[metric] || TEMP_STOPS;
      h += `<div class="map-legend__title">${esc(tt("metric")[metric])}</div>`;
      h += `<div class="map-legend__ramp">${stops.map(s => `<span style="background:${s[1]}"></span>`).join("")}</div>`;
      h += `<div class="map-legend__scale">${stops.map(s => `<span>${s[0]}</span>`).join("")}</div>`;
      h += `<div class="map-legend__keys"><span><i class="mk-key nodata"></i>${esc(tt("legend_nodata"))}</span></div>`;
    }
    h += `<div class="map-legend__keys"><span>${esc(tt("legend_shapes"))}</span><span><i class="mk-key manned"></i>${esc(tt("shape_manned"))}</span><span><i class="mk-key aws"></i>${esc(tt("shape_aws"))}</span><span><i class="mk-key other"></i>${esc(tt("shape_other"))}</span></div>`;
    el.innerHTML = h;
  }

  // ---------- formatting ----------
  function fmtVal(v) {
    if (v == null) return "—";
    if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
    return String(v);
  }
  function compass(v) { return tc() ? (tt("compass")[v] || v) : v; }
  function timeShort(s) { return (s || "").replace(" HKT", ""); }

  // ---------- station list ----------
  // Search looks across all regions; without a search, the list follows the selected region.
  function filteredStations() {
    const q = searchText.trim().toLowerCase();
    if (q) return ST.stations.filter(s => [s.code, s.name_en, s.name_tc].some(x => (x || "").toLowerCase().includes(q)));
    return ST.stations.filter(inRegion);
  }
  function renderPicker() {
    const sel = $("#stn-pick");
    const list = filteredStations();
    sel.innerHTML = `<option value="">${esc(tt("pick_ph"))}</option>` + list.map(s => `<option value="${esc(s.code)}">${esc(s.code)} · ${esc(name(s))}</option>`).join("");
    sel.value = selected || "";
  }
  function renderList() {
    const list = filteredStations();
    const q = searchText.trim();
    const title = (!q && region !== "all") ? tt("list_region_h").split("{r}").join(regionName(region)) : tt("list_h");
    let h = `<div class="panel-empty"><h3>${esc(title)} (${list.length})</h3><p>${esc(tt("list_hint"))}</p>`;
    if (q && region !== "all") h += `<p>${esc(tt("search_all_note"))}</p>`;
    h += `</div>`;
    if (!list.length) h += `<div class="panel-empty">${esc(tt("no_match"))}</div>`;
    h += `<ul class="stn-list">` + list.map(s => {
      const c = s.current || {};
      let rd = "";
      if (c.temperature_c && c.temperature_c.value != null) rd = fmtVal(c.temperature_c.value) + " °C";
      else if (c.rainfall_past_hour_mm && c.rainfall_past_hour_mm.value != null) rd = fmtVal(c.rainfall_past_hour_mm.value) + (tc() ? " 毫米" : " mm");
      else if (c.wind_speed_kmh && c.wind_speed_kmh.value != null) rd = fmtVal(c.wind_speed_kmh.value) + (tc() ? " 公里/小時" : " km/h");
      const rg = regionOf(s.code);
      const rgTxt = rg ? ` · ${regionName(rg)}` : "";
      return `<li><button type="button" data-code="${esc(s.code)}"><span class="code">${esc(s.code)}</span><span>${esc(name(s))}<br><span class="kind">${esc(tt("kind")[s.kind] || s.kind)}${esc(rgTxt)}</span></span><span class="rd">${esc(rd)}</span></button></li>`;
    }).join("") + `</ul>`;
    $("#panel-body").innerHTML = h;
    $("#panel-body").querySelectorAll("button[data-code]").forEach(b => b.addEventListener("click", () => selectStation(b.dataset.code, { pan: true })));
  }

  // ---------- station detail ----------
  function selectStation(code, opts) {
    selected = code;
    tab = null;
    const s = ST.stations.find(x => x.code === code);
    if (!s) { refreshMarkers(); renderPicker(); return; }
    // jumping to a place (e.g. from a search across all regions) moves the region filter to its region
    const rg = regionOf(code);
    if (region !== "all" && rg && rg !== region) { region = rg; regionListeners.forEach(f => { try { f(region); } catch (e) {} }); }
    renderRegionChips();
    refreshMarkers();
    renderPicker();
    if (opts && opts.pan && map) map.panTo([s.lat, s.lon]);
    renderDetail();
    writeHash({ station: code });
    selectListeners.forEach(f => { try { f(code); } catch (e) { console.error(e); } });
  }
  function clearSelection() {
    selected = null;
    refreshMarkers();
    renderPicker();
    renderList();
    writeHash({ station: null });
    selectListeners.forEach(f => { try { f(null); } catch (e) { console.error(e); } });
  }

  // Hash state: #station=CODE plus optional comparison keys (cmp, cel, csc) kept by places.js.
  function readHash() {
    const out = {};
    location.hash.replace(/^#/, "").split("&").forEach(kv => {
      if (!kv) return;
      const i = kv.indexOf("=");
      if (i < 0) return;
      try { out[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {}
    });
    return out;
  }
  function writeHash(upd) {
    const h = readHash();
    for (const k in upd) { if (upd[k] == null || upd[k] === "") delete h[k]; else h[k] = upd[k]; }
    const keys = Object.keys(h);
    const str = keys.map(k => encodeURIComponent(k) + "=" + encodeURIComponent(h[k])).join("&");
    try { history.replaceState(null, "", location.pathname + location.search + (str ? "#" + str : "")); } catch (e) {}
  }

  function loadClimate(s) {
    if (!s.climate_file) return Promise.resolve(null);
    if (climateCache[s.code]) return Promise.resolve(climateCache[s.code]);
    return fetch(s.climate_file, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(j => { climateCache[s.code] = j; return j; });
  }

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

  const CUR_ORDER = ["temperature_c", "max_temp_since_midnight_c", "min_temp_since_midnight_c", "temp_change_24h_c", "rh_pct", "mslp_hpa",
    "rainfall_past_hour_mm", "wind_dir_compass", "wind_speed_kmh", "wind_gust_kmh", "wind_dir_deg", "visibility", "solar_global_wm2",
    "grass_temp_c", "grass_min_temp_c", "heat_index"];

  function renderDetail() {
    const s = ST.stations.find(x => x.code === selected);
    if (!s) { renderList(); return; }
    const body = $("#panel-body");
    let h = `<div class="stn-head">
      <div class="stn-head__row"><h3>${esc(name(s))}</h3><span class="stn-code">${esc(s.code)}</span><span class="stn-kind">${esc(tt("kind")[s.kind] || s.kind)}</span>
      <button type="button" class="back-btn" id="back-list" style="margin-left:auto;background:transparent;border:1px solid var(--line-strong);color:var(--muted);font:inherit;font-size:.78rem;padding:1px 8px;cursor:pointer">${tc() ? "← 清單" : "← List"}</button></div>
      <dl class="stn-meta">
        <div><dt>${esc(tt("meta_coord"))}</dt><dd>${s.lat_dms ? esc(s.lat_dms) + " " + esc(s.lon_dms) : (s.lat != null ? s.lat.toFixed(4) + "°N " + s.lon.toFixed(4) + "°E" : "—")}</dd></div>
        <div><dt>${esc(tt("meta_elev"))}</dt><dd>${esc(s.elevation_m || "—")}</dd></div>
        <div><dt>${esc(tt("meta_op"))}</dt><dd>${esc(s.operation || "—")}</dd></div>
        ${regionOf(s.code) ? `<div><dt>${esc(tt("meta_region"))}</dt><dd class="sans">${esc(regionName(regionOf(s.code)))}</dd></div>` : ""}
      </dl>
      <div class="stn-actions">
        <button type="button" class="btn-mini" id="stn-open-analysis">${esc(tt("open_analysis"))}</button>
        <button type="button" class="btn-mini" id="stn-add-cmp">${esc(tt("add_cmp"))}</button>
      </div>
      ${(s.elements_measured || []).length ? `<div class="stn-kind" style="margin-top:6px">${esc(tt("meta_elements"))}: ${esc((s.elements_measured || []).map(e => tt("elements")[e] || e).join(tc() ? "、" : ", "))}</div>` : ""}
      ${(tc() ? s.remark_tc : s.remark_en) ? `<div class="callout callout--warn">${esc(tt("remark"))}: ${esc(tc() ? s.remark_tc : s.remark_en)}</div>` : ""}
    </div>`;

    // latest readings
    const cur = s.current || {};
    const keys = CUR_ORDER.filter(k => cur[k]);
    h += `<div class="panel-sec"><div class="panel-sec__h"><h4>${esc(tt("latest_h"))}</h4><span class="t">${s.current_kept_from_previous ? esc(tt("kept_prev")) : ""}</span></div>`;
    if (!keys.length) h += `<p class="note">${esc(tt("no_current"))}</p>`;
    else {
      h += `<div class="obs-grid">` + keys.map(k => {
        const o = cur[k];
        let v = o.value;
        if (k === "wind_dir_compass") v = compass(v);
        const unit = tt("cur")[k][1];
        const flag = o.flag && o.flag !== "unavailable" ? ` <small>(${esc(tt(o.flag) || o.flag)})</small>` : "";
        const shown = o.flag === "unavailable" || v == null ? "—" : esc(fmtVal(v));
        return `<div class="obs"><div class="obs__k">${esc(tt("cur")[k][0])}</div><div class="obs__v">${shown}${unit && shown !== "—" ? `<small>${esc(unit)}</small>` : ""}${flag}</div><div class="obs__t">${esc(timeShort(o.time_hkt))}</div></div>`;
      }).join("") + `</div>`;
      if (cur.rainfall_station_id) h += `<p class="note" style="margin:6px 0 0">${esc(tt("rain_id"))}: ${esc(cur.rainfall_station_id)}</p>`;
    }
    h += `</div>`;

    h += `<div class="panel-sec" id="hist-sec"><div class="panel-sec__h"><h4>${esc(tt("history_h"))}</h4></div><div id="hist-body"><p class="note">${esc(tt("loading"))}</p></div></div>`;
    h += `<div class="panel-sec"><div class="callout">${esc(tt("fc_note"))} <a href="#forecast">${esc(tt("fc_link"))}</a></div></div>`;
    body.innerHTML = h;
    $("#back-list").addEventListener("click", clearSelection);
    const oa = $("#stn-open-analysis");
    if (oa) oa.addEventListener("click", () => { const el = document.getElementById("place"); if (el) el.scrollIntoView({ block: "start" }); });
    const ac = $("#stn-add-cmp");
    if (ac) ac.addEventListener("click", () => {
      if (window.HKPlaces && window.HKPlaces.addToComparison) window.HKPlaces.addToComparison(s.code);
      const el = document.getElementById("compare");
      if (el) el.scrollIntoView({ block: "start" });
    });

    if (s.is_hq) {
      renderHqHistory();
    } else {
      loadClimate(s).then(c => { if (selected === s.code) renderStationHistory(s, c); })
        .catch(() => { $("#hist-body").innerHTML = `<p class="note">${esc(tt("load_err"))}</p>`; });
    }
  }

  // climate series helpers
  const PERIOD = { daily: "date", monthly: "ym", yearly: "year" };
  function periodOf(r, scale) {
    if (scale === "daily") return r.date;
    if (scale === "monthly") return `${r.year}-${String(r.month).padStart(2, "0")}`;
    return r.year;
  }
  function numericVars(rows) {
    const skip = new Set(["year", "month", "date", "computed_from_daily", "flags", "wind_dir_deg"]);
    const out = [];
    rows.forEach(r => { for (const k in r) if (!skip.has(k) && typeof r[k] === "number" && !out.includes(k)) out.push(k); });
    return out;
  }
  const VAR_PREF = ["mean_temp_c", "daily_mean_temp_c", "annual_mean_temp_c", "monthly_mean_temp_c", "rainfall_mm", "annual_rainfall_mm", "monthly_rainfall_mm"];
  function defaultVar(vars) { return VAR_PREF.find(v => vars.includes(v)) || vars[0]; }
  function isRain(v) { return /rainfall/.test(v); }
  function unitOf(v) {
    if (/rainfall/.test(v)) return tc() ? "毫米" : "mm";
    if (/temp/.test(v) || /dew/.test(v)) return "°C";
    if (/rh|cloud/.test(v)) return "%";
    if (/pressure/.test(v)) return tc() ? "百帕斯卡" : "hPa";
    if (/wind_speed/.test(v)) return tc() ? "公里/小時" : "km/h";
    if (/sunshine/.test(v)) return tc() ? "小時" : "h";
    return "";
  }
  function flagText(f) {
    if (!f) return "";
    if (f === "incomplete") return tt("incomplete");
    if (f === "trace") return tt("trace");
    if (String(f).startsWith("not_computed")) return tt("not_computed");
    return f;
  }
  function kindText(kind) { return kind === "computed_from_daily" ? tt("computed") : tt("official"); }

  function drawSeries(container, rows, scale, v, opts) {
    opts = opts || {};
    const data = rows.map(r => {
      const x = periodOf(r, scale);
      let val = r[v];
      if (typeof val === "string") val = val === "Trace" ? 0 : (isNaN(parseFloat(val)) ? null : parseFloat(val));
      return [x, val == null ? null : val, r];
    });
    const nums = data.map(d => d[1]).filter(x => x != null);
    if (!nums.length) { container.innerHTML = `<p class="note">—</p>`; return; }
    let ymin = Math.min(...nums), ymax = Math.max(...nums);
    if (isRain(v)) ymin = 0;
    else { const pad = Math.max(1.5, (ymax - ymin) * 0.12); ymin = Math.floor((ymin - pad) * 10) / 10; ymax = Math.ceil((ymax + pad) * 10) / 10; }
    if (!isRain(v) && ymax <= ymin) { ymax = ymin + 2; }
    const xs = data.map(d => d[0]);
    let ticks = [];
    if (scale === "yearly") {
      const y0 = xs[0], y1 = xs[xs.length - 1];
      const step = (y1 - y0) > 80 ? 20 : (y1 - y0) > 30 ? 10 : 5;
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) ticks.push(y);
    } else if (scale === "monthly") {
      xs.forEach(x => { if (x.endsWith("-01") && (+x.slice(0, 4)) % (xs.length > 360 ? 10 : xs.length > 120 ? 5 : 2) === 0) ticks.push(x); });
    } else {
      xs.forEach((x, i) => { if (i % Math.ceil(xs.length / (container.clientWidth < 480 ? 4 : 8)) === 0) ticks.push(x); });
    }
    const label = v => (tt("vars")[v] || v);
    const tips = data.map(d => {
      const f = d[2].flags && d[2].flags[v] ? ` (${flagText(d[2].flags[v])})` : "";
      return `${d[0]}: ${d[1] == null ? "—" : d[1]}${unitOf(v) ? " " + unitOf(v) : ""}${f}`;
    });
    const cs = getComputedStyle(document.documentElement);
    const cv = (k, fb) => cs.getPropertyValue(k).trim() || fb;
    const series = [];
    // incomplete markers
    if (isRain(v)) series.push({ type: "bars", data: data.map(d => [d[0], d[1]]), color: cv("--rain", "#2563eb"), tips });
    else {
      series.push({ type: "line", data: data.map(d => [d[0], d[1]]), color: /min/.test(v) ? cv("--cold", "#2563eb") : /max/.test(v) ? cv("--hot", "#e05336") : cv("--accent", "#0284c7"), width: data.length > 240 ? 1.1 : 1.8, tips });
    }
    const inc = data.filter(d => d[1] != null && d[2].flags && d[2].flags[v] && d[2].flags[v] !== "trace").map(d => [d[0], d[1]]);
    if (inc.length) series.push({ type: "points", data: inc, color: cv("--warn", "#d97706"), r: 3, stroke: cv("--surface", "#ffffff") });
    const xspec = scale === "yearly" ? { type: "linear", min: xs[0] - 1, max: xs[xs.length - 1] + 1, ticks, label: tc() ? "年份" : "Year" }
      : scale === "monthly" ? { type: "time", min: xs[0] + "-01", max: xs[xs.length - 1] + "-28", ticks: ticks.map(x => x + "-01"), format: x => String(x).slice(0, 4) }
      : { type: "time", min: xs[0], max: xs[xs.length - 1], ticks, format: x => String(x).slice(2) };
    // monthly time: convert x to date
    if (scale === "monthly") data.forEach(d => { d[0] = d[0] + "-15"; });
    Charts.draw(container, {
      x: xspec, y: { min: ymin, max: ymax, label: label(v) }, series,
      margin: { left: 52, right: 14, top: 12, bottom: 40 }, ariaLabel: label(v)
    });
  }

  function coverageTable(parts) {
    let h = `<table class="coverage"><thead><tr><th>${esc(tt("coverage_h"))}</th><th>${tc() ? "期間" : "Period"}</th><th>${tc() ? "來源類型" : "Source"}</th></tr></thead><tbody>`;
    [["daily", "cov_daily"], ["monthly", "cov_monthly"], ["yearly", "cov_yearly"]].forEach(([k, lab]) => {
      const p = parts[k];
      if (!p) return;
      const rows = partToRows(p);
      if (!rows.length) return;
      const a = periodOf(rows[0], k), b = periodOf(rows[rows.length - 1], k);
      h += `<tr><td>${esc(tt(lab))}</td><td class="mono">${esc(a)} – ${esc(b)}</td><td>${esc(kindText(p.kind))}</td></tr>`;
    });
    return h + `</tbody></table>`;
  }

  function renderStationHistory(s, c) {
    const el = $("#hist-body");
    if (!c) { el.innerHTML = `<p class="note">${esc(tt("no_climate"))}</p>`; return; }
    const parts = { daily: c.daily, monthly: c.monthly, yearly: c.yearly };
    historyUI(el, parts, false);
  }

  // HQ: build parts from history_forecast.json
  function hqParts() {
    const toRows = (tbl, ren) => tbl.rows.map(r => { const o = {}; tbl.cols.forEach((c, i) => { o[ren[c] || c] = r[i]; }); return o; });
    const parts = {};
    parts.yearly = { kind: "official_yearly_extract", rows: toRows(HQ.annual, {}) };
    parts.monthly = { kind: "official_monthly_extract", rows: toRows(HQ.monthly, {}) };
    parts.daily = { kind: "official_daily", rows: toRows(HQ.recent_daily, {}) };
    return parts;
  }
  function renderHqHistory() {
    const el = $("#hist-body");
    let h = `<div class="callout">${esc(tt("hq_note"))} <a href="#history">${esc(tt("hq_link"))}</a></div>`;
    el.innerHTML = h + `<div id="hist-inner"></div>`;
    historyUI($("#hist-inner"), hqParts(), true);
  }

  function historyUI(el, parts, isHq) {
    const avail = ["daily", "monthly", "yearly"].filter(k => partToRows(parts[k]).length);
    if (!avail.length) { el.innerHTML = `<p class="note">${esc(tt("no_climate"))}</p>`; return; }
    if (!tab || !avail.includes(tab)) tab = avail.includes("monthly") ? "monthly" : avail[0];
    let h = "";
    h += `<div class="tabs" role="tablist">` + ["daily", "monthly", "yearly"].map(k =>
      `<button type="button" role="tab" data-tab="${k}" aria-selected="${tab === k}" ${avail.includes(k) ? "" : "disabled"}>${esc(tt("tab_" + k))}</button>`).join("") + `</div>`;
    const rows = partToRows(parts[tab]);
    const vars = numericVars(rows);
    if (!varChoice[tab] || !vars.includes(varChoice[tab])) varChoice[tab] = defaultVar(vars);
    h += `<div class="ctl-row"><label>${esc(tt("variable"))} <select id="hist-var">${vars.map(v => `<option value="${esc(v)}" ${v === varChoice[tab] ? "selected" : ""}>${esc(tt("vars")[v] || v)}</option>`).join("")}</select></label>`;
    h += `<span class="note">${esc(kindText(parts[tab].kind))}</span></div>`;
    h += `<div class="panel-chart" id="hist-chart"></div><div class="legend" id="hist-legend"></div>`;
    h += `<div style="margin-top:10px">${coverageTable(parts)}</div>`;
    el.innerHTML = h;
    el.querySelectorAll(".tabs button[data-tab]").forEach(b => b.addEventListener("click", () => { if (b.disabled) return; tab = b.dataset.tab; historyUI(el, parts, isHq); }));
    const vs = $("#hist-var");
    if (vs) vs.addEventListener("change", () => { varChoice[tab] = vs.value; drawAndLegend(rows, tab, vs.value); });
    if (vars.length) drawAndLegend(rows, tab, varChoice[tab]);
  }
  // Values that HKO publishes but that are physically implausible (e.g. HKA yearly extract 1997
  // absolute daily maximum 1031.5 °C). Shown as published, with a note; never altered.
  function implausible(rows, v) {
    if (!/temp|dew/.test(v)) return [];
    return rows.filter(r => typeof r[v] === "number" && (r[v] > 45 || r[v] < -30));
  }
  let lastParts = null;
  function drawAndLegend(rows, scale, v) {
    drawSeries($("#hist-chart"), rows, scale, v);
    const items = [];
    const bad = implausible(rows, v);
    const old = document.getElementById("implausible-note");
    if (old) old.remove();
    if (bad.length) {
      const n = document.createElement("div");
      n.id = "implausible-note";
      n.className = "callout callout--warn";
      const list = bad.map(r => `${periodOf(r, scale)}: ${r[v]} °C`).join(tc() ? "；" : "; ");
      n.textContent = tc()
        ? `天文台數據包含明顯不合理的數值（${list}）。本頁按原文顯示，沒有修改。`
        : `The HKO data contains a clearly implausible value (${list}). It is shown as published and has not been altered.`;
      $("#hist-chart").insertAdjacentElement("afterend", n);
    }
    const hasInc = rows.some(r => r.flags && r.flags[v] && r.flags[v] !== "trace");
    if (hasInc) items.push({ label: tc() ? "不完整／未計算的數值" : "Incomplete / not computed value", color: "#f2b544", kind: "dot" });
    Charts.legend($("#hist-legend"), items);
  }

  // ---------- nearest & most-complete station ("以最齊為準") + per-field backfill ----------
  const LOC_KEY = "hk-weather-loc";
  const DEFAULT_CODE = "KP";
  const CORE_FIELDS = ["temperature_c", "rh_pct", "mslp_hpa", "wind_speed_kmh", "rainfall_past_hour_mm"];
  const EXTRA_FIELDS = ["wind_gust_kmh", "wind_dir_compass", "max_temp_since_midnight_c", "min_temp_since_midnight_c", "temp_change_24h_c", "visibility", "solar_global_wm2", "heat_index"];
  let locState = { mode: "default", lat: null, lon: null }; // mode: default | locating | gps | manual | denied | outside

  function hasLiveVal(s, key) {
    const o = s && s.current && s.current[key];
    return !!(o && o.value != null && o.flag !== "unavailable");
  }
  function completenessOf(s) {
    let core = 0, extra = 0;
    CORE_FIELDS.forEach(k => { if (hasLiveVal(s, k)) core++; });
    EXTRA_FIELDS.forEach(k => { if (hasLiveVal(s, k)) extra++; });
    return { core, total: CORE_FIELDS.length, extra };
  }
  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function inHongKong(lat, lon) {
    return lat >= 22.10 && lat <= 22.60 && lon >= 113.80 && lon <= 114.50;
  }
  function fmtKm(d) {
    if (d == null || !Number.isFinite(d)) return "";
    return d < 0.1 ? "<0.1 km" : d.toFixed(1) + " km";
  }
  function defaultStation() {
    return ST.stations.find(s => s.code === DEFAULT_CODE) || ST.stations.find(s => s.code === "HKO") || ST.stations[0];
  }
  function pickBestStation(lat, lon) {
    let best = null;
    ST.stations.forEach(s => {
      if (s.lat == null || s.lon == null) return;
      const comp = completenessOf(s);
      if (comp.core === 0) return;
      const dist = haversineKm(lat, lon, s.lat, s.lon);
      // Completeness-first ("以最齊為準"): each core field carries high weight (~6.3 km equivalent)
      const score = comp.core * 22 - dist * 3.5 + comp.extra * 0.4;
      if (!best || score > best.score) best = { station: s, distKm: dist, comp, score };
    });
    if (!best) {
      const kp = defaultStation();
      return { station: kp, distKm: kp && kp.lat != null ? haversineKm(lat, lon, kp.lat, kp.lon) : 0, comp: completenessOf(kp), score: 0 };
    }
    return best;
  }
  function resolveField(primary, key, refLat, refLon) {
    if (hasLiveVal(primary, key)) {
      return { station: primary, obs: primary.current[key], backfilled: false, distKm: 0 };
    }
    let best = null;
    ST.stations.forEach(s => {
      if (s.lat == null || s.lon == null || !hasLiveVal(s, key)) return;
      const d = haversineKm(refLat, refLon, s.lat, s.lon);
      if (!best || d < best.distKm) best = { station: s, obs: s.current[key], backfilled: true, distKm: d };
    });
    return best;
  }
  function updateUserMarker() {
    if (!map) return;
    if (userLocMarker) { map.removeLayer(userLocMarker); userLocMarker = null; }
    if ((locState.mode === "gps" || locState.mode === "manual") && locState.lat != null && locState.lon != null) {
      const ic = L.divIcon({ className: "user-loc-icon", iconSize: [18, 18], iconAnchor: [9, 9], html: '<div class="user-loc-pin"></div>' });
      userLocMarker = L.marker([locState.lat, locState.lon], { icon: ic, interactive: false, zIndexOffset: 1000 }).addTo(map);
    }
  }
  function setPickMode(on) {
    pickMode = !!on;
    const dm = $("#desk-map"), bn = $("#map-pick-banner"), btn = $("#loc-pick");
    if (dm) dm.classList.toggle("is-picking", pickMode);
    if (bn) bn.hidden = !pickMode;
    if (btn) btn.setAttribute("aria-pressed", String(pickMode));
    if (pickMode) {
      const sec = document.getElementById("map-section");
      if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
  function handleMapPick(lat, lon) {
    setPickMode(false);
    if (!inHongKong(lat, lon)) {
      locState = { mode: "outside", lat: null, lon: null };
      try { localStorage.removeItem(LOC_KEY); } catch (e) {}
    } else {
      locState = { mode: "manual", lat, lon };
      try { localStorage.setItem(LOC_KEY, JSON.stringify(locState)); } catch (e) {}
    }
    updateUserMarker();
    renderStatus();
  }
  function resetLocation() {
    setPickMode(false);
    locState = { mode: "default", lat: null, lon: null };
    try { localStorage.removeItem(LOC_KEY); } catch (e) {}
    updateUserMarker();
    renderStatus();
  }
  function requestGPS(silent) {
    setPickMode(false);
    if (!("geolocation" in navigator)) {
      locState = { mode: "denied", lat: null, lon: null };
      renderStatus();
      return;
    }
    if (!silent) {
      locState = { mode: "locating", lat: locState.lat, lon: locState.lon };
      renderStatus();
    }
    navigator.geolocation.getCurrentPosition(pos => {
      const lat = pos.coords.latitude, lon = pos.coords.longitude;
      if (inHongKong(lat, lon)) {
        locState = { mode: "gps", lat, lon };
        try { localStorage.removeItem(LOC_KEY); } catch (e) {}
      } else {
        locState = { mode: "outside", lat: null, lon: null };
      }
      updateUserMarker();
      renderStatus();
    }, () => {
      if (locState.mode !== "manual") {
        locState = { mode: "denied", lat: null, lon: null };
      }
      updateUserMarker();
      renderStatus();
    }, { enableHighAccuracy: false, timeout: 6000, maximumAge: 180000 });
  }
  function initLocation() {
    try {
      const saved = JSON.parse(localStorage.getItem(LOC_KEY) || "null");
      if (saved && saved.mode === "manual" && typeof saved.lat === "number" && typeof saved.lon === "number" && inHongKong(saved.lat, saved.lon)) {
        locState = { mode: "manual", lat: saved.lat, lon: saved.lon };
        updateUserMarker();
        renderStatus();
        return;
      }
    } catch (e) {}
    renderStatus();
    requestGPS(true);
  }

  // ---------- status bar ----------
  function renderStatus() {
    if (!ST) return;
    const kp = defaultStation();
    const useRef = (locState.mode === "gps" || locState.mode === "manual") && locState.lat != null && locState.lon != null;
    const refLat = useRef ? locState.lat : kp.lat;
    const refLon = useRef ? locState.lon : kp.lon;
    const picked = useRef ? pickBestStation(refLat, refLon) : { station: kp, distKm: null, comp: completenessOf(kp) };
    const primary = picked.station || kp;

    // Location bar header
    const badge = $("#sb-loc-badge"), stnEl = $("#sb-loc-station"), metaEl = $("#sb-loc-meta"), resetBtn = $("#loc-reset");
    if (badge) {
      badge.classList.toggle("is-warn", locState.mode === "denied" || locState.mode === "outside");
      const badgeMap = {
        default: tc() ? "中心最齊站" : "Central complete station",
        locating: tc() ? "定位中…" : "Locating…",
        gps: tc() ? "GPS 最近最齊站" : "GPS nearest complete",
        manual: tc() ? "地圖選點最齊站" : "Map-picked nearest",
        denied: tc() ? "未授權定位 · 預設最齊站" : "Location off · Default",
        outside: tc() ? "不在香港 · 預設最齊站" : "Outside HK · Default"
      };
      badge.textContent = badgeMap[locState.mode] || badgeMap.default;
    }
    if (stnEl) stnEl.textContent = `${name(primary)} (${primary.code})`;
    if (metaEl) {
      const parts = [];
      parts.push(tc() ? `核心即時欄位 ${picked.comp.core}/${picked.comp.total}` : `Core fields ${picked.comp.core}/${picked.comp.total}`);
      if (picked.distKm != null) parts.push(tc() ? `距參考點 ${fmtKm(picked.distKm)}` : `${fmtKm(picked.distKm)} away`);
      else parts.push(tc() ? "以最齊為準" : "Completeness-first");
      if (useRef) parts.push(`${refLat.toFixed(3)}°N, ${refLon.toFixed(3)}°E`);
      metaEl.textContent = parts.join(" · ");
    }
    if (resetBtn) resetBtn.hidden = !(locState.mode === "gps" || locState.mode === "manual");

    const setStat = (valId, subId, res, unit, extraValFn) => {
      const vn = $(valId), sn = $(subId);
      if (!vn || !sn) return;
      if (!res || !res.obs || res.obs.value == null) {
        vn.textContent = "—";
        sn.textContent = "";
        sn.classList.remove("is-backfill");
        return;
      }
      const txt = extraValFn ? extraValFn(res) : `${esc(fmtVal(res.obs.value))}${unit ? `<small>${esc(unit)}</small>` : ""}`;
      vn.innerHTML = txt;
      if (res.backfilled) {
        sn.classList.add("is-backfill");
        sn.textContent = tc()
          ? `補齊：${name(res.station)} · ${fmtKm(res.distKm)}`
          : `Backfill: ${name(res.station)} · ${fmtKm(res.distKm)}`;
      } else {
        sn.classList.remove("is-backfill");
        sn.textContent = res.obs.time_hkt ? timeShort(res.obs.time_hkt) + " HKT" : "";
      }
    };

    setStat("#sb-temp", "#sb-temp-t", resolveField(primary, "temperature_c", refLat, refLon), "°C");
    setStat("#sb-rh", "#sb-rh-t", resolveField(primary, "rh_pct", refLat, refLon), "%");
    setStat("#sb-mslp", "#sb-mslp-t", resolveField(primary, "mslp_hpa", refLat, refLon), tc() ? "百帕" : "hPa");
    setStat("#sb-wind", "#sb-wind-t", resolveField(primary, "wind_speed_kmh", refLat, refLon), tc() ? "km/h" : "km/h", res => {
      const dirObs = res.station.current && res.station.current.wind_dir_compass;
      const dir = dirObs && dirObs.value ? compass(dirObs.value) : "";
      return `${esc(fmtVal(res.obs.value))}<small>${esc(tc() ? "km/h" : "km/h")}${dir ? " " + esc(dir) : ""}</small>`;
    });
    setStat("#sb-rain", "#sb-rain-t", resolveField(primary, "rainfall_past_hour_mm", refLat, refLon), tc() ? "毫米" : "mm");

    if (HQ && HQ.current) {
      $("#sb-warn").textContent = (tc() ? HQ.current.warnings_tc : HQ.current.warnings_en) || "—";
      $("#sb-warn-t").textContent = (tc() ? "現時天氣報告 " : "Current weather report ") + (HQ.current.report_issued || "");
    }
    const n = ST.stations.filter(s => s.lat != null).length;
    const withCur = ST.stations.filter(s => Object.keys(s.current || {}).some(k => !k.startsWith("rainfall_"))).length;
    const stnV = $("#sb-stn");
    if (stnV) stnV.textContent = String(n);
    $("#sb-stn-t").textContent = tc() ? `${withCur} 個有最新讀數` : `${withCur} with latest readings`;
    $("#sb-upd").textContent = (ST.meta && ST.meta.generated_hkt ? ST.meta.generated_hkt.replace(" HKT", "") : "—");
    $("#sb-upd-t").textContent = tc() ? "氣象站數據（香港時間）" : "Station data (HKT)";
    $("#map-tag").textContent = tc() ? `${n} 個氣象站 · 天文台官方數據` : `${n} stations · official HKO data`;
  }

  // ---------- events ----------
  function rerenderPanel() {
    renderPicker();
    if (selected) renderDetail(); else renderList();
  }

  document.addEventListener("DOMContentLoaded", () => {
    setupNavSpy();
    const syncLang = () => {
      const l = document.documentElement.lang === "en" ? "en" : "tc";
      if (l === LANG) return;
      LANG = l;
      if (!ST) return;
      renderRegionChips();
      refreshMarkers();
      rerenderPanel();
      renderStatus();
    };
    new MutationObserver(syncLang).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    syncLang();
    $("#map-metric").querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
      metric = b.dataset.metric;
      $("#map-metric").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
      refreshMarkers();
    }));
    const bmBar = $("#map-basemap");
    if (bmBar) bmBar.querySelectorAll("button[data-basemap]").forEach(b => b.addEventListener("click", () => setBasemap(b.dataset.basemap)));
    const gpsBtn = $("#loc-gps");
    if (gpsBtn) gpsBtn.addEventListener("click", () => requestGPS(false));
    const pickBtn = $("#loc-pick");
    if (pickBtn) pickBtn.addEventListener("click", () => setPickMode(!pickMode));
    const cancelPick = $("#map-pick-cancel");
    if (cancelPick) cancelPick.addEventListener("click", () => setPickMode(false));
    const resetBtn = $("#loc-reset");
    if (resetBtn) resetBtn.addEventListener("click", () => resetLocation());
    document.addEventListener("keydown", e => { if (e.key === "Escape" && pickMode) setPickMode(false); });

    $("#stn-search").addEventListener("input", e => { searchText = e.target.value; renderPicker(); if (!selected) renderList(); });
    $("#stn-pick").addEventListener("change", e => { if (e.target.value) selectStation(e.target.value, { pan: true }); });
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (map) { map.setMinZoom(0); fitHK(); } if (selected) renderDetail(); }, 200); });
    window.addEventListener("hk-theme-change", () => { if (selected) renderDetail(); });

    Promise.all([
      fetch("data/stations.json", { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      fetch("data/history_forecast.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch("data/regions.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null)
    ]).then(([st, hq, rg]) => {
      ST = st; HQ = hq; REG = rg;
      LANG = document.documentElement.lang === "en" ? "en" : "tc";
      initMap();
      renderRegionChips();
      renderLegend();
      initLocation();
      const h = readHash();
      if (h.station && ST.stations.some(x => x.code === h.station)) selectStation(h.station, { pan: true }); else renderList();
      renderPicker();
      document.dispatchEvent(new CustomEvent("hk-map-ready"));
    }).catch(() => { $("#panel-body").innerHTML = `<div class="panel-empty">${esc(tt("load_err"))}</div>`; });
  });

  window.HKMap = {
    select: c => selectStation(c, { pan: true }),
    selected: () => selected,
    stations: () => (ST ? ST.stations : []),
    hq: () => HQ,
    regions: () => REG,
    region: () => region,
    regionOf,
    regionName,
    setRegion,
    setBasemap,
    setPickMode,
    loadClimate,
    readHash,
    writeHash,
    ready: () => !!ST,
    onSelect: f => selectListeners.push(f),
    onRegion: f => regionListeners.push(f)
  };
})();
