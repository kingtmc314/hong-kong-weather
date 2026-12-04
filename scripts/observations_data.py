#!/usr/bin/env python3
"""Snapshot official HKO observation products for the Observations / Warnings / Radar / Tides sections.

Called by scripts/update_data.py. Python 3 standard library only.

Official sources (data.weather.gov.hk / www.hko.gov.hk):
  - Current Weather Report (UV index, district rainfall, regional temperature, lightning occurrence)
        https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang={en|tc}
  - Local Weather Forecast
        https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=flw&lang={en|tc}
  - Weather Warning Summary / Detailed Weather Warning Information / Special Weather Tips
        https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType={warnsum|warningInfo|swt}&lang={en|tc}
  - Latest 10-minute mean visibility (LTMV), lightning counts (LHL), yesterday's weather and radiation (RYES)
        https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType=...
  - Hourly astronomical tide heights (HHOT), times and heights of astronomical high/low tides (HLT)
        https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType={HHOT|HLT}&rformat=json&station={code}&year={y}
  - Hong Kong Heat Index (10-minute mean) and Wet Bulb Globe Temperature (60-minute mean), CSV
        https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/recent10_10min_hkhi{,_uc}.csv
        https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/recent10_60min_wbgt{,_uc}.csv
  - Official radar image list used by the HKO radar pages (frame file names with HKT timestamps)
        https://www.hko.gov.hk/wxinfo/radars/temp_json/nradar_img.json

Rules: only values published by HKO are written. If a product fails, its previous snapshot in
data/observations.json is kept and the failure is recorded (product ok=false) so that
update_data.py reports it in data/update_status.json and exits with code 2.
Radar images are never downloaded; only the official image URLs and their HKT times are stored.
"""
import csv, datetime, io, json, os, re, urllib.request

HKT = datetime.timezone(datetime.timedelta(hours=8))
UA = {"User-Agent": "hk-weather-simple-updater/1.0 (static GitHub Pages site)"}
WX = "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType={dt}&lang={lang}"
OD = "https://data.weather.gov.hk/weatherAPI/opendata/opendata.php?dataType={dt}"
RW = "https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/"
RADAR_LIST = "https://www.hko.gov.hk/wxinfo/radars/temp_json/nradar_img.json"
RADAR_BASE = "https://www.hko.gov.hk/wxinfo/radars/"

# Tide stations as listed in the HKO Open Data API Documentation (HHOT / HLT).
TIDE_STATIONS = [
    ("CCH", "Cheung Chau", "長洲"), ("CLK", "Chek Lap Kok", "赤鱲角"), ("CMW", "Chi Ma Wan", "芝麻灣"),
    ("KCT", "Kwai Chung", "葵涌"), ("KLW", "Ko Lau Wan", "高流灣"), ("LOP", "Lok On Pai", "樂安排"),
    ("MWC", "Ma Wan", "馬灣"), ("QUB", "Quarry Bay", "鰂魚涌"), ("SPW", "Shek Pik", "石壁"),
    ("TAO", "Tai O", "大澳"), ("TBT", "Tsim Bei Tsui", "尖鼻咀"), ("TMW", "Tai Miu Wan", "大廟灣"),
    ("TPK", "Tai Po Kau", "大埔滘"), ("WAG", "Waglan Island", "橫瀾島"),
]

# RYES station codes as listed in the HKO Open Data API Documentation.
RYES_STATIONS = ["CLK", "CCH", "HKO", "HPV", "HKP", "SE1", "KAT", "KP", "KLT", "KTG", "LFS", "EPC", "SKG",
                 "SWH", "STK", "SHA", "SSP", "SKW", "SEK", "STY", "TKL", "PLC", "TAP", "JKB", "TBT", "TY1",
                 "TWN", "TW", "TUN", "HKS", "WTS", "YCT", "YLP", "YNF"]
RYES_GLOBAL = ["BulletinDate", "BulletinTime", "ReportTimeInfoDate", "HongKongDesc", "NoteDesc", "NoteDesc1",
               "NoteDesc2", "NoteDesc3"]
# Longest suffixes first so that "ReadingsMaxTemp" is not split as "MaxTemp".
RYES_SUFFIXES = ["ReadingsAccumRainfall", "ReadingsAvgRainfall", "ReadingsMaxUVIndex", "ReadingsMeanUVIndex",
                 "ReadingsMinGrassTemp", "ReadingsMaxTemp", "ReadingsMinTemp", "ReadingsMaxRH", "ReadingsMinRH",
                 "ReadingsRainfall", "ReadingsSunShine", "Microsieverts", "LocationName", "MaxTemp", "MinTemp"]

# Radar ranges: key in nradar_img.json -> official page and range label (from the HKO radar page titles).
RADAR_RANGES = [
    ("range2", "64km", "64 km range, 3 km height", "64 公里範圍，3 公里高",
     "https://www.hko.gov.hk/{lang}/wxinfo/radars/radar_range1.htm"),
    ("range3", "64km_2km", "64 km range, 2 km height", "64 公里範圍，2 公里高",
     "https://www.hko.gov.hk/{lang}/wxinfo/radars/radar_range1_2km.htm"),
    ("range1", "128km", "128 km range, 3 km height", "128 公里範圍，3 公里高",
     "https://www.hko.gov.hk/{lang}/wxinfo/radars/radar_range0.htm"),
    ("range0", "256km", "256 km range, 3 km height", "256 公里範圍，3 公里高",
     "https://www.hko.gov.hk/{lang}/wxinfo/radars/radar.htm"),
]


def now_hkt():
    return datetime.datetime.now(HKT)


def hkt_str(dt=None):
    return (dt or now_hkt()).strftime("%Y-%m-%d %H:%M HKT")


def fetch(url, tries=3, timeout=40):
    last = None
    for _ in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                if r.status != 200:
                    raise RuntimeError(f"HTTP {r.status}")
                return r.read().decode("utf-8-sig")
        except Exception as e:  # noqa
            last = e
    raise RuntimeError(f"fetch failed: {url}: {last}")


def fetch_json(url):
    txt = fetch(url)
    try:
        return json.loads(txt)
    except ValueError:
        # e.g. RYES with an invalid date returns an HTML "Please include valid parameters" page with HTTP 200
        raise RuntimeError(f"not JSON (official API returned: {' '.join(re.sub(r'<[^>]+>', ' ', txt).split())[:120]})")


def iso_hkt(ts):
    m = re.match(r"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})", ts or "")
    return f"{m.group(1)} {m.group(2)} HKT" if m else (ts or "")


def compact_hkt(s):
    m = re.fullmatch(r"(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})", (s or "").strip())
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)} {m.group(4)}:{m.group(5)} HKT" if m else (s or "")


class Snapshot:
    def __init__(self, path):
        self.path = path
        self.prev = {}
        if os.path.exists(path):
            try:
                self.prev = json.load(open(path, encoding="utf-8"))
            except Exception:
                self.prev = {}
        self.out = {"generated_hkt": hkt_str(), "products": {}}
        self.status = {}
        self.errors = []

    def prev_product(self, key):
        return (self.prev.get("products") or {}).get(key)

    def ok(self, key, data, url, detail=""):
        data = dict(data)
        data["retrieved_hkt"] = hkt_str()
        data["snapshot_kept_from_previous"] = False
        self.out["products"][key] = data
        self.status[key] = {"ok": True, "url": url, "retrieved_hkt": data["retrieved_hkt"], "detail": detail}

    def fail(self, key, url, err):
        prev = self.prev_product(key)
        if prev is not None:
            kept = dict(prev)
            kept["snapshot_kept_from_previous"] = True
            self.out["products"][key] = kept
        self.status[key] = {"ok": False, "url": url, "retrieved_hkt": hkt_str(),
                            "detail": f"{err}" + ("; previous snapshot kept" if prev is not None else "; no previous snapshot")}
        self.errors.append(f"{key}: {err}")


def lang_pair(fetch_one):
    """Fetch en and tc; returns {'en':..., 'tc':...}. Raises if either fails."""
    return {lang: fetch_one(lang) for lang in ("en", "tc")}


# ---------------- weather.php products ----------------
def upd_weather_json(snap, key, dt, validator=None):
    url = WX.format(dt=dt, lang="en")
    try:
        data = lang_pair(lambda l: fetch_json(WX.format(dt=dt, lang=l)))
        if validator:
            validator(data)
        snap.ok(key, data, url)
    except Exception as e:
        snap.fail(key, url, str(e))


def check_rhrread(data):
    for l in ("en", "tc"):
        if not isinstance(data[l], dict) or "temperature" not in data[l]:
            raise RuntimeError(f"unexpected rhrread format ({l})")


def check_flw(data):
    for l in ("en", "tc"):
        if not isinstance(data[l], dict) or "forecastDesc" not in data[l]:
            raise RuntimeError(f"unexpected flw format ({l})")


def check_dict(data):
    for l in ("en", "tc"):
        if not isinstance(data[l], dict):
            raise RuntimeError(f"unexpected format ({l})")


# ---------------- opendata.php CSV-style JSON (fields/data) ----------------
def check_fields(data):
    for l in ("en", "tc"):
        d = data[l]
        if not isinstance(d, dict) or not isinstance(d.get("data"), list) or not d["data"]:
            raise RuntimeError(f"unexpected fields/data format ({l})")


def upd_ltmv(snap):
    upd = lambda l: fetch_json(OD.format(dt="LTMV") + f"&lang={l}&rformat=json")
    url = OD.format(dt="LTMV") + "&lang=en&rformat=json"
    try:
        data = lang_pair(upd)
        check_fields(data)
        snap.ok("visibility_ltmv", data, url, f"{len(data['en']['data'])} rows")
    except Exception as e:
        snap.fail("visibility_ltmv", url, str(e))


def upd_lhl(snap):
    upd = lambda l: fetch_json(OD.format(dt="LHL") + f"&lang={l}&rformat=json")
    url = OD.format(dt="LHL") + "&lang=en&rformat=json"
    try:
        data = lang_pair(upd)
        check_fields(data)
        snap.ok("lightning_lhl", data, url, f"{len(data['en']['data'])} rows")
    except Exception as e:
        snap.fail("lightning_lhl", url, str(e))


# ---------------- RYES: yesterday's weather and radiation ----------------
def split_ryes(d):
    """Split a RYES response into global fields and per-station fields (keyed by attribute suffix)."""
    glob, fields, prefix = {}, {}, None
    for k, v in d.items():
        if k in RYES_GLOBAL:
            glob[k] = v
            continue
        for suf in RYES_SUFFIXES:
            if k.endswith(suf) and len(k) > len(suf):
                prefix = k[: -len(suf)]
                fields[suf] = v
                break
    return glob, fields, prefix


def upd_ryes(snap):
    url0 = OD.format(dt="RYES") + "&station=KP&lang=en&date={date}"
    today = now_hkt().date()
    # The bulletin for a day is available after 01:30 HKT the next day. Try yesterday, then the day before.
    chosen, probe = None, {}
    errs = []
    for back in (1, 2):
        d = (today - datetime.timedelta(days=back)).strftime("%Y%m%d")
        try:
            probe["en"] = fetch_json(url0.format(date=d))
            if not isinstance(probe["en"], dict) or not probe["en"]:
                raise RuntimeError("empty response")
            probe["tc"] = fetch_json((OD.format(dt="RYES") + "&station=KP&lang=tc&date={date}").format(date=d))
            chosen = d
            break
        except Exception as e:
            errs.append(f"{d}: {e}")
    if not chosen:
        snap.fail("yesterday_ryes", url0.format(date="YYYYMMDD"), "; ".join(errs))
        return
    stations, bad = {}, []
    glob = {}
    for code in RYES_STATIONS:
        try:
            rec = {"code": code}
            for lang in ("en", "tc"):
                if code == "KP":
                    d = probe[lang]
                else:
                    d = fetch_json(OD.format(dt="RYES") + f"&station={code}&lang={lang}&date={chosen}")
                g, fields, prefix = split_ryes(d)
                rec[lang] = fields
                if prefix:
                    rec["prefix"] = prefix
                if not glob.get(lang):
                    glob[lang] = g
            stations[code] = rec
        except Exception as e:
            bad.append(code)
    if not stations:
        snap.fail("yesterday_ryes", url0.format(date=chosen), "no station returned data")
        return
    data = {"date": chosen, "global": glob, "stations": stations,
            "station_order": [c for c in RYES_STATIONS if c in stations],
            "failed_stations": bad}
    detail = f"date {chosen}, {len(stations)} stations" + (f"; failed: {', '.join(bad)}" if bad else "")
    if bad:
        # partial: keep the new data but report the failure
        snap.ok("yesterday_ryes", data, url0.format(date=chosen), detail)
        snap.status["yesterday_ryes"]["ok"] = False
        snap.errors.append(f"yesterday_ryes: stations failed: {', '.join(bad)}")
    else:
        snap.ok("yesterday_ryes", data, url0.format(date=chosen), detail)


# ---------------- HKHI / WBGT CSV ----------------
def parse_recent_csv(text):
    rows = list(csv.reader(io.StringIO(text.lstrip("\ufeff"))))
    rows = [r for r in rows if len(r) >= 3 and r[0].strip()]
    if len(rows) < 2:
        raise RuntimeError("empty CSV")
    header = [h.strip().lstrip("\ufeff") for h in rows[0]]
    body = [[c.strip() for c in r[:3]] for r in rows[1:]]
    return header, body


def upd_heat(snap, key, fname_en, fname_tc):
    url_en, url_tc = RW + fname_en, RW + fname_tc
    try:
        # The English and Chinese files are updated independently; if a new minute lands between the two
        # downloads the rows do not line up, so retry the pair a few times.
        b_en = b_tc = None
        for attempt in range(4):
            h_en, b_en = parse_recent_csv(fetch(url_en))
            h_tc, b_tc = parse_recent_csv(fetch(url_tc))
            if len(b_en) == len(b_tc) and all(a[0] == c[0] and a[2] == c[2] for a, c in zip(b_en, b_tc)):
                break
            b_en = None
        if b_en is None:
            raise RuntimeError("English and Chinese files are not aligned after retries")
        times = sorted({r[0] for r in b_en})
        latest = times[-1]
        stations = []
        for i, r in enumerate(b_en):
            if r[0] != latest:
                continue
            t = b_tc[i]
            stations.append({"name_en": r[1], "name_tc": t[1], "value": r[2]})
        # recent series per station (official 10 most recent values), for reference
        series = {}
        for r in b_en:
            series.setdefault(r[1], []).append([r[0], r[2]])
        data = {"header_en": h_en, "header_tc": h_tc, "latest_time": latest, "latest_time_hkt": compact_hkt(latest),
                "latest": stations, "series_en": series, "times": times}
        snap.ok(key, data, url_en, f"latest {compact_hkt(latest)}, {len(stations)} stations")
    except Exception as e:
        snap.fail(key, url_en, str(e))


# ---------------- tides ----------------
def tide_months():
    """Current and next month (HKT), as (year, month)."""
    d = now_hkt().date()
    y, m = d.year, d.month
    ny, nm = (y + 1, 1) if m == 12 else (y, m + 1)
    return [(y, m), (ny, nm)]


def check_tide(d, kind):
    if not isinstance(d, dict) or not isinstance(d.get("data"), list) or not d["data"]:
        raise RuntimeError(f"unexpected {kind} format")
    return d


def filter_month(d, month):
    """Keep only the rows of one month (the API returns a whole year)."""
    mm = f"{month:02d}"
    out = dict(d)
    out["data"] = [r for r in d["data"] if r and str(r[0]).strip().zfill(2) == mm]
    return out


def upd_tides(snap):
    months = tide_months()
    url_doc = OD.format(dt="HHOT") + "&rformat=json&station={station}&year={year}"
    prev = snap.prev_product("tides") or {}
    stations_out = {}
    failures = []
    for code, nen, ntc in TIDE_STATIONS:
        st = {"code": code, "name_en": nen, "name_tc": ntc, "months": {}}
        prev_st = (prev.get("stations") or {}).get(code) or {}
        year_cache = {}
        for (y, m) in months:
            mkey = f"{y}-{m:02d}"
            mrec = {}
            for kind in ("HHOT", "HLT"):
                ck = (kind, y)
                if ck not in year_cache:
                    url = OD.format(dt=kind) + f"&rformat=json&station={code}&year={y}"
                    try:
                        year_cache[ck] = check_tide(fetch_json(url), kind)
                    except Exception as e:
                        year_cache[ck] = None
                        failures.append(f"{code} {kind} {y}: {e}")
                d = year_cache[ck]
                if d is not None:
                    fm = filter_month(d, m)
                    if fm["data"]:
                        mrec[kind.lower()] = fm
                        continue
                    failures.append(f"{code} {kind} {mkey}: no rows for this month")
                old = ((prev_st.get("months") or {}).get(mkey) or {}).get(kind.lower())
                if old is not None:
                    mrec[kind.lower()] = old
            st["months"][mkey] = mrec
        stations_out[code] = st
    data = {"stations": stations_out, "station_order": [s[0] for s in TIDE_STATIONS],
            "months": [f"{y}-{m:02d}" for y, m in months],
            "note": "Official astronomical tide predictions (astronomical tides) from HKO; not observed water levels."}
    if failures:
        snap.ok("tides", data, url_doc, f"{len(failures)} request(s) failed; previous data kept where available")
        snap.status["tides"]["ok"] = False
        snap.errors.append("tides: " + "; ".join(failures[:8]))
    else:
        snap.ok("tides", data, url_doc, f"{len(TIDE_STATIONS)} stations, months " + ", ".join(data["months"]))


# ---------------- radar ----------------
FRAME_RE = re.compile(r'=\s*"([^"]+\.jpg)"')
TIME_RE = re.compile(r"_(\d{12})\.jpg$")


def upd_radar(snap):
    try:
        d = fetch_json(RADAR_LIST)
        radar = d.get("radar") or {}
        ranges = []
        for key, rid, len_, ltc, page in RADAR_RANGES:
            imgs = ((radar.get(key) or {}).get("image")) or []
            frames = []
            for s in imgs:
                m = FRAME_RE.search(s or "")
                if not m:
                    continue
                path = m.group(1)
                tm = TIME_RE.search(path)
                frames.append({"url": RADAR_BASE + path, "time_hkt": compact_hkt(tm.group(1)) if tm else ""})
            if not frames:
                raise RuntimeError(f"no frames for {key}")
            ranges.append({"id": rid, "label_en": len_, "label_tc": ltc,
                           "page_en": page.format(lang="en"), "page_tc": page.format(lang="tc"),
                           "frames": frames})
        snap.ok("radar", {"list_url": RADAR_LIST, "ranges": ranges}, RADAR_LIST,
                f"latest frame {ranges[0]['frames'][-1]['time_hkt']}")
    except Exception as e:
        snap.fail("radar", RADAR_LIST, str(e))


def update_observations(data_dir):
    snap = Snapshot(os.path.join(data_dir, "observations.json"))
    upd_weather_json(snap, "current_report_rhrread", "rhrread", check_rhrread)
    upd_weather_json(snap, "local_forecast_flw", "flw", check_flw)
    upd_weather_json(snap, "warning_summary_warnsum", "warnsum", check_dict)
    upd_weather_json(snap, "warning_info", "warningInfo", check_dict)
    upd_weather_json(snap, "special_tips_swt", "swt", check_dict)
    upd_ltmv(snap)
    upd_lhl(snap)
    upd_ryes(snap)
    upd_heat(snap, "heat_index_hkhi", "recent10_10min_hkhi.csv", "recent10_10min_hkhi_uc.csv")
    upd_heat(snap, "wbgt", "recent10_60min_wbgt.csv", "recent10_60min_wbgt_uc.csv")
    upd_tides(snap)
    upd_radar(snap)
    snap.out["generated_hkt"] = hkt_str()
    tmp = snap.path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(snap.out, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, snap.path)
    return snap.status, snap.errors, snap.out
