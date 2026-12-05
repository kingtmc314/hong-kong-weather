/* Observations, Warnings, Radar, Tides and Local Forecast sections.
   Official HKO products only (data.weather.gov.hk / www.hko.gov.hk).
   Strategy: show the snapshot in data/observations.json (saved by scripts/update_data.py), then try to read the
   latest data directly from the official APIs in the browser (they send Access-Control-Allow-Origin: *).
   If a live request fails, the snapshot stays on screen and the panel is labelled as a snapshot.
   The radar image list on www.hko.gov.hk does not allow cross-origin reads, so radar uses the snapshot list only;
   the radar images themselves are <img> hotlinks to the official HKO image URLs. */
(function () {
  const $ = s => document.querySelector(s);
  const WX = "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=";
  const OD = "https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType=";
  const REFRESH_MS = 10 * 60 * 1000;

  let LANG = document.documentElement.lang === "en" ? "en" : "tc";
  const tc = () => LANG === "tc";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // product key -> { data: {en, tc} | product, mode: 'live'|'snapshot', retrieved_hkt, kept }
  const P = {};
  let SNAP = null;
  // tides: cache of live month data "CODE|YYYY-MM" -> {hhot, hlt} ; snapshot used otherwise
  const tideLive = {};
  let tideSel = { station: "QUB", date: null, three: false };
  let radarSel = { range: "64km", idx: null };
  let radarTimer = null;

  const T = {
    tc: {
      live: "即時讀取天文台", snap: "快照", kept: "上次自動更新擷取失敗，保留先前快照",
      no_data: "未能載入此項天文台數據（即時讀取及快照均不可用）。",
      uv_none: "天文台目前沒有提供紫外線指數讀數。",
      uv_place: "位置", uv_period: "時段", uv_report: "本港地區天氣報告",
      th_station: "氣象站", th_vis: "十分鐘平均能見度", th_time: "時間（香港時間）",
      th_type: "類別", th_region: "區域", th_count: "閃電次數",
      lhl_period: "統計時段", lhl_note: "天文台按區域提供閃電次數，沒有提供個別閃電的位置，因此本頁不顯示閃電位置。",
      rhr_lightning: "本港地區天氣報告的閃電資料", rhr_lightning_none: "本港地區天氣報告沒有列出閃電（天文台在沒有閃電時不提供此項）。",
      rhr_lightning_occur: "錄得閃電",
      th_district: "地區", th_rain_max: "過去一小時最高雨量（毫米）", th_rain_min: "過去一小時最低雨量（毫米）",
      th_place: "地點", th_temp: "氣溫（°C）", th_unit: "單位",
      rain_h: "分區雨量（過去一小時）", temp_h: "各區氣溫", humidity_hq: "天文台相對濕度",
      rain_period: "雨量時段", maint: "維修中",
      hkhi: "香港暑熱指數（十分鐘平均）", wbgt: "濕球黑球溫度 WBGT（六十分鐘平均，°C）",
      heat_note: "香港暑熱指數及濕球黑球溫度為天文台於 2026 年 9 月 1 日推出的開放數據（臨時數據）。天文台這兩個檔案不允許瀏覽器跨網域讀取，因此顯示自動更新儲存的快照。",
      th_hkhi: "香港暑熱指數", th_wbgt: "濕球黑球溫度",
      ryes_date: "資料日期", ryes_bulletin: "報告發出",
      ryes_fields: { ReadingsMaxTemp: "最高氣溫（°C）", MaxTemp: "最高氣溫（°C）", ReadingsMinTemp: "最低氣溫（°C）", MinTemp: "最低氣溫（°C）",
        ReadingsMaxRH: "最高相對濕度（%）", ReadingsMinRH: "最低相對濕度（%）", ReadingsRainfall: "雨量（毫米）",
        ReadingsAvgRainfall: "平均雨量（毫米）", ReadingsAccumRainfall: "本年一月一日起累積雨量（毫米）",
        ReadingsMinGrassTemp: "最低草溫（°C）", ReadingsSunShine: "日照時間（小時）",
        ReadingsMaxUVIndex: "最高紫外線指數", ReadingsMeanUVIndex: "平均紫外線指數",
        Microsieverts: "平均環境伽瑪輻射劑量率（微希沃特／小時）" },
      ryes_radiation_note: "輻射欄為天文台官方「環境伽瑪輻射劑量率」。",
      no_warn: "現時沒有天氣警告或信號生效。", no_warninfo: "天文台目前沒有發出詳細天氣警告資訊。", no_swt: "現時沒有特別天氣提示。",
      issued: "發出", updated: "更新", expires: "有效至", action: "行動",
      warn_codes: { WFIRE: "火災危險警告", WFROST: "霜凍警告", WHOT: "酷熱天氣警告", WCOLD: "寒冷天氣警告", WMSGNL: "強烈季候風信號",
        WTCPRE8: "預警八號熱帶氣旋警告信號之特別報告", WRAIN: "暴雨警告信號", WFNTSA: "新界北部水浸特別報告", WL: "山泥傾瀉警告",
        WTCSGNL: "熱帶氣旋警告信號", WTMW: "海嘯警告", WTS: "雷暴警告" },
      actions: { ISSUE: "發出", REISSUE: "重新發出", CANCEL: "取消", EXTEND: "延長", UPDATE: "更新" },
      radar_none: "未能載入天文台雷達圖像清單的快照。",
      radar_official: "天文台官方雷達圖像頁面",
      radar_note: "圖像直接由天文台網站載入（本站不儲存雷達圖像）。圖像清單來自天文台雷達頁面所用的 {list}，由自動更新儲存為快照（天文台網站不允許瀏覽器跨網域讀取該清單），因此清單可能比天文台最新圖像落後，最多約數小時。最新圖像請參閱天文台官方頁面。",
      radar_snapshot: "清單快照擷取時間",
      radar_img_fail: "未能載入此雷達圖像。",
      tide_hourly: "每小時天文潮汐高度（米）", tide_hl: "天文漲潮／退潮",
      tide_high: "漲潮（高潮）", tide_low: "退潮（低潮）",
      th_tide_time: "時間（香港時間）", th_tide_height: "高度（米）", th_tide_kind: "漲潮／退潮",
      tide_kind_note: "本頁按天文台列出的相鄰轉折點高度，判斷每個轉折點屬漲潮（高潮）還是退潮（低潮）：高於相鄰轉折點為漲潮，低於相鄰轉折點為退潮。時間及高度均為天文台官方數值。",
      tide_none: "未能載入此潮汐站此月份的天文台數據。",
      tide_now: "現在",
      tide_src_live: "即時讀取天文台", tide_src_snap: "快照",
      tide_axis: "米", th_date: "日期",
      flw_situation: "天氣概況", flw_forecast: "預測", flw_outlook: "展望", flw_tc: "熱帶氣旋資訊", flw_fire: "火災危險警告信息",
      flw_none: "未能載入本港地區天氣預報。"
    },
    en: {
      live: "Live from HKO", snap: "Snapshot", kept: "last automatic update failed, previous snapshot kept",
      no_data: "This HKO product could not be loaded (neither the live request nor the snapshot is available).",
      uv_none: "HKO is not providing a UV index reading at the moment.",
      uv_place: "Place", uv_period: "Period", uv_report: "Current Weather Report",
      th_station: "Station", th_vis: "10-minute mean visibility", th_time: "Time (HKT)",
      th_type: "Type", th_region: "Region", th_count: "Lightning count",
      lhl_period: "Counting period", lhl_note: "HKO gives lightning counts by region and does not publish individual strike locations, so no strike locations are shown here.",
      rhr_lightning: "Lightning in the Current Weather Report", rhr_lightning_none: "The Current Weather Report does not list lightning (HKO omits this item when there is no lightning).",
      rhr_lightning_occur: "Lightning recorded",
      th_district: "District", th_rain_max: "Highest rainfall in the past hour (mm)", th_rain_min: "Lowest rainfall in the past hour (mm)",
      th_place: "Place", th_temp: "Temperature (°C)", th_unit: "Unit",
      rain_h: "District rainfall (past hour)", temp_h: "Regional temperatures", humidity_hq: "Relative humidity at the Observatory",
      rain_period: "Rainfall period", maint: "under maintenance",
      hkhi: "Hong Kong Heat Index (10-minute mean)", wbgt: "Wet Bulb Globe Temperature, WBGT (60-minute mean, °C)",
      heat_note: "The Hong Kong Heat Index and Wet Bulb Globe Temperature are open datasets released by HKO on 1 September 2026 (provisional data). These two HKO files do not allow cross-origin reads from a browser, so the snapshot saved by the automatic update is shown.",
      th_hkhi: "Hong Kong Heat Index", th_wbgt: "WBGT",
      ryes_date: "Data date", ryes_bulletin: "Bulletin issued",
      ryes_fields: { ReadingsMaxTemp: "Max temperature (°C)", MaxTemp: "Max temperature (°C)", ReadingsMinTemp: "Min temperature (°C)", MinTemp: "Min temperature (°C)",
        ReadingsMaxRH: "Max relative humidity (%)", ReadingsMinRH: "Min relative humidity (%)", ReadingsRainfall: "Rainfall (mm)",
        ReadingsAvgRainfall: "Average rainfall (mm)", ReadingsAccumRainfall: "Accumulated rainfall since 1 January (mm)",
        ReadingsMinGrassTemp: "Min grass temperature (°C)", ReadingsSunShine: "Sunshine (hours)",
        ReadingsMaxUVIndex: "Maximum UV index", ReadingsMeanUVIndex: "Mean UV index",
        Microsieverts: "Mean environmental gamma radiation dose rate (µSv/h)" },
      ryes_radiation_note: "The radiation column is the official HKO environmental gamma radiation dose rate.",
      no_warn: "No weather warnings or signals are in force.", no_warninfo: "HKO has not issued any detailed weather warning information.", no_swt: "No special weather tip is in force.",
      issued: "Issued", updated: "Updated", expires: "Expires", action: "Action",
      warn_codes: { WFIRE: "Fire Danger Warning", WFROST: "Frost Warning", WHOT: "Very Hot Weather Warning", WCOLD: "Cold Weather Warning", WMSGNL: "Strong Monsoon Signal",
        WTCPRE8: "Pre-No. 8 Special Announcement", WRAIN: "Rainstorm Warning Signal", WFNTSA: "Special Announcement on Flooding in the northern New Territories", WL: "Landslip Warning",
        WTCSGNL: "Tropical Cyclone Warning Signal", WTMW: "Tsunami Warning", WTS: "Thunderstorm Warning" },
      actions: { ISSUE: "Issue", REISSUE: "Reissue", CANCEL: "Cancel", EXTEND: "Extend", UPDATE: "Update" },
      radar_none: "The snapshot of the HKO radar image list could not be loaded.",
      radar_official: "Official HKO radar image page",
      radar_note: "Images are loaded directly from the HKO website (this site does not store radar images). The image list comes from {list}, which the official radar pages use; it is saved as a snapshot by the automatic update (the HKO website does not allow cross-origin reads of the list), so the list can lag behind the newest HKO image by up to a few hours. For the latest image, see the official HKO page.",
      radar_snapshot: "List snapshot retrieved",
      radar_img_fail: "This radar image could not be loaded.",
      tide_hourly: "Hourly height of astronomical tide (m)", tide_hl: "Astronomical high / low tide",
      tide_high: "High tide", tide_low: "Low tide",
      th_tide_time: "Time (HKT)", th_tide_height: "Height (m)", th_tide_kind: "High / low",
      tide_kind_note: "High / low is determined from the heights of the neighbouring turning points listed by HKO: higher than its neighbours = high tide, lower = low tide. Times and heights are official HKO values.",
      tide_none: "HKO data for this tide station and month could not be loaded.",
      tide_now: "Now",
      tide_src_live: "Live from HKO", tide_src_snap: "Snapshot",
      tide_axis: "m", th_date: "Date",
      flw_situation: "General situation", flw_forecast: "Forecast", flw_outlook: "Outlook", flw_tc: "Tropical cyclone information", flw_fire: "Fire danger warning message",
      flw_none: "The Local Weather Forecast could not be loaded."
    }
  };
  const tt = k => T[LANG][k];

  // ---------- time helpers (HKT) ----------
  function isoHkt(ts) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(ts || "");
    return m ? `${m[1]} ${m[2]} HKT` : (ts || "");
  }
  function compactHkt(s) {
    const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(s || "").trim());
    return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]} HKT` : (s || "");
  }
  function hktNow() {
    // current time in HKT as "YYYY-MM-DD HH:MM"
    const d = new Date(Date.now() + 8 * 3600 * 1000);
    return d.toISOString().slice(0, 16).replace("T", " ");
  }
  function hktToday() { return hktNow().slice(0, 10); }
  function ymd(s) { return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; }
  function addDays(iso, n) { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

  function badge(key) {
    const p = P[key];
    if (!p) return "";
    if (p.mode === "live") return `<span class="src-badge live">${esc(tt("live"))}</span>`;
    let s = tt("snap") + (p.retrieved_hkt ? " " + p.retrieved_hkt : "");
    if (p.kept) s += " · " + tt("kept");
    return `<span class="src-badge snap">${esc(s)}</span>`;
  }
  function langData(key) {
    const p = P[key];
    if (!p || !p.data) return null;
    return p.data[LANG] != null ? p.data[LANG] : p.data.en;
  }

  // ---------- fetch helpers ----------
  async function getJson(url) {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(url, { signal: ctl.signal, cache: "no-cache" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const txt = await r.text();
      return JSON.parse(txt); // RYES with an invalid date returns HTML -> throws
    } finally { clearTimeout(to); }
  }
  async function livePair(build) {
    const [en, tcD] = await Promise.all([getJson(build("en")), getJson(build("tc"))]);
    return { en, tc: tcD };
  }

  const LIVE = {
    current_report_rhrread: l => `${WX}rhrread&lang=${l}`,
    local_forecast_flw: l => `${WX}flw&lang=${l}`,
    warning_summary_warnsum: l => `${WX}warnsum&lang=${l}`,
    warning_info: l => `${WX}warningInfo&lang=${l}`,
    special_tips_swt: l => `${WX}swt&lang=${l}`,
    visibility_ltmv: l => `${OD}LTMV&lang=${l}&rformat=json`,
    lightning_lhl: l => `${OD}LHL&lang=${l}&rformat=json`
  };

  async function refreshLive() {
    await Promise.all(Object.keys(LIVE).map(async key => {
      try {
        const data = await livePair(LIVE[key]);
        if (key === "current_report_rhrread" && !(data.en && data.en.temperature)) throw new Error("format");
        if (key === "local_forecast_flw" && !(data.en && "forecastDesc" in data.en)) throw new Error("format");
        P[key] = { data, mode: "live", retrieved_hkt: "" };
      } catch (e) { /* keep snapshot */ }
    }));
    renderAll();
  }
  // Yesterday's bulletin changes once a day. Use the snapshot when it already holds yesterday's (or, before
  // 01:30 HKT, the day before yesterday's) bulletin; otherwise try a live read once.
  async function ryesLiveIfStale() {
    const snapDate = SNAP && SNAP.products && SNAP.products.yesterday_ryes && SNAP.products.yesterday_ryes.date;
    const yesterday = addDays(hktToday(), -1).replace(/-/g, "");
    if (snapDate && snapDate >= yesterday) return;
    await refreshRyesLive();
    renderAll();
  }

  // RYES: yesterday's bulletin is available after 01:30 HKT the next day; try yesterday, then the day before.
  async function refreshRyesLive() {
    const base = `${OD}RYES`;
    for (const back of [1, 2]) {
      const d = addDays(hktToday(), -back).replace(/-/g, "");
      try {
        const kp = await livePair(l => `${base}&station=${encodeURIComponent("KP")}&lang=${l}&date=${d}`);
        if (!kp.en || typeof kp.en !== "object" || !Object.keys(kp.en).length) throw new Error("empty");
        const codes = (SNAP && SNAP.products.yesterday_ryes && SNAP.products.yesterday_ryes.station_order) || RYES_CODES;
        const stations = {};
        await Promise.all(codes.map(async code => {
          try {
            const pair = code === "KP" ? kp : await livePair(l => `${base}&station=${encodeURIComponent(code)}&lang=${l}&date=${d}`);
            const rec = { code };
            let glob = {};
            for (const l of ["en", "tc"]) { const s = splitRyes(pair[l]); rec[l] = s.fields; glob[l] = s.glob; }
            stations[code] = rec;
            if (!refreshRyesLive.glob) refreshRyesLive.glob = glob;
          } catch (e) { /* station omitted */ }
        }));
        const glob = refreshRyesLive.glob || {};
        refreshRyesLive.glob = null;
        if (!Object.keys(stations).length) throw new Error("no stations");
        P.yesterday_ryes = { data: { date: d, stations, station_order: codes.filter(c => stations[c]), global: glob }, mode: "live" };
        return;
      } catch (e) { /* try earlier date */ }
    }
  }
  const RYES_CODES = ["CLK", "CCH", "HKO", "HPV", "HKP", "SE1", "KAT", "KP", "KLT", "KTG", "LFS", "EPC", "SKG",
    "SWH", "STK", "SHA", "SSP", "SKW", "SEK", "STY", "TKL", "PLC", "TAP", "JKB", "TBT", "TY1",
    "TWN", "TW", "TUN", "HKS", "WTS", "YCT", "YLP", "YNF"];
  const RYES_GLOBAL = ["BulletinDate", "BulletinTime", "ReportTimeInfoDate", "HongKongDesc", "NoteDesc", "NoteDesc1", "NoteDesc2", "NoteDesc3"];
  const RYES_SUFFIXES = ["ReadingsAccumRainfall", "ReadingsAvgRainfall", "ReadingsMaxUVIndex", "ReadingsMeanUVIndex",
    "ReadingsMinGrassTemp", "ReadingsMaxTemp", "ReadingsMinTemp", "ReadingsMaxRH", "ReadingsMinRH",
    "ReadingsRainfall", "ReadingsSunShine", "Microsieverts", "LocationName", "MaxTemp", "MinTemp"];
  function splitRyes(d) {
    const glob = {}, fields = {};
    for (const k in (d || {})) {
      if (RYES_GLOBAL.includes(k)) { glob[k] = d[k]; continue; }
      for (const suf of RYES_SUFFIXES) {
        if (k.endsWith(suf) && k.length > suf.length) { fields[suf] = d[k]; break; }
      }
    }
    return { glob, fields };
  }

  // ================= UV =================
  function uvInfo() {
    const r = langData("current_report_rhrread");
    if (!r) return null;
    const uv = r.uvindex;
    if (!uv || typeof uv !== "object" || !Array.isArray(uv.data) || !uv.data.length) return { none: true, updateTime: r.updateTime };
    const d = uv.data[0];
    if (d.value == null || d.value === "") return { none: true, updateTime: r.updateTime };
    return { value: d.value, desc: d.desc, place: d.place, message: d.message, recordDesc: uv.recordDesc, updateTime: r.updateTime };
  }
  function renderUV() {
    const el = $("#uv-body"), sb = $("#sb-uv"), sbt = $("#sb-uv-t");
    $("#uv-src").innerHTML = badge("current_report_rhrread");
    const u = uvInfo();
    if (!u) { el.innerHTML = `<p class="note">${esc(tt("no_data"))}</p>`; sb.textContent = "—"; sbt.textContent = ""; return; }
    if (u.none) {
      el.innerHTML = `<p class="empty-official">${esc(tt("uv_none"))}</p>`;
      sb.textContent = "—"; sbt.textContent = tt("uv_none");
      return;
    }
    el.innerHTML = `<div class="uv-readout"><span class="big">${esc(u.value)}</span>${u.desc ? `<span class="desc">${esc(u.desc)}</span>` : ""}</div>
      <div class="kv-line">${esc(tt("uv_place"))}: ${esc(u.place || "")}${u.recordDesc ? ` · ${esc(tt("uv_period"))}: ${esc(u.recordDesc)}` : ""}</div>
      ${u.message ? `<div class="kv-line">${esc(u.message)}</div>` : ""}
      <div class="kv-line">${esc(tt("uv_report"))}: <span class="mono">${esc(isoHkt(u.updateTime))}</span></div>`;
    sb.innerHTML = `${esc(u.value)}${u.desc ? `<small>${esc(u.desc)}</small>` : ""}`;
    sbt.textContent = [u.place, u.recordDesc].filter(Boolean).join(" · ");
  }

  // ================= visibility (LTMV) =================
  function renderVis() {
    const el = $("#vis-body");
    $("#vis-src").innerHTML = badge("visibility_ltmv");
    const d = langData("visibility_ltmv");
    if (!d || !Array.isArray(d.data)) { el.innerHTML = `<p class="note">${esc(tt("no_data"))}</p>`; return; }
    let h = `<div class="table-wrap"><table class="data"><thead><tr><th>${esc(tt("th_station"))}</th><th>${esc(tt("th_vis"))}</th><th>${esc(tt("th_time"))}</th></tr></thead><tbody>`;
    d.data.forEach(r => {
      h += `<tr><td>${esc(r[1])}</td><td class="num">${esc(r[2])}</td><td class="nowrap mono">${esc(compactHkt(r[0]))}</td></tr>`;
    });
    el.innerHTML = h + "</tbody></table></div>";
  }

  // ================= lightning =================
  function lhlPeriod(s) {
    const m = /^(\d{12})-(\d{12})$/.exec(String(s || "").trim());
    if (!m) return s || "";
    const a = compactHkt(m[1]), b = compactHkt(m[2]);
    return a.slice(0, 10) === b.slice(0, 10) ? `${a.replace(" HKT", "")} – ${b.slice(11)}` : `${a.replace(" HKT", "")} – ${b}`;
  }
  function renderLightning() {
    const el = $("#lhl-body");
    $("#lhl-src").innerHTML = badge("lightning_lhl");
    let h = "";
    const d = langData("lightning_lhl");
    if (d && Array.isArray(d.data) && d.data.length) {
      h += `<div class="kv-line" style="margin-top:0">${esc(tt("lhl_period"))}: <span class="mono">${esc(lhlPeriod(d.data[0][0]))}</span></div>`;
      h += `<div class="table-wrap"><table class="data"><thead><tr><th>${esc(tt("th_type"))}</th><th>${esc(tt("th_region"))}</th><th>${esc(tt("th_count"))}</th></tr></thead><tbody>`;
      d.data.forEach(r => { h += `<tr><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td class="num">${esc(r[3])}</td></tr>`; });
      h += "</tbody></table></div>";
    } else {
      h += `<p class="note">${esc(tt("no_data"))}</p>`;
    }
    const r = langData("current_report_rhrread");
    const lt = r && r.lightning;
    h += `<div class="subhead-mini" style="margin-top:10px">${esc(tt("rhr_lightning"))}</div>`;
    if (lt && typeof lt === "object" && Array.isArray(lt.data) && lt.data.length) {
      h += `<ul class="brief">` + lt.data.map(x => `<li>${esc(x.place || "")}${x.occur ? ` — ${esc(tt("rhr_lightning_occur"))}` : ""}</li>`).join("") + `</ul>`;
      if (lt.startTime || lt.endTime) h += `<div class="kv-line"><span class="mono">${esc(isoHkt(lt.startTime))} – ${esc(isoHkt(lt.endTime))}</span></div>`;
    } else {
      h += `<p class="note">${esc(tt("rhr_lightning_none"))}</p>`;
    }
    h += `<p class="note">${esc(tt("lhl_note"))}</p>`;
    el.innerHTML = h;
  }

  // ================= district rainfall and regional temperature =================
  function renderDistrict() {
    const el = $("#district-body");
    $("#district-src").innerHTML = badge("current_report_rhrread");
    const r = langData("current_report_rhrread");
    if (!r) { el.innerHTML = `<p class="note">${esc(tt("no_data"))}</p>`; return; }
    const rain = (r.rainfall && r.rainfall.data) || [];
    const temp = (r.temperature && r.temperature.data) || [];
    const hasMin = rain.some(x => x.min != null && x.min !== "");
    let a = `<div class="subhead-mini">${esc(tt("rain_h"))}</div>`;
    if (r.rainfall && r.rainfall.startTime) a += `<div class="kv-line" style="margin-top:0">${esc(tt("rain_period"))}: <span class="mono">${esc(isoHkt(r.rainfall.startTime))} – ${esc(isoHkt(r.rainfall.endTime))}</span></div>`;
    a += `<div class="table-wrap"><table class="data"><thead><tr><th>${esc(tt("th_district"))}</th><th>${esc(tt("th_rain_max"))}</th>${hasMin ? `<th>${esc(tt("th_rain_min"))}</th>` : ""}</tr></thead><tbody>`;
    rain.forEach(x => {
      const maint = String(x.main || "").toUpperCase() === "TRUE" ? ` <span class="note">(${esc(tt("maint"))})</span>` : "";
      a += `<tr><td>${esc(x.place)}${maint}</td><td class="num">${esc(x.max)}</td>${hasMin ? `<td class="num">${esc(x.min == null ? "" : x.min)}</td>` : ""}</tr>`;
    });
    a += "</tbody></table></div>";
    let b = `<div class="subhead-mini">${esc(tt("temp_h"))}</div>`;
    if (r.temperature && r.temperature.recordTime) b += `<div class="kv-line" style="margin-top:0"><span class="mono">${esc(isoHkt(r.temperature.recordTime))}</span></div>`;
    b += `<div class="table-wrap"><table class="data"><thead><tr><th>${esc(tt("th_place"))}</th><th>${esc(tt("th_temp"))}</th></tr></thead><tbody>`;
    temp.forEach(x => { b += `<tr><td>${esc(x.place)}</td><td class="num">${esc(x.value)}</td></tr>`; });
    b += "</tbody></table></div>";
    const hum = (r.humidity && r.humidity.data) || [];
    if (hum.length) {
      b += `<div class="kv-line">${esc(tt("humidity_hq"))}: ` + hum.map(x => `<span class="mono">${esc(x.value)}%</span> (${esc(x.place)})`).join(tc() ? "、" : ", ") +
        (r.humidity.recordTime ? ` <span class="mono">${esc(isoHkt(r.humidity.recordTime))}</span>` : "") + `</div>`;
    }
    el.innerHTML = `<div class="two-tables"><div>${a}</div><div>${b}</div></div>`;
  }

  // ================= HKHI / WBGT =================
  function renderHeat() {
    const el = $("#heat-body");
    const a = P.heat_index_hkhi, b = P.wbgt;
    $("#heat-src").innerHTML = badge(a ? "heat_index_hkhi" : "wbgt");
    if (!a && !b) { el.innerHTML = `<p class="note">${esc(tt("no_data"))}</p>`; return; }
    const rows = {};
    const order = [];
    const add = (p, key) => {
      if (!p || !p.data) return;
      (p.data.latest || []).forEach(s => {
        const k = s.name_en;
        if (!rows[k]) { rows[k] = { name_en: s.name_en, name_tc: s.name_tc }; order.push(k); }
        rows[k][key] = s.value;
      });
    };
    add(a, "hkhi"); add(b, "wbgt");
    let h = `<div class="table-wrap"><table class="data"><thead><tr><th>${esc(tt("th_station"))}</th><th>${esc(tt("th_hkhi"))}</th><th>${esc(tt("th_wbgt"))}</th></tr></thead><tbody>`;
    order.forEach(k => {
      const s = rows[k];
      h += `<tr><td>${esc(tc() ? s.name_tc : s.name_en)}</td><td class="num">${esc(s.hkhi == null ? "—" : s.hkhi)}</td><td class="num">${esc(s.wbgt == null ? "—" : s.wbgt)}</td></tr>`;
    });
    h += "</tbody></table></div>";
    const times = [];
    if (a && a.data) times.push(`${tt("hkhi")}: ${a.data.latest_time_hkt}`);
    if (b && b.data) times.push(`${tt("wbgt")}: ${b.data.latest_time_hkt}`);
    h += `<div class="kv-line"><span class="mono">${esc(times.join(" · "))}</span></div><p class="note">${esc(tt("heat_note"))}</p>`;
    el.innerHTML = h;
  }

  // ================= RYES =================
  const RYES_ALIAS = { ReadingsMaxTemp: "MaxTemp", ReadingsMinTemp: "MinTemp" };
  function ryesCol(s) { return RYES_ALIAS[s] || s; }
  function ryesVal(f, k) {
    if (f[k] != null && f[k] !== "") return f[k];
    for (const a in RYES_ALIAS) if (RYES_ALIAS[a] === k && f[a] != null && f[a] !== "") return f[a];
    return null;
  }

  function renderRyes() {
    const el = $("#ryes-body");
    $("#ryes-src").innerHTML = badge("yesterday_ryes");
    const p = P.yesterday_ryes;
    if (!p || !p.data) { el.innerHTML = `<p class="note">${esc(tt("no_data"))}</p>`; return; }
    const d = p.data;
    const L = LANG;
    const order = d.station_order || Object.keys(d.stations || {});
    const cols = [];
    order.forEach(c => {
      const f = (d.stations[c] || {})[L] || (d.stations[c] || {}).en || {};
      // HKO uses "MaxTemp" for most stations and "ReadingsMaxTemp" for HKO/King's Park: same element, one column.
      RYES_SUFFIXES.forEach(s => { const k = ryesCol(s); if (s !== "LocationName" && f[s] != null && f[s] !== "" && !cols.includes(k)) cols.push(k); });
    });
    const g = (d.global || {})[L] || (d.global || {}).en || {};
    let h = `<div class="kv-line" style="margin-top:0">${esc(tt("ryes_date"))}: <span class="mono">${esc(ymd(g.ReportTimeInfoDate || d.date || ""))}</span>`;
    if (g.BulletinDate) {
      const bt = g.BulletinTime ? ` ${g.BulletinTime.slice(0, 2)}:${g.BulletinTime.slice(2, 4)}` : "";
      h += ` · ${esc(tt("ryes_bulletin"))}: <span class="mono">${esc(ymd(g.BulletinDate) + bt)} HKT</span>`;
    }
    h += `</div>`;
    h += `<div class="table-wrap"><table class="data"><thead><tr><th>${esc(tt("th_station"))}</th>` + cols.map(c => `<th>${esc(tt("ryes_fields")[c] || c)}</th>`).join("") + `</tr></thead><tbody>`;
    order.forEach(c => {
      const st = d.stations[c] || {};
      const f = st[L] || st.en || {};
      const fen = st.en || {};
      const nm = f.LocationName || (c === "HKO" ? (tc() ? "香港天文台" : "Hong Kong Observatory") : (fen.LocationName || c));
      h += `<tr><td class="nowrap">${esc(nm)} <span class="mono note">${esc(c)}</span></td>` + cols.map(k => { const v = ryesVal(f, k); return `<td class="num">${esc(v == null ? "" : v)}</td>`; }).join("") + `</tr>`;
    });
    h += "</tbody></table></div>";
    if (cols.includes("Microsieverts")) h += `<p class="note">${esc(tt("ryes_radiation_note"))}</p>`;
    ["HongKongDesc", "NoteDesc", "NoteDesc1", "NoteDesc2", "NoteDesc3"].forEach(k => { if (g[k]) h += `<p class="note">${esc(g[k])}</p>`; });
    el.innerHTML = h;
  }

  // ================= warnings =================
  function renderWarnings() {
    $("#warnsum-src").innerHTML = badge("warning_summary_warnsum");
    $("#warninfo-src").innerHTML = badge("warning_info");
    $("#swt-src").innerHTML = badge("special_tips_swt");
    const ws = langData("warning_summary_warnsum");
    const wi = langData("warning_info");
    const sw = langData("special_tips_swt");
    // summary
    let h = "";
    if (!P.warning_summary_warnsum) h = `<p class="note">${esc(tt("no_data"))}</p>`;
    else {
      const keys = Object.keys(ws || {});
      if (!keys.length) h = `<p class="empty-official">${esc(tt("no_warn"))}</p>`;
      else {
        h = keys.map(k => {
          const w = ws[k] || {};
          const meta = [];
          if (w.actionCode) meta.push(`${tt("action")}: ${tt("actions")[w.actionCode] || w.actionCode}`);
          if (w.issueTime) meta.push(`${tt("issued")}: ${isoHkt(w.issueTime)}`);
          if (w.expireTime) meta.push(`${tt("expires")}: ${isoHkt(w.expireTime)}`);
          if (w.updateTime) meta.push(`${tt("updated")}: ${isoHkt(w.updateTime)}`);
          return `<div class="warn-item"><div class="warn-item__h"><b>${esc(w.name || tt("warn_codes")[k] || k)}</b>${w.type ? `<span>${esc(w.type)}</span>` : ""}<span class="mono note">${esc(w.code || k)}</span></div><div class="kv-line"><span class="mono">${esc(meta.join(" · "))}</span></div></div>`;
        }).join("");
      }
    }
    $("#warnsum-body").innerHTML = h;
    // status bar short summary: use live warnsum if live
    const sbw = $("#sb-warn");
    if (sbw && P.warning_summary_warnsum && P.warning_summary_warnsum.mode === "live") {
      const keys = Object.keys(ws || {});
      sbw.textContent = keys.length ? keys.map(k => (ws[k] && ws[k].name) || tt("warn_codes")[k] || k).join(tc() ? "、" : "; ") : tt("no_warn");
    }
    // detailed
    h = "";
    if (!P.warning_info) h = `<p class="note">${esc(tt("no_data"))}</p>`;
    else {
      const det = (wi && Array.isArray(wi.details)) ? wi.details : [];
      if (!det.length) h = `<p class="empty-official">${esc(tt("no_warninfo"))}</p>`;
      else h = det.map(x => {
        const code = x.warningStatementCode || "";
        return `<div class="warn-item"><div class="warn-item__h"><b>${esc(tt("warn_codes")[code] || code)}</b>${x.subtype ? `<span class="mono note">${esc(x.subtype)}</span>` : ""}${x.updateTime ? `<span class="mono note">${esc(isoHkt(x.updateTime))}</span>` : ""}</div>` +
          (x.contents || []).map(c => `<p>${esc(c)}</p>`).join("") + `</div>`;
      }).join("");
    }
    $("#warninfo-body").innerHTML = h;
    // special tips
    h = "";
    if (!P.special_tips_swt) h = `<p class="note">${esc(tt("no_data"))}</p>`;
    else {
      const tips = (sw && Array.isArray(sw.swt)) ? sw.swt : [];
      if (!tips.length) h = `<p class="empty-official">${esc(tt("no_swt"))}</p>`;
      else h = tips.map(x => `<div class="warn-item">${x.updateTime ? `<div class="kv-line" style="margin-top:0"><span class="mono">${esc(isoHkt(x.updateTime))}</span></div>` : ""}<p>${esc(x.desc)}</p></div>`).join("");
    }
    $("#swt-body").innerHTML = h;
    const tag = $("#warn-tag");
    if (tag) tag.textContent = badgeText(["warning_summary_warnsum", "warning_info", "special_tips_swt"]);
  }
  function badgeText(keys) {
    const modes = keys.map(k => P[k] && P[k].mode).filter(Boolean);
    if (!modes.length) return "";
    const live = modes.filter(m => m === "live").length;
    return live === modes.length ? tt("live") : live ? `${tt("live")} ${live}/${modes.length}` : tt("snap");
  }

  // ================= local forecast =================
  function renderFlw() {
    const el = $("#flw-body");
    if (!el) return;
    $("#flw-src").innerHTML = badge("local_forecast_flw");
    const f = langData("local_forecast_flw");
    if (!f) { el.innerHTML = `<p class="note">${esc(tt("flw_none"))}</p>`; return; }
    let h = "";
    if (f.forecastPeriod) h += `<p class="fc-period">${esc(f.forecastPeriod)}${f.updateTime ? ` <span class="mono note">${esc(isoHkt(f.updateTime))}</span>` : ""}</p>`;
    h += `<div class="flw-grid"><div>`;
    if (f.generalSituation) h += `<h4>${esc(tt("flw_situation"))}</h4><p>${esc(f.generalSituation)}</p>`;
    if (f.forecastDesc) h += `<h4>${esc(tt("flw_forecast"))}</h4><p>${esc(f.forecastDesc)}</p>`;
    h += `</div><div>`;
    if (f.outlook) h += `<h4>${esc(tt("flw_outlook"))}</h4><p>${esc(f.outlook)}</p>`;
    if (f.tcInfo) h += `<h4>${esc(tt("flw_tc"))}</h4><p>${esc(f.tcInfo)}</p>`;
    if (f.fireDangerWarning) h += `<h4>${esc(tt("flw_fire"))}</h4><p>${esc(f.fireDangerWarning)}</p>`;
    h += `</div></div>`;
    el.innerHTML = h;
  }

  // ================= radar =================
  function radarRanges() {
    const p = P.radar;
    return (p && p.data && p.data.ranges) || [];
  }
  function renderRadarControls() {
    const rs = radarRanges();
    const seg = $("#radar-range");
    seg.innerHTML = rs.map(r => `<button type="button" data-range="${esc(r.id)}" aria-pressed="${r.id === radarSel.range}">${esc(tc() ? r.label_tc : r.label_en)}</button>`).join("");
    seg.querySelectorAll("button").forEach(b => b.addEventListener("click", () => { radarSel.range = b.dataset.range; radarSel.idx = null; renderRadar(); }));
  }
  function renderRadar() {
    renderRadarControls();
    const rs = radarRanges();
    const r = rs.find(x => x.id === radarSel.range) || rs[0];
    const img = $("#radar-img");
    const note = $("#radar-note");
    const p = P.radar;
    if (!r) { note.textContent = tt("radar_none"); img.removeAttribute("src"); return; }
    const frames = r.frames || [];
    if (radarSel.idx == null || radarSel.idx >= frames.length) radarSel.idx = frames.length - 1;
    const sel = $("#radar-frame");
    sel.innerHTML = frames.map((f, i) => `<option value="${i}">${esc((f.time_hkt || "").replace(" HKT", ""))}</option>`).reverse().join("");
    sel.value = String(radarSel.idx);
    const f = frames[radarSel.idx];
    if (f) {
      img.src = f.url;
      img.alt = `${tc() ? "天文台天氣雷達圖像" : "HKO weather radar image"} – ${tc() ? r.label_tc : r.label_en} – ${f.time_hkt}`;
    }
    const page = tc() ? r.page_tc : r.page_en;
    const list = (p && p.data && p.data.list_url) || "https://www.hko.gov.hk/wxinfo/radars/temp_json/nradar_img.json";
    note.innerHTML = `<a href="${esc(page)}">${esc(tt("radar_official"))}</a> · ${esc(tt("radar_snapshot"))}: <span class="mono">${esc((p && p.data && p.data.retrieved_hkt) || "")}</span><br>` +
      tt("radar_note").split("{list}").join(`<a href="${esc(list)}">${esc(list)}</a>`);
    $("#radar-tag").textContent = f ? f.time_hkt : "";
  }
  function radarStep(d) {
    const rs = radarRanges();
    const r = rs.find(x => x.id === radarSel.range) || rs[0];
    if (!r) return;
    const n = r.frames.length;
    radarSel.idx = ((radarSel.idx == null ? n - 1 : radarSel.idx) + d + n) % n;
    renderRadar();
  }
  function radarPlayToggle() {
    const btn = $("#radar-play");
    if (radarTimer) { clearInterval(radarTimer); radarTimer = null; btn.textContent = tt("radar_play"); return; }
    btn.textContent = tt("radar_pause");
    radarTimer = setInterval(() => radarStep(1), 700);
  }

  // ================= tides =================
  const TIDE_NAMES = {};
  function tideStations() {
    const p = P.tides;
    const order = (p && p.data && p.data.station_order) || [];
    return order.map(c => (p.data.stations || {})[c]).filter(Boolean);
  }
  function tideMonthData(code, ym) {
    const live = tideLive[`${code}|${ym}`];
    if (live) return Object.assign({ mode: "live" }, live);
    const p = P.tides;
    const st = p && p.data && p.data.stations && p.data.stations[code];
    const m = st && st.months && st.months[ym];
    if (m && (m.hhot || m.hlt)) return Object.assign({ mode: "snapshot" }, m);
    return null;
  }
  async function ensureTideLive(code, ym) {
    const k = `${code}|${ym}`;
    if (tideLive[k] || tideLive[k + "|failed"]) return;
    const [y, m] = ym.split("-").map(Number);
    try {
      const [hhot, hlt] = await Promise.all([
        getJson(`${OD}HHOT&rformat=json&station=${code}&year=${y}&month=${m}`),
        getJson(`${OD}HLT&rformat=json&station=${code}&year=${y}&month=${m}`)
      ]);
      if (!hhot || !Array.isArray(hhot.data) || !hhot.data.length) throw new Error("format");
      tideLive[k] = { hhot, hlt };
    } catch (e) { tideLive[k + "|failed"] = true; }
  }
  function monthOf(iso) { return iso.slice(0, 7); }
  function dayRows(md, kind, iso) {
    if (!md || !md[kind]) return [];
    const mm = iso.slice(5, 7), dd = iso.slice(8, 10);
    return md[kind].data.filter(r => String(r[0]).padStart(2, "0") === mm && String(r[1]).padStart(2, "0") === dd);
  }
  // hourly points: column "HH" (01..24) -> time HH:00 on that day (24 -> next day 00:00)
  function hourlyPoints(md, iso) {
    const rows = dayRows(md, "hhot", iso);
    if (!rows.length) return [];
    const fields = md.hhot.fields || [];
    const r = rows[0];
    const pts = [];
    for (let i = 2; i < fields.length; i++) {
      const hh = parseInt(fields[i], 10);
      if (!Number.isFinite(hh)) continue;
      const v = r[i] === "" || r[i] == null ? null : Number(r[i]);
      const x = hh === 24 ? `${addDays(iso, 1)} 00:00` : `${iso} ${String(hh).padStart(2, "0")}:00`;
      pts.push([x, Number.isFinite(v) ? v : null]);
    }
    return pts;
  }
  function hlPoints(md, iso) {
    const rows = dayRows(md, "hlt", iso);
    if (!rows.length) return [];
    const r = rows[0];
    const out = [];
    for (let i = 2; i + 1 < r.length; i += 2) {
      const t = String(r[i] || "").trim(), hgt = String(r[i + 1] || "").trim();
      if (!t || !hgt) continue;
      const hhmm = t.padStart(4, "0");
      out.push({ x: `${iso} ${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`, time: `${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`, h: Number(hgt), date: iso });
    }
    // classify high/low by neighbouring turning points (across day boundary if needed)
    return out;
  }
  function classifyHL(list) {
    for (let i = 0; i < list.length; i++) {
      const prev = list[i - 1], next = list[i + 1];
      const ref = prev ? prev.h : next ? next.h : null;
      if (ref == null) { list[i].kind = ""; continue; }
      list[i].kind = list[i].h >= ref ? "high" : "low";
    }
    return list;
  }
  async function renderTides() {
    const stSel = $("#tide-station"), dSel = $("#tide-date");
    const sts = tideStations();
    if (!stSel.options.length && sts.length) {
      stSel.innerHTML = sts.map(s => `<option value="${esc(s.code)}">${esc(s.code)} · ${esc(tc() ? s.name_tc : s.name_en)}</option>`).join("");
    } else if (sts.length) {
      [...stSel.options].forEach(o => { const s = sts.find(x => x.code === o.value); if (s) o.textContent = `${s.code} · ${tc() ? s.name_tc : s.name_en}`; });
    }
    stSel.value = tideSel.station;
    // dates: snapshot months + live months
    const months = new Set(((P.tides && P.tides.data && P.tides.data.months) || []));
    Object.keys(tideLive).forEach(k => { if (!k.endsWith("|failed")) months.add(k.split("|")[1]); });
    const dates = [];
    [...months].sort().forEach(ym => {
      const [y, m] = ym.split("-").map(Number);
      const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
      for (let d = 1; d <= n; d++) dates.push(`${ym}-${String(d).padStart(2, "0")}`);
    });
    if (!tideSel.date) tideSel.date = dates.includes(hktToday()) ? hktToday() : (dates[0] || hktToday());
    dSel.innerHTML = dates.map(d => `<option value="${d}">${d}</option>`).join("");
    dSel.value = tideSel.date;

    const code = tideSel.station;
    const days = tideSel.three ? [tideSel.date, addDays(tideSel.date, 1), addDays(tideSel.date, 2)] : [tideSel.date];
    await Promise.all([...new Set(days.map(monthOf))].map(ym => ensureTideLive(code, ym)));
    if (code !== tideSel.station) return; // selection changed meanwhile
    const hourly = [], hl = [];
    const modes = new Set();
    days.forEach(d => {
      const md = tideMonthData(code, monthOf(d));
      if (!md) return;
      modes.add(md.mode);
      hourly.push(...hourlyPoints(md, d));
      hl.push(...hlPoints(md, d));
    });
    // include one turning point before/after for classification
    classifyHL(hl);
    const plot = $("#chart-tide");
    const note = $("#tide-note");
    const st = sts.find(s => s.code === code);
    const stName = st ? (tc() ? st.name_tc : st.name_en) : code;
    if (!hourly.length) {
      plot.innerHTML = "";
      $("#tide-table").innerHTML = "";
      note.textContent = tt("tide_none");
      return;
    }
    const vals = hourly.map(p => p[1]).concat(hl.map(p => p.h)).filter(v => v != null && Number.isFinite(v));
    const ymin = Math.floor((Math.min(...vals) - 0.2) * 2) / 2, ymax = Math.ceil((Math.max(...vals) + 0.2) * 2) / 2;
    const x0 = `${days[0]} 00:00`, x1 = `${addDays(days[days.length - 1], 1)} 00:00`;
    const ticks = [];
    days.forEach(d => { for (let h = 0; h < 24; h += days.length > 1 ? 6 : 3) ticks.push(`${d} ${String(h).padStart(2, "0")}:00`); });
    const cs = getComputedStyle(document.documentElement);
    const cv = (k, fb) => cs.getPropertyValue(k).trim() || fb;
    const colLine = cv("--accent", "#0284c7"), colHi = cv("--warn", "#d97706"), colLo = cv("--cold", "#2563eb"), colNow = cv("--alert", "#dc2626"), colBg = cv("--surface", "#ffffff");
    const series = [
      { type: "line", data: hourly, color: colLine, width: 2, tips: hourly.map(p => `${p[0]} HKT: ${p[1] == null ? "—" : p[1].toFixed(2)} m`) }
    ];
    const highs = hl.filter(p => p.kind === "high"), lows = hl.filter(p => p.kind === "low");
    series.push({ type: "points", data: highs.map(p => [p.x, p.h]), color: colHi, r: 5, stroke: colBg, tips: highs.map(p => `${p.x} HKT · ${tt("tide_high")}: ${p.h.toFixed(2)} m`) });
    series.push({ type: "points", data: lows.map(p => [p.x, p.h]), color: colLo, r: 5, stroke: colBg, tips: lows.map(p => `${p.x} HKT · ${tt("tide_low")}: ${p.h.toFixed(2)} m`) });
    const now = hktNow();
    if (now >= x0 && now <= x1) series.push({ type: "vline", x: now, color: colNow, dash: "dashed", label: tt("tide_now") });
    Charts.draw(plot, {
      x: { type: "time", min: x0, max: x1, ticks, format: s => { const t = String(s).slice(11, 16); return days.length > 1 && t === "00:00" ? String(s).slice(5, 10) : t; }, label: tc() ? "香港時間" : "HKT" },
      y: { min: ymin, max: ymax, label: tt("tide_axis") },
      series, ariaLabel: `${tt("tides_h")} ${stName}`
    });
    const lg = legendFor(plot);
    Charts.legend(lg, [
      { label: tt("tide_hourly"), color: colLine },
      { label: tt("tide_high"), color: colHi, kind: "dot" },
      { label: tt("tide_low"), color: colLo, kind: "dot" }
    ]);
    // table
    let h = `<thead><tr><th>${esc(tt("th_date"))}</th><th>${esc(tt("th_tide_time"))}</th><th>${esc(tt("th_tide_height"))}</th><th>${esc(tt("th_tide_kind"))}</th></tr></thead><tbody>`;
    hl.forEach(p => {
      h += `<tr><td class="nowrap">${esc(p.date)}</td><td class="mono">${esc(p.time)}</td><td class="num">${esc(p.h.toFixed(2))}</td><td>${esc(p.kind === "high" ? tt("tide_high") : p.kind === "low" ? tt("tide_low") : "")}</td></tr>`;
    });
    $("#tide-table").innerHTML = h + "</tbody>";
    const modeTxt = modes.has("live") && !modes.has("snapshot") ? tt("tide_src_live") : modes.has("live") ? `${tt("tide_src_live")} / ${tt("tide_src_snap")}` : tt("tide_src_snap");
    note.innerHTML = `${esc(code)} ${esc(stName)} · ${esc(modeTxt)} · ${tc() ? "天文台官方天文潮汐預測" : "Official HKO astronomical tide prediction"}<br>${esc(tt("tide_kind_note"))}`;
    $("#tides-tag").textContent = modeTxt;
  }
  function legendFor(plot) {
    let lg = plot.parentNode.querySelector(".legend");
    if (!lg) { lg = document.createElement("div"); lg.className = "legend"; plot.parentNode.insertBefore(lg, plot.nextSibling); }
    return lg;
  }

  // ================= render =================
  function renderAll() {
    renderUV();
    renderVis();
    renderLightning();
    renderDistrict();
    renderHeat();
    renderRyes();
    renderWarnings();
    renderFlw();
    renderRadar();
    renderTides();
    const tag = $("#obs-tag");
    if (tag) tag.textContent = badgeText(["current_report_rhrread", "visibility_ltmv", "lightning_lhl", "yesterday_ryes"]);
    appendSourceRows();
  }
  function appendSourceRows() {
    const tb = document.querySelector("#sources-table tbody");
    if (!tb) return;
    const rows = window.HKObsSources();
    // rows already present (e.g. written by the automatic update) are skipped inside HKObsSources
    const present = new Set([...tb.querySelectorAll("tr")].map(r => r.dataset.obsSrc || (r.cells[0] ? r.cells[0].textContent.trim() : "")));
    rows.forEach(s => {
      if (present.has(s.url)) return;
      const tr = document.createElement("tr");
      tr.dataset.obsSrc = s.url;
      tr.innerHTML = `<td><a href="${esc(s.url)}">${esc(s.url)}</a></td><td>${esc(tc() ? s.content_tc : s.content_en)}</td><td class="nowrap">${esc(s.retrieved_hkt)}</td>`;
      tb.appendChild(tr);
    });
    // update language of rows already appended
    [...tb.querySelectorAll("tr[data-obs-src]")].forEach(tr => {
      const s = rows.find(x => x.url === tr.dataset.obsSrc);
      if (s) tr.children[1].textContent = tc() ? s.content_tc : s.content_en;
    });
  }


  // Sources-table rows for the new observation products. Used only when the automatic update has not yet
  // written these rows into data/history_forecast.json (it does so on its next run, with the obs_* labels).
  const SRC_LABELS = {
    current_report_rhrread: ["Current Weather Report: UV index, district rainfall, regional temperatures, lightning occurrence (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "本港地區天氣報告：紫外線指數、分區雨量、各區氣溫、閃電（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"],
    local_forecast_flw: ["Local Weather Forecast (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "本港地區天氣預報（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"],
    warning_summary_warnsum: ["Weather Warning Summary (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "天氣警告一覽（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"],
    warning_info: ["Detailed Weather Warning Information (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "詳細天氣警告資訊（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"],
    special_tips_swt: ["Special Weather Tips (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "特別天氣提示（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"],
    visibility_ltmv: ["Latest 10-minute mean visibility (LTMV; English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "最新十分鐘平均能見度（LTMV；英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"],
    lightning_lhl: ["Cloud-to-ground and cloud-to-cloud lightning counts by region (LHL; English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "各區雲對地及雲間閃電次數（LHL；英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"],
    yesterday_ryes: ["Yesterday's Weather and Radiation Level Report (RYES), per station, including environmental gamma radiation dose rate (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "昨日天氣及輻射水平報告（RYES），各氣象站，包括環境伽瑪輻射劑量率（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"],
    heat_index_hkhi: ["Hong Kong Heat Index: 10 most recent 10-minute means (CSV, English and Traditional Chinese); snapshot (no cross-origin access)", "香港暑熱指數：最近十個十分鐘平均（CSV，英文及繁體中文）；快照（不支援跨網域讀取）"],
    wbgt: ["Wet Bulb Globe Temperature: 10 most recent 60-minute means (CSV, English and Traditional Chinese); snapshot (no cross-origin access)", "濕球黑球溫度：最近十個六十分鐘平均（CSV，英文及繁體中文）；快照（不支援跨網域讀取）"],
    tides: ["Hourly heights of astronomical tides (HHOT) and times and heights of astronomical high and low tides (HLT), 14 tide stations, current and next month; loaded live in the browser, snapshot as fallback", "每小時天文潮汐高度（HHOT）及天文漲潮和退潮的時間和高度（HLT），14 個潮汐站，本月及下月；瀏覽器直接讀取最新數據，快照作後備"],
    radar: ["HKO radar image list used by the official radar pages (official radar image URLs with HKT frame times; images are hotlinked from HKO, not stored)", "天文台雷達圖像頁面所用的雷達圖像清單（官方雷達圖像網址及香港時間；圖像直接由天文台載入，本站不儲存）"]
  };
  const SRC_URLS = {
    current_report_rhrread: `${WX}rhrread&lang=en`,
    local_forecast_flw: `${WX}flw&lang=en`,
    warning_summary_warnsum: `${WX}warnsum&lang=en`,
    warning_info: `${WX}warningInfo&lang=en`,
    special_tips_swt: `${WX}swt&lang=en`,
    visibility_ltmv: `${OD}LTMV&lang=en&rformat=json`,
    lightning_lhl: `${OD}LHL&lang=en&rformat=json`,
    yesterday_ryes: `${OD}RYES&station=KP&lang=en&date={YYYYMMDD}`,
    heat_index_hkhi: "https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/recent10_10min_hkhi.csv",
    wbgt: "https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/recent10_60min_wbgt.csv",
    tides: `${OD}HHOT&rformat=json&station=QUB&year={YYYY}`,
    radar: "https://www.hko.gov.hk/wxinfo/radars/temp_json/nradar_img.json"
  };
  const SRC_MATCH = {
    current_report_rhrread: "dataType=rhrread", local_forecast_flw: "dataType=flw", warning_summary_warnsum: "dataType=warnsum",
    warning_info: "dataType=warningInfo", special_tips_swt: "dataType=swt", visibility_ltmv: "dataType=LTMV", lightning_lhl: "dataType=LHL",
    yesterday_ryes: "dataType=RYES", heat_index_hkhi: "recent10_10min_hkhi", wbgt: "recent10_60min_wbgt", tides: "dataType=HHOT", radar: "nradar_img.json"
  };
  window.HKObsSources = function () {
    if (!SNAP || !SNAP.products) return [];
    const existing = [...document.querySelectorAll("#sources-table td a")].map(a => a.getAttribute("href") || "");
    const rows = [];
    Object.keys(SRC_LABELS).forEach(k => {
      const prod = SNAP.products[k];
      if (!prod) return;
      // already listed by the automatic update (history_forecast.json sources), but not rows this script appended
    // The automatic update writes these rows with the text "(... snapshot as fallback)" / "（...快照...）".
    // Older rows for rhrread / warnsum (briefing) do not carry that marker and do not suppress the new rows.
    const listed = [...document.querySelectorAll("#sources-table tbody tr")].some(tr => !tr.dataset.obsSrc &&
      [...tr.querySelectorAll("a")].some(a => (a.getAttribute("href") || "").includes(SRC_MATCH[k])) && /snapshot as fallback|快照/.test(tr.innerText));
    if (listed) return;
      const lab = SRC_LABELS[k];
      const fail_en = prod.snapshot_kept_from_previous ? " [update failed, previous snapshot kept]" : "";
      const fail_tc = prod.snapshot_kept_from_previous ? "［更新失敗，保留先前快照］" : "";
      rows.push({ url: SRC_URLS[k], content_en: lab[0] + fail_en, content_tc: lab[1] + fail_tc, retrieved_hkt: prod.retrieved_hkt || "" });
    });
    return rows;
  };

  document.addEventListener("DOMContentLoaded", () => {
    new MutationObserver(() => {
      const l = document.documentElement.lang === "en" ? "en" : "tc";
      if (l === LANG) return;
      LANG = l;
      renderAll();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });

    $("#radar-frame").addEventListener("change", e => { radarSel.idx = Number(e.target.value); renderRadar(); });
    $("#radar-prev").addEventListener("click", () => radarStep(-1));
    $("#radar-next").addEventListener("click", () => radarStep(1));
    $("#radar-play").addEventListener("click", radarPlayToggle);
    $("#radar-img").addEventListener("error", () => { $("#radar-note").insertAdjacentHTML("afterbegin", `<b>${esc(tt("radar_img_fail"))}</b> `); });
    $("#tide-station").addEventListener("change", e => { tideSel.station = e.target.value; renderTides(); });
    $("#tide-date").addEventListener("change", e => { tideSel.date = e.target.value; renderTides(); });
    $("#tide-3day").addEventListener("change", e => { tideSel.three = e.target.checked; renderTides(); });
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { renderTides(); }, 200); });
    window.addEventListener("hk-theme-change", () => { renderTides(); });

    fetch("data/observations.json", { cache: "no-cache" })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(j => {
        SNAP = j;
        const prods = j.products || {};
        Object.keys(prods).forEach(k => {
          P[k] = { data: prods[k], mode: "snapshot", retrieved_hkt: prods[k].retrieved_hkt || "", kept: !!prods[k].snapshot_kept_from_previous };
        });
      })
      .catch(() => {})
      .then(() => {
        LANG = document.documentElement.lang === "en" ? "en" : "tc";
        renderAll();
        refreshLive();
        ryesLiveIfStale();
        setInterval(refreshLive, REFRESH_MS);
      });
  });
})();
