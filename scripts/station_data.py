#!/usr/bin/env python3
"""Station-level data for the Hong Kong weather map (official HKO products only).

Builds, under data/:
  stations.json                 station catalogue (names in English and Traditional Chinese, official
                                coordinates, station type), latest station observations, and a summary of
                                the climate series available for each station.
  stations/climate/<CODE>.json  climate series for one station: yearly, monthly and recent daily values
                                from the HKO Climate Information Service "Automatic Weather Observations".
  stations/manifest.json        sources, retrieval times (HKT) and coverage.

Sources (official only):
  - HKO Information of Weather Station (coordinates, bilingual names, elements measured)
        https://www.hko.gov.hk/en/cis/stn.htm , https://www.hko.gov.hk/tc/cis/stn.htm
  - HKO Automatic Weather Observations: station list and coverage
        https://www.hko.gov.hk/cis/aws/aws.xml , https://www.hko.gov.hk/cis/aws/awsInfo_uc.xml
  - Yearly / monthly / daily extracts per station
        https://www.hko.gov.hk/cis/aws/yearlyExtract/yearlyExtract_<STN>.xml
        https://www.hko.gov.hk/cis/aws/monthlyExtract/monthlyExtract_<STN>.xml
        https://www.hko.gov.hk/cis/aws/dailyExtract/dailyExtract_<STN>_<YYYY>.xml
  - Daily data for single element per station (day rows x month columns), used for stations that have
    no yearly/monthly extract (rainfall-only and wind-only stations) and for November/December daily values
        https://www.hko.gov.hk/cis/aws/individual_day/daily_<STN>_<YYYY>.xml
  - Latest station readings (regional weather)
        https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_1min_temperature.csv
        https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_1min_humidity.csv
        https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_10min_wind.csv
        https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_1min_pressure.csv
        https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_since_midnight_maxmin.csv
        https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_10min_visibility.csv
        https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_1min_solar.csv
        https://www.hko.gov.hk/wxinfo/awsgis/latestReadings_AWS1_v2.txt
  - Rainfall in the past hour from automatic weather stations (English and Traditional Chinese)
        https://data.weather.gov.hk/weatherAPI/opendata/hourlyRainfall.php?lang=en|tc
  - Spatial data for that rainfall dataset (station coordinates), HKO dataset on the CSDI geoportal
        https://portal.csdi.gov.hk/server/services/common/hko_rcd_1666097185091_14408/MapServer/WFSServer?...

Rules: only values published by HKO are written. Monthly/annual totals computed from HKO daily values
are marked "computed_from_daily": true. A failed fetch keeps the previous data and is recorded as failed.
"""
import calendar
import csv
import datetime
import html
import io
import json
import os
import re
import time
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor

SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(SITE, "data")
STN_DIR = os.path.join(DATA, "stations")
CLIM_DIR = os.path.join(STN_DIR, "climate")
HKT = datetime.timezone(datetime.timedelta(hours=8))
UA = {"User-Agent": "hk-weather-simple-updater/1.1 (static GitHub Pages site)"}

RW = "https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/"
URL = {
    "stn_en": "https://www.hko.gov.hk/en/cis/stn.htm",
    "stn_tc": "https://www.hko.gov.hk/tc/cis/stn.htm",
    "aws_list": "https://www.hko.gov.hk/cis/aws/aws.xml",
    "aws_names": "https://www.hko.gov.hk/cis/aws/awsInfo_uc.xml",
    "yearly": "https://www.hko.gov.hk/cis/aws/yearlyExtract/yearlyExtract_{s}.xml",
    "monthly": "https://www.hko.gov.hk/cis/aws/monthlyExtract/monthlyExtract_{s}.xml",
    "daily_extract": "https://www.hko.gov.hk/cis/aws/dailyExtract/dailyExtract_{s}_{y}.xml",
    "individual_day": "https://www.hko.gov.hk/cis/aws/individual_day/daily_{s}_{y}.xml",
    "cur_temp": RW + "latest_1min_temperature.csv",
    "cur_rh": RW + "latest_1min_humidity.csv",
    "cur_wind": RW + "latest_10min_wind.csv",
    "cur_pressure": RW + "latest_1min_pressure.csv",
    "cur_maxmin": RW + "latest_since_midnight_maxmin.csv",
    "cur_visibility": RW + "latest_10min_visibility.csv",
    "cur_solar": RW + "latest_1min_solar.csv",
    "cur_aws1": "https://www.hko.gov.hk/wxinfo/awsgis/latestReadings_AWS1_v2.txt",
    "hourly_rain": "https://data.weather.gov.hk/weatherAPI/opendata/hourlyRainfall.php?lang={lang}",
    "rain_spatial": ("https://portal.csdi.gov.hk/server/services/common/hko_rcd_1666097185091_14408/"
                     "MapServer/WFSServer?service=wfs&request=GetFeature&typenames=csdi:hourlyRainfall&outputFormat=geojson"),
}

status = {"products": {}, "errors": []}


def hkt_str(dt=None):
    return (dt or datetime.datetime.now(HKT)).strftime("%Y-%m-%d %H:%M HKT")


class NotFound(RuntimeError):
    pass


def fetch(url, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                if r.status != 200:
                    raise RuntimeError(f"HTTP {r.status}")
                return r.read().decode("utf-8-sig")
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise NotFound(f"HTTP 404: {url}")   # the product does not exist for this station; do not retry
            last = e
            time.sleep(1 + i)
        except Exception as e:  # noqa
            last = e
            time.sleep(1 + i)
    raise RuntimeError(f"fetch failed: {url}: {last}")


def fetch_json(url):
    txt = fetch(url)
    if not txt.lstrip().startswith(("{", "[")):
        raise RuntimeError(f"not JSON (HKO returned a page): {url}")
    return json.loads(txt)


def record(product, ok, url, detail=""):
    status["products"][product] = {"ok": ok, "url": url, "retrieved_hkt": hkt_str(), "detail": detail}
    if not ok:
        status["errors"].append(f"{product}: {detail}")


def write_json(path, obj, compact=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        if compact:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


# ------------------------------------------------------------------ values
def parse_val(v, numeric=True):
    """Return (value, flag). flag: '' | 'incomplete' | 'trace' | 'unavailable'.
    Missing markers (***, ---, N/A, M, blank) -> (None, 'unavailable')."""
    s = ("" if v is None else str(v)).strip()
    flag = ""
    if s.endswith("#"):
        flag = "incomplete"
        s = s[:-1].strip()
    if s in ("", "***", "---", "N/A", "M"):
        return None, "unavailable"
    if s.lower() == "trace":
        return 0.0 if numeric else "Trace", "trace"
    if not numeric:
        return s, flag
    try:
        x = float(s)
    except ValueError:
        return s, flag
    if x.is_integer() and "." not in s:
        x = int(x)
    return x, flag


def dms_to_decimal(s):
    m = re.match(r"\s*(\d+)°\s*(\d+)'\s*([\d.]*)\"?", s or "")
    if not m:
        return None
    d = int(m.group(1)); mi = int(m.group(2)); se = float(m.group(3) or 0)
    return round(d + mi / 60 + se / 3600, 6)


# ------------------------------------------------------------------ station catalogue
ELEMENT_KEYS = ["wind", "temp", "wet_bulb", "dew_point", "rh", "pressure", "rainfall", "cloud",
                "sunshine", "solar", "visibility", "heat_index"]
KIND_EN = {"manned": "Manned weather station", "aws": "Automatic weather station", "buoy": "Automatic weather buoy",
           "wind": "Automatic wind station", "rainfall": "Automatic rainfall station"}
KIND_TC = {"manned": "有觀測員的氣象站", "aws": "自動氣象站", "buoy": "自動氣象浮標",
           "wind": "自動風速站", "rainfall": "自動雨量站"}


def _table_rows(page):
    out = []
    for ti, tb in enumerate(re.findall(r"<table.*?</table>", page, re.S)):
        for r in re.findall(r"<tr.*?</tr>", tb, re.S):
            cells = []
            for c in re.findall(r"<t[hd]([^>]*)>(.*?)</t[hd]>", r, re.S):
                txt = html.unescape(re.sub(r"<[^>]+>", "\n", re.sub(r"<br\s*/?>", "\n", c[1])))
                cells.append([x.strip() for x in txt.split("\n") if x.strip()])
            out.append((ti, cells))
    return out


def parse_station_info(page_en, page_tc):
    """Parse HKO 'Information of Weather Station' tables (English and Chinese pages)."""
    kinds = {1: "manned", 2: "aws", 3: "buoy", 4: "wind", 5: "rainfall", 6: "tide", 7: "terminated"}
    en = _table_rows(page_en)
    tc = _table_rows(page_tc)
    res = []
    for (ti, a), (tj, b) in zip(en, tc):
        if ti == 0 or len(a) < 4 or ti not in kinds:
            continue
        code = None
        for x in a[0]:
            m = re.fullmatch(r"\(([A-Z0-9]{2,3})\)", x)
            if m:
                code = m.group(1)
        if not code:
            continue

        def name(parts):
            return " ".join(x for x in parts if not re.fullmatch(r"\([A-Z0-9]{2,3}\)", x)
                            and not re.search(r"\d\d/\d\d/\d{4}", x))
        dates = " ".join(x for x in a[0] if re.search(r"\d\d/\d\d/\d{4}", x)).strip("()")
        ticks = [any("✔" in y for y in c) for c in a[4:]]
        elements = [ELEMENT_KEYS[i] for i, t in enumerate(ticks) if t and i < len(ELEMENT_KEYS)]
        lat_dms = a[1][0] if a[1] else ""
        lon_dms = a[2][0] if a[2] else ""
        res.append({
            "code": code, "kind": kinds[ti],
            "name_en": name(a[0]), "name_tc": name(b[0]),
            "operation": dates,
            "lat_dms": lat_dms, "lon_dms": lon_dms,
            "lat": dms_to_decimal(lat_dms), "lon": dms_to_decimal(lon_dms),
            "elevation_m": (a[3][0] if len(a) > 3 and a[3] else ""),
            "elements_measured": elements,
        })
    return res


# Names used in the latest regional readings -> HKO station code (same station, different published name).
CURRENT_NAME_TO_CODE = {
    "HK Observatory": "HKO", "Hong Kong Observatory": "HKO", "香港天文台": "HKO",
    "Chek Lap Kok": "HKA", "赤鱲角": "HKA",
    "HK Park": "HKP",
    "Tsing Yi": "TY1", "青衣": "TY1",
    "Tai Po": "YCT", "大埔": "YCT",
    "Pak Tam Chung": "TYW",
    "Tuen Mun": "TU1", "屯門": "TU1",
    "Star Ferry": "SF", "天星碼頭": "SF",
    "Tap Mun": "TME", "塔門": "TME",          # Tap Mun wind station replaced by Tap Mun East on 6 Jul 2017 (HKO remark)
    "Central": "CP1",                         # visibility "Central" = Central Pier (HKO regional portal config)
    "Hong Kong Sea School": "HSS",
    "Sai Wan Ho": "SWH",
    "Tsuen Wan Ho Koon": "TWN", "荃灣可觀": "TWN",   # station-information page names TWN "Tsuen Wan" (2006-04)
}
# Station-information-page code -> climate-data code, where they differ.
INFO_TO_CLIMATE = {"SHL": "HUD"}

# Extra stations that appear in the latest readings but are not in the station-information tables.
# Coordinates: HKO spatial dataset for "Rainfall in the past hour" on CSDI (hourly rainfall stations),
# or the HKO regional weather portal station configuration (visibility / wind stations).
EXTRA_STATIONS = {
    "N12": {"name_en": "Shui Pin Wai", "name_tc": "水邊圍", "kind": "rainfall_hourly"},
    "RF005": {"name_en": "Tai Po Market", "name_tc": "大埔墟", "kind": "rainfall_hourly"},
    "RF021": {"name_en": "Cheung Ching", "name_tc": "長青", "kind": "rainfall_hourly"},
    "K02": {"name_en": "Broadcast Drive", "name_tc": "廣播道", "kind": "rainfall_hourly"},
    "K09": {"name_en": "San Po Kong", "name_tc": "新蒲崗", "kind": "rainfall_hourly"},
    "H17": {"name_en": "Magazine Gap", "name_tc": "馬己仙峽", "kind": "rainfall_hourly"},
}
EXTRA_BY_NAME = {v["name_en"]: k for k, v in EXTRA_STATIONS.items()}


def build_catalogue(prev):
    """Return list of station dicts with official coordinates and bilingual names."""
    stations = []
    try:
        info = parse_station_info(fetch(URL["stn_en"]), fetch(URL["stn_tc"]))
        record("station_information", True, URL["stn_en"], f"{len(info)} station rows")
    except Exception as e:
        record("station_information", False, URL["stn_en"], str(e))
        info = None
    if info is None:
        return (prev or {}).get("stations_catalogue")
    try:
        cov = {x["code"]: x for x in fetch_json(URL["aws_list"])["aws"]}
        record("aws_climate_station_list", True, URL["aws_list"], f"{len(cov)} stations")
    except Exception as e:
        record("aws_climate_station_list", False, URL["aws_list"], str(e))
        cov = {}
    for r in info:
        if r["kind"] in ("tide", "terminated"):
            continue
        code = INFO_TO_CLIMATE.get(r["code"], r["code"])
        st = dict(r)
        st["info_code"] = r["code"]
        st["code"] = code
        st["coord_source"] = URL["stn_en"]
        c = cov.get(code)
        if c:
            st["climate_coverage"] = f"{c['startYear']}-{c['startMonth']:02d} to {c['endYear']}-{c['endMonth']:02d}"
            st["climate_start_year"] = c["startYear"]
            st["climate_end"] = f"{c['endYear']}-{c['endMonth']:02d}"
        stations.append(st)
    # footnote remarks on the station-information page (*, **, ***)
    remarks = {1: ("Owing to operational needs, Kai Tak Runway Park automatic weather station was slightly relocated within the same site on 22 April 2022.",
                   "啟德跑道公園自動氣象站因應業務運作需要於2022年4月22日在原址稍微移動至鄰近位置。"),
               2: ("The Tai Po AWS was relocated from Tai Po Conservation Studies Centre to Tai Po Yuen Chau Tsai Park on 1 April 2022. On the same day, the AWS name “Tai Po” was renamed to “Tai Po (Yuen Chau Tsai Park)” and the past data of “Tai Po” AWS can be found at the “Tai Po (Conservation Studies Centre)” in the table “Terminated Weather/Tide Station”.",
                   "大埔自動氣象站於2022年4月1日由大埔自然環境保護研究中心遷往大埔元洲仔公園。同日，「大埔」自動氣象站改名為「大埔 (元洲仔公園)」，而「大埔」自動氣象站過往的數據可於「已停用的氣象站/潮汐測量站」表格內的「大埔 (自然環境保護研究中心)」查閱。"),
               3: ("The automatic wind station at Tap Mun East started operation on 6 July 2017, and replaced the automatic wind station at Tap Mun on the same day.",
                   "塔門東自動測風站於2017年7月6日開始運作，並於同日起取代塔門自動測風站。")}
    for st in stations:
        m = re.search(r"(\*+)$", st.get("name_en", ""))
        if m:
            n = len(m.group(1))
            st["name_en"] = st["name_en"].rstrip("*").strip()
            st["name_tc"] = st["name_tc"].rstrip("*").strip()
            if n in remarks:
                st["remark_en"], st["remark_tc"] = remarks[n]

    # extra current-only rainfall stations: coordinates from HKO spatial data on CSDI
    try:
        sp = fetch_json(URL["rain_spatial"])
        byname = {f["properties"]["automaticWeatherStation_en"].replace("’", "'"): f for f in sp["features"]}
        record("rainfall_station_locations_spatial", True, URL["rain_spatial"], f"{len(sp['features'])} rainfall stations")
    except Exception as e:
        record("rainfall_station_locations_spatial", False, URL["rain_spatial"], str(e))
        byname = {}
    prev_by_code = {s["code"]: s for s in (prev or {}).get("stations", [])}
    for code, meta in EXTRA_STATIONS.items():
        f = byname.get(meta["name_en"])
        st = {"code": code, "kind": meta["kind"], "name_en": meta["name_en"], "name_tc": meta["name_tc"],
              "operation": "", "elevation_m": "", "elements_measured": ["rainfall"]}
        if f:
            lon, lat = f["geometry"]["coordinates"][:2]
            st.update({"lat": round(lat, 6), "lon": round(lon, 6), "coord_source": URL["rain_spatial"]})
        elif code in prev_by_code and prev_by_code[code].get("lat") is not None:
            st.update({"lat": prev_by_code[code]["lat"], "lon": prev_by_code[code]["lon"],
                       "coord_source": prev_by_code[code].get("coord_source", "")})
        stations.append(st)
    # visibility / wind stations from the regional portal configuration (official HKO page script)
    portal_url = "https://www.hko.gov.hk/en/wxinfo/awsgis/files/irwip-station-config-aws.js"
    try:
        cfg = fetch(portal_url)
        for key, code, nen, ntc, kind in (("swh", "SWH", "Sai Wan Ho", "西灣河", "visibility"),
                                          ("hss", "HSS", "Hong Kong Sea School", "香港航海學校", "wind")):
            i = cfg.find(f'stationConfigAWS["{key}"]')
            seg = cfg[i:i + 2500] if i >= 0 else ""
            m = re.search(r'latitude:\s*"([\d.]+)",\s*longitude:\s*"([\d.]+)"', seg)
            ne = re.search(r'name_EN:\s*"([^"]*)"', seg)
            nt = re.search(r'name_TC:\s*"([^"]*)"', seg)
            sub = re.search(r'subtitle_EN:\s*"([^"]*)"', seg)
            st = {"code": code, "kind": kind, "name_en": ne.group(1) if ne else nen, "name_tc": nt.group(1) if nt else ntc,
                  "operation": "", "elevation_m": "", "elements_measured": [kind], "coord_source": portal_url}
            if sub and sub.group(1):
                st["operator_note_en"] = sub.group(1)
            if m:
                st["lat"] = float(m.group(1)); st["lon"] = float(m.group(2))
            elif code in prev_by_code:
                st["lat"] = prev_by_code[code].get("lat"); st["lon"] = prev_by_code[code].get("lon")
            stations.append(st)
        record("regional_portal_station_config", True, portal_url, "Sai Wan Ho, Hong Kong Sea School")
    except Exception as e:
        record("regional_portal_station_config", False, portal_url, str(e))
        for code in ("SWH", "HSS"):
            if code in prev_by_code:
                stations.append(prev_by_code[code])
    return stations


# ------------------------------------------------------------------ current observations
def _csv_rows(text):
    rows = list(csv.reader(io.StringIO(text)))
    return rows[0], rows[1:]


def _time_compact(s):
    s = (s or "").strip()
    if re.fullmatch(r"\d{12}", s):
        return f"{s[:4]}-{s[4:6]}-{s[6:8]} {s[8:10]}:{s[10:12]} HKT"
    return s


def code_for_name(name, catalogue_by_name):
    n = (name or "").strip().replace("’", "'")
    n = re.sub(r"[*#]+$", "", n).strip()      # footnote markers on the station-information page
    if n in CURRENT_NAME_TO_CODE:
        return CURRENT_NAME_TO_CODE[n]
    if n in EXTRA_BY_NAME:
        return EXTRA_BY_NAME[n]
    return catalogue_by_name.get(n)


def update_current_stations(stations):
    by_name = {}
    for s in stations:
        by_name[re.sub(r"[*#]+$", "", s["name_en"].replace("’", "'")).strip()] = s["code"]
        by_name[re.sub(r"[*#]+$", "", s["name_tc"]).strip()] = s["code"]
    cur = {}
    unmatched = set()

    def put(code, key, value, flag, t):
        d = cur.setdefault(code, {})
        d[key] = {"value": value, "time_hkt": t}
        if flag and flag != "unavailable":
            d[key]["flag"] = flag
        elif flag == "unavailable":
            d[key]["flag"] = "unavailable"

    feeds = [
        ("cur_temp", "regional_temperature", [("temperature_c", 2, True)]),
        ("cur_rh", "regional_humidity", [("rh_pct", 2, True)]),
        ("cur_wind", "regional_wind_10min", [("wind_dir_compass", 2, False), ("wind_speed_kmh", 3, True), ("wind_gust_kmh", 4, True)]),
        ("cur_pressure", "regional_pressure", [("mslp_hpa", 2, True)]),
        ("cur_maxmin", "regional_max_min_since_midnight", [("max_temp_since_midnight_c", 2, True), ("min_temp_since_midnight_c", 3, True)]),
        ("cur_visibility", "regional_visibility", [("visibility", 2, False)]),
        ("cur_solar", "regional_solar_radiation", [("solar_global_wm2", 2, True)]),
    ]
    for key, product, cols in feeds:
        url = URL[key]
        try:
            hdr, rows = _csv_rows(fetch(url))
            n = 0
            for r in rows:
                if len(r) < 3:
                    continue
                t = _time_compact(r[0])
                code = code_for_name(r[1], by_name)
                if not code:
                    unmatched.add(r[1]); continue
                for ckey, idx, numeric in cols:
                    if idx < len(r):
                        v, flag = parse_val(r[idx], numeric)
                        put(code, ckey, v, flag, t)
                        n += 1
            record(product, True, url, f"{len(rows)} stations")
        except Exception as e:
            record(product, False, url, str(e))

    # AWS1 latest readings: keyed by station code; adds wind in degrees, grass temperature, heat index
    url = URL["cur_aws1"]
    try:
        txt = fetch(url)
        lines = [l for l in txt.splitlines() if l.strip()]
        m = re.search(r"recorded at (\d\d:\d\d) Hong Kong Time (\d+) (\w+) (\d{4})", lines[0])
        t = ""
        if m:
            mon = datetime.datetime.strptime(m.group(3)[:3], "%b").month
            t = f"{int(m.group(4))}-{mon:02d}-{int(m.group(2)):02d} {m.group(1)} HKT"
        hdr, rows = _csv_rows("\n".join(lines[1:]))
        codes = {s["code"] for s in stations}
        alias = {"BRC": "BR1"}
        colmap = {"WINDDIRECTION": ("wind_dir_deg", True), "GRASSTEMP": ("grass_temp_c", True),
                  "GRASSMINTEMP": ("grass_min_temp_c", True), "HEATINDEX": ("heat_index", True),
                  "TEMPDIFFERENCE": ("temp_change_24h_c", True)}
        # fill gaps for the main variables only if the regional CSV did not provide them
        fillmap = {"WINDSPEED": "wind_speed_kmh", "GUST": "wind_gust_kmh", "TEMP": "temperature_c", "RH": "rh_pct",
                   "MAXTEMP": "max_temp_since_midnight_c", "MINTEMP": "min_temp_since_midnight_c", "PRESSURE": "mslp_hpa"}
        unmatched_codes = set()
        for r in rows:
            if not r or not r[0].strip():
                continue
            code = alias.get(r[0].strip(), r[0].strip())
            if code not in codes:
                unmatched_codes.add(code); continue
            rec = dict(zip(hdr, r))
            for src, (dst, numeric) in colmap.items():
                v, flag = parse_val(rec.get(src), numeric)
                if v is not None:
                    put(code, dst, v, flag, t)
            for src, dst in fillmap.items():
                if dst in cur.get(code, {}):
                    continue
                v, flag = parse_val(rec.get(src), True)
                if v is not None:
                    put(code, dst, v, flag, t)
        record("aws_latest_readings", True, url, f"{len(rows)} stations" + (f"; codes not on map: {', '.join(sorted(unmatched_codes))}" if unmatched_codes else ""))
    except Exception as e:
        record("aws_latest_readings", False, url, str(e))

    # rainfall in the past hour (English + Traditional Chinese names)
    try:
        en = fetch_json(URL["hourly_rain"].format(lang="en"))
        tc = fetch_json(URL["hourly_rain"].format(lang="tc"))
        t = en.get("obsTime", "")
        m = re.match(r"(\d{4}-\d\d-\d\d)T(\d\d:\d\d)", t)
        t = f"{m.group(1)} {m.group(2)} HKT" if m else t
        tcmap = {b["automaticWeatherStationID"]: b["automaticWeatherStation"] for b in tc.get("hourlyRainfall", [])}
        for a in en.get("hourlyRainfall", []):
            code = code_for_name(a["automaticWeatherStation"], by_name)
            if not code:
                unmatched.add(a["automaticWeatherStation"]); continue
            v, flag = parse_val(a.get("value"), True)
            put(code, "rainfall_past_hour_mm", v, flag, t)
            cur[code]["rainfall_station_id"] = a.get("automaticWeatherStationID")
            cur[code]["rainfall_name_tc"] = tcmap.get(a.get("automaticWeatherStationID"))
        record("rainfall_past_hour_stations", True, URL["hourly_rain"].format(lang="en"),
               f"{len(en.get('hourlyRainfall', []))} stations, observation {t}")
    except Exception as e:
        record("rainfall_past_hour_stations", False, URL["hourly_rain"].format(lang="en"), str(e))
    return cur, sorted(unmatched)


# ------------------------------------------------------------------ climate series
# Column layouts as used by the HKO pages awsYearlyExtract / awsMonthlyExtract / awsDailyExtract.
YM_COLS = ["pressure_hpa", "abs_daily_max_temp_c", "mean_daily_max_temp_c", "mean_temp_c", "mean_daily_min_temp_c",
           "abs_daily_min_temp_c", "dew_point_c", "rh_pct"]          # then [cloud | -] rainfall [sunshine | -] wind_dir wind_speed
D_COLS = ["pressure_hpa", "daily_max_temp_c", "daily_mean_temp_c", "daily_min_temp_c", "dew_point_c", "rh_pct"]


def ym_columns(code):
    cols = list(YM_COLS)
    if code == "HKA":
        cols.append("cloud_pct")
    cols.append("rainfall_mm")
    if code == "KP":
        cols.append("sunshine_hours")
    cols += ["wind_dir_deg", "wind_speed_kmh"]
    return cols


def d_columns(code):
    cols = list(D_COLS)
    if code == "HKA":
        cols.append("cloud_pct")
    cols.append("rainfall_mm")
    if code == "KP":
        cols.append("sunshine_hours")
    cols += ["wind_dir_deg", "wind_speed_kmh"]
    return cols


NON_NUMERIC = {"wind_dir_deg"}


def row_to_obj(period_keys, cols, row):
    obj = dict(period_keys)
    flags = {}
    for i, c in enumerate(cols):
        raw = row[i + 1] if i + 1 < len(row) else ""
        v, flag = parse_val(raw, c not in NON_NUMERIC)
        obj[c] = v
        if flag and flag != "unavailable":
            flags[c] = flag
    if flags:
        obj["flags"] = flags
    return obj


def parse_yearly(code, js):
    rows = js["data"] if "data" in js else js["stn"]["data"]
    cols = ym_columns(code)
    return [row_to_obj({"year": int(r[0])}, cols, r) for r in rows]


def parse_monthly(code, js):
    data = js["stn"]["data"] if "stn" in js else js["data"]
    cols = ym_columns(code)
    out = []
    for y in data:
        for r in y["monData"]:
            out.append(row_to_obj({"year": int(y["year"]), "month": int(r[0])}, cols, r))
    return out


def parse_daily_extract(code, js, year):
    data = js["stn"]["data"] if "stn" in js else js["data"]
    cols = d_columns(code)
    out = []
    for m in data:
        for r in m["dayData"]:
            try:
                d = datetime.date(year, int(m["month"]), int(r[0]))
            except ValueError:
                continue
            out.append(row_to_obj({"date": d.isoformat()}, cols, r))
    return out


IDE_COLS = {"TEMP": "daily_mean_temp_c", "MAX_TEMP": "daily_max_temp_c", "MIN_TEMP": "daily_min_temp_c",
            "MSLP": "pressure_hpa", "DEW_PT": "dew_point_c", "RH": "rh_pct", "RF": "rainfall_mm",
            "PREV_DIR": "wind_dir_deg", "MEAN_WIND": "wind_speed_kmh", "SUNSHINE": "sunshine_hours",
            "CLD": "cloud_pct"}


def parse_individual_day(js, year):
    """Day rows x 12 month columns -> list of {date, var: value}."""
    out = {}
    for e in js["stn"]["data"]:
        col = IDE_COLS.get(e["code"])
        if not col:
            continue
        for r in e["dayData"]:
            try:
                day = int(r[0])
            except ValueError:
                continue
            for m in range(1, 13):
                if m >= len(r):
                    continue
                try:
                    d = datetime.date(year, m, day)
                except ValueError:
                    continue
                v, flag = parse_val(r[m], col not in NON_NUMERIC)
                o = out.setdefault(d.isoformat(), {"date": d.isoformat()})
                o[col] = v
                if flag and flag != "unavailable":
                    o.setdefault("flags", {})[col] = flag
    return [out[k] for k in sorted(out)]


def days_in_month(y, m):
    return calendar.monthrange(y, m)[1]


def aggregate_from_daily(daily, coverage_start=None, coverage_end=None):
    """Monthly and annual values computed from HKO daily values (rainfall-only / wind-only stations).
    Rainfall: monthly/annual total. Wind speed and temperature: monthly/annual mean of daily values.
    A period is computed only when every calendar day in it (within the station's coverage) has a value;
    if some days are missing it is marked incomplete and not computed, except when HKO marks values '#'
    (incomplete) in which case the computed figure is also marked incomplete."""
    months = {}
    for d in daily:
        ym = d["date"][:7]
        months.setdefault(ym, []).append(d)
    monthly = []
    for ym in sorted(months):
        y, m = int(ym[:4]), int(ym[5:7])
        if coverage_start and ym < coverage_start:
            continue
        if coverage_end and ym > coverage_end:
            continue
        nd = days_in_month(y, m)
        rec = {"year": y, "month": m, "computed_from_daily": True}
        flags = {}
        for var in ("rainfall_mm", "wind_speed_kmh", "daily_mean_temp_c", "daily_max_temp_c", "daily_min_temp_c"):
            vals = [d.get(var) for d in months[ym] if d["date"][:7] == ym]
            present = [v for v in vals if isinstance(v, (int, float))]
            if not present:
                continue
            inc = any((d.get("flags") or {}).get(var) in ("incomplete",) for d in months[ym])
            complete = len(present) >= nd
            key = {"rainfall_mm": "rainfall_mm", "wind_speed_kmh": "wind_speed_kmh", "daily_mean_temp_c": "mean_temp_c",
                   "daily_max_temp_c": "mean_daily_max_temp_c", "daily_min_temp_c": "mean_daily_min_temp_c"}[var]
            if var == "rainfall_mm":
                val = round(sum(present), 1)
            else:
                val = round(sum(present) / len(present), 1)
            if complete:
                rec[key] = val
                if inc:
                    flags[key] = "incomplete"
            else:
                rec[key] = None
                flags[key] = f"not_computed_missing_days:{nd - len(present)}"
        if flags:
            rec["flags"] = flags
        monthly.append(rec)
    # annual from monthly
    annual = []
    years = sorted({r["year"] for r in monthly})
    for y in years:
        ms = [r for r in monthly if r["year"] == y]
        rec = {"year": y, "computed_from_daily": True}
        for key in ("rainfall_mm", "wind_speed_kmh", "mean_temp_c"):
            vals = [r.get(key) for r in ms]
            if not any(v is not None for v in vals):
                continue
            if len(ms) == 12 and all(v is not None for v in vals):
                rec[key] = round(sum(vals), 1) if key == "rainfall_mm" else round(sum(vals) / 12, 1)
            else:
                rec[key] = None
                rec.setdefault("flags", {})[key] = "not_computed_missing_months"
        annual.append(rec)
    return monthly, annual


PERIOD_KEYS = ("year", "month", "date")


def rows_to_columns(part):
    """Row-of-objects -> columnar {columns, values, flags} (much smaller files)."""
    rows = (part or {}).get("rows") or []
    cols = []
    for r in rows:
        for k in r:
            if k not in cols and k != "flags":
                cols.append(k)
    values = {k: [r.get(k) for r in rows] for k in cols}
    flags = {}
    for i, r in enumerate(rows):
        for k, v in (r.get("flags") or {}).items():
            flags.setdefault(k, {})[str(i)] = v
    out = {"kind": part.get("kind"), "columns": cols, "values": values}
    if flags:
        out["flags"] = flags
    return out


def columns_to_rows(part):
    if not part:
        return []
    if "rows" in part:
        return part["rows"]
    cols = part.get("columns") or []
    vals = part.get("values") or {}
    n = max([len(v) for v in vals.values()] or [0])
    rows = []
    for i in range(n):
        r = {k: (vals.get(k) or [None] * n)[i] for k in cols}
        fl = {}
        for k, m in (part.get("flags") or {}).items():
            if str(i) in m:
                fl[k] = m[str(i)]
        if fl:
            r["flags"] = fl
        rows.append(r)
    return rows


def part_rows(obj, key):
    return columns_to_rows((obj or {}).get(key))


def has_any_value(rows, keys):
    for r in rows:
        for k in keys:
            if isinstance(r.get(k), (int, float)) or (isinstance(r.get(k), str) and r.get(k) not in ("",)):
                return True
    return False


VALUE_KEYS = ["pressure_hpa", "abs_daily_max_temp_c", "mean_daily_max_temp_c", "mean_temp_c", "mean_daily_min_temp_c",
              "abs_daily_min_temp_c", "dew_point_c", "rh_pct", "cloud_pct", "rainfall_mm", "sunshine_hours",
              "wind_dir_deg", "wind_speed_kmh", "daily_max_temp_c", "daily_mean_temp_c", "daily_min_temp_c"]


def climate_for_station(code, cov, now, prev_obj=None):
    """Fetch and assemble climate series for one station. Returns (obj, notes).

    prev_obj: previously written climate object for this station (columnar or row form). When the
    station has no official yearly/monthly extract and prev_obj already holds computed series, only the
    recent years of daily element data are fetched and merged, instead of the whole history."""
    notes = []
    start_year = cov.get("startYear") if cov else None
    end_year = cov.get("endYear") if cov else now.year
    end_month = cov.get("endMonth") if cov else 12
    obj = {"code": code, "yearly": None, "monthly": None, "daily": None, "sources": []}
    yearly = monthly = None
    try:
        yearly = parse_yearly(code, fetch_json(URL["yearly"].format(s=code)))
        obj["sources"].append(URL["yearly"].format(s=code))
    except Exception:
        yearly = None
    try:
        monthly = parse_monthly(code, fetch_json(URL["monthly"].format(s=code)))
        obj["sources"].append(URL["monthly"].format(s=code))
    except Exception:
        monthly = None
    # daily: previous and current year
    daily = []
    daily_src = []
    for y in (now.year - 1, now.year):
        got = None
        try:
            got = parse_daily_extract(code, fetch_json(URL["daily_extract"].format(s=code, y=y)), y)
            daily_src.append(URL["daily_extract"].format(s=code, y=y))
        except Exception:
            got = None
        try:
            ide = parse_individual_day(fetch_json(URL["individual_day"].format(s=code, y=y)), y)
            daily_src.append(URL["individual_day"].format(s=code, y=y))
        except Exception:
            ide = None
        merged = {}
        for r in (got or []):
            merged[r["date"]] = dict(r)
        for r in (ide or []):
            m = merged.setdefault(r["date"], {"date": r["date"]})
            for k, v in r.items():
                if k in ("date",):
                    continue
                if k == "flags":
                    for fk, fv in v.items():
                        if m.get(fk) is None:
                            m.setdefault("flags", {})[fk] = fv
                    continue
                if m.get(k) is None and v is not None:
                    m[k] = v
        daily += [merged[k] for k in sorted(merged)]
    daily = [d for d in daily if has_any_value([d], VALUE_KEYS)]

    if yearly is not None and has_any_value(yearly, VALUE_KEYS):
        obj["yearly"] = {"kind": "official_yearly_extract", "rows": yearly}
    if monthly is not None and has_any_value(monthly, VALUE_KEYS):
        obj["monthly"] = {"kind": "official_monthly_extract", "rows": monthly}

    if (obj["yearly"] is None or obj["monthly"] is None) and start_year:
        # stations without yearly/monthly extract: compute monthly/annual from the daily element data
        prev_m = (prev_obj or {}).get("monthly")
        prev_y = (prev_obj or {}).get("yearly")
        incremental = bool(prev_m and prev_m.get("kind") == "computed_from_daily" and part_rows(prev_obj, "monthly"))
        if incremental:
            # re-fetch only the previous and current year (already fetched above as `daily`)
            refresh_from = now.year - 1
            years = list(range(max(start_year, refresh_from), end_year + 1))
        else:
            years = list(range(start_year, end_year + 1))
        alld = []
        ok_years = 0

        def one(y):
            try:
                return y, parse_individual_day(fetch_json(URL["individual_day"].format(s=code, y=y)), y)
            except Exception:
                return y, None
        with ThreadPoolExecutor(max_workers=6) as ex:
            res = list(ex.map(one, years))
        for y, rows in res:
            if rows is None:
                notes.append(f"daily element {y} failed")
                continue
            ok_years += 1
            alld += rows
        if ok_years == len(years) and alld:
            cov_start = f"{cov['startYear']}-{cov['startMonth']:02d}"
            cov_end = f"{cov['endYear']}-{cov['endMonth']:02d}"
            mrows, yrows = aggregate_from_daily(alld, cov_start, cov_end)
            if incremental:
                # keep earlier computed periods, replace the refreshed years
                keep_m = [r for r in part_rows(prev_obj, "monthly") if r["year"] < years[0]]
                keep_y = [r for r in part_rows(prev_obj, "yearly") if r["year"] < years[0]]
                mrows = keep_m + [r for r in mrows if r["year"] >= years[0]]
                yrows = keep_y + [r for r in yrows if r["year"] >= years[0]]
            if obj["monthly"] is None and has_any_value(mrows, VALUE_KEYS):
                obj["monthly"] = {"kind": "computed_from_daily", "rows": mrows}
            if obj["yearly"] is None and has_any_value(yrows, VALUE_KEYS):
                obj["yearly"] = {"kind": "computed_from_daily", "rows": yrows}
            obj["sources"].append(URL["individual_day"].format(s=code, y="YYYY") + f" ({start_year}-{end_year})")
        elif notes:
            obj["partial_failure"] = notes
        elif incremental:
            if obj["monthly"] is None:
                obj["monthly"] = prev_m
            if obj["yearly"] is None and prev_y:
                obj["yearly"] = prev_y
    if daily:
        obj["daily"] = {"kind": "official_daily", "rows": daily}
        obj["sources"] += daily_src
    return obj, notes


# ------------------------------------------------------------------ orchestration
def climate_summary(obj):
    out = {}
    for k in ("yearly", "monthly", "daily"):
        part = obj.get(k)
        if not part:
            continue
        rows = columns_to_rows(part)
        if not rows:
            continue
        vars_ = sorted({kk for r in rows for kk, v in r.items()
                        if kk in VALUE_KEYS and (isinstance(v, (int, float)) or (isinstance(v, str) and v))})
        if k == "yearly":
            span = f"{rows[0]['year']}–{rows[-1]['year']}"
        elif k == "monthly":
            span = f"{rows[0]['year']}-{rows[0]['month']:02d}–{rows[-1]['year']}-{rows[-1]['month']:02d}"
        else:
            span = f"{rows[0]['date']}–{rows[-1]['date']}"
        # restrict span to rows that actually contain values
        with_vals = [r for r in rows if any(isinstance(r.get(kk), (int, float)) or (isinstance(r.get(kk), str) and r.get(kk)) for kk in VALUE_KEYS)]
        if with_vals:
            a, b = with_vals[0], with_vals[-1]
            if k == "yearly":
                span = f"{a['year']}–{b['year']}"
            elif k == "monthly":
                span = f"{a['year']}-{a['month']:02d}–{b['year']}-{b['month']:02d}"
            else:
                span = f"{a['date']}–{b['date']}"
        out[k] = {"kind": part["kind"], "span": span, "variables": vars_}
    return out


def update_station_data():
    """Entry point called from update_data.py. Returns True if everything succeeded."""
    status["products"].clear(); status["errors"].clear()
    os.makedirs(CLIM_DIR, exist_ok=True)
    prev = read_json(os.path.join(DATA, "stations.json"), {}) or {}
    now = datetime.datetime.now(HKT)
    stations = build_catalogue(prev)
    if not stations:
        record("station_catalogue", False, URL["stn_en"], "no station catalogue available")
        return False
    cur, unmatched = update_current_stations(stations)
    prev_cur = {s["code"]: s.get("current") for s in prev.get("stations", [])}
    current_failed = [k for k, v in status["products"].items() if k.startswith(("regional_", "aws_latest", "rainfall_past")) and not v["ok"]]

    try:
        cov = {x["code"]: x for x in fetch_json(URL["aws_list"])["aws"]}
    except Exception:
        cov = {}

    climate_codes = [s["code"] for s in stations if s["code"] in cov and s.get("kind") not in ("rainfall_hourly",)]
    results = {}

    def job(code):
        try:
            prev_obj = read_json(os.path.join(CLIM_DIR, f"{code}.json"))
            obj, notes = climate_for_station(code, cov.get(code), now, prev_obj)
            return code, obj, None
        except Exception as e:  # noqa
            return code, None, str(e)

    with ThreadPoolExecutor(max_workers=4) as ex:
        for code, obj, err in ex.map(job, climate_codes):
            path = os.path.join(CLIM_DIR, f"{code}.json")
            if obj is None or (obj.get("partial_failure") and not (obj.get("yearly") or obj.get("monthly"))):
                record(f"station_climate_{code}", False, URL["individual_day"].format(s=code, y="YYYY"), err or "; ".join(obj.get("partial_failure", [])))
                continue
            if obj.get("partial_failure"):
                # some years of daily data failed: keep previous computed series for that station
                old = read_json(path)
                if old:
                    for k in ("yearly", "monthly"):
                        if obj.get(k) is None or obj[k]["kind"] == "computed_from_daily":
                            obj[k] = old.get(k)
                record(f"station_climate_{code}", False, URL["individual_day"].format(s=code, y="YYYY"), "; ".join(obj["partial_failure"]))
            else:
                record(f"station_climate_{code}", True, (obj.get("sources") or [""])[0], "")
            old = read_json(path)
            for k in ("yearly", "monthly", "daily"):
                if not obj.get(k) and old and old.get(k):
                    obj[k] = old[k]          # keep last good series if this run could not rebuild it
                    obj.setdefault("kept_from_previous", []).append(k)
            obj["retrieved_hkt"] = hkt_str()
            out = {"code": code}
            for k in ("yearly", "monthly", "daily"):
                if obj.get(k):
                    out[k] = rows_to_columns(obj[k]) if "rows" in obj[k] else obj[k]
            out["sources"] = obj.get("sources", [])
            out["retrieved_hkt"] = obj["retrieved_hkt"]
            write_json(path, out)
            results[code] = obj

    out_stations = []
    for s in stations:
        s = dict(s)
        c = cur.get(s["code"])
        if c is None and current_failed and prev_cur.get(s["code"]):
            c = prev_cur[s["code"]]
            s["current_kept_from_previous"] = True
        s["current"] = c or {}
        path = os.path.join(CLIM_DIR, f"{s['code']}.json")
        obj = results.get(s["code"]) or read_json(path)
        s["climate"] = climate_summary(obj) if obj else {}
        if obj:
            s["climate_file"] = f"data/stations/climate/{s['code']}.json"
        s["is_hq"] = s["code"] == "HKO"
        out_stations.append(s)

    site = {
        "meta": {
            "generated_hkt": hkt_str(),
            "description": "HKO automatic weather stations and other stations shown on the map, with latest readings and climate-series availability.",
            "unmatched_current_station_names": unmatched,
        },
        "stations": out_stations,
    }
    write_json(os.path.join(DATA, "stations.json"), site, compact=False)

    manifest = {
        "generated_hkt": hkt_str(),
        "products": status["products"],
        "errors": status["errors"],
        "notes": [
            "Coordinates are from the HKO 'Information of Weather Station' page (degrees, minutes, seconds converted to decimal degrees).",
            "Stations that appear only in the hourly-rainfall dataset use coordinates from the HKO spatial dataset on the CSDI geoportal.",
            "Monthly/annual values marked computed_from_daily are sums (rainfall) or means (wind speed, temperature) of HKO daily values, computed only when all days of the period are available.",
            "Hong Kong Observatory headquarters long-term series (1884 onwards) is in data/history_forecast.json and data/archive/.",
        ],
    }
    write_json(os.path.join(STN_DIR, "manifest.json"), manifest, compact=False)
    return not status["errors"]


if __name__ == "__main__":
    ok = update_station_data()
    print("station data ok" if ok else "station data completed with errors:")
    for e in status["errors"]:
        print("  -", e)
