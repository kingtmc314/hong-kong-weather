#!/usr/bin/env python3
"""Refresh the draft site's data from official Hong Kong Observatory products.

Sources (official only):
  - HKO Daily Data for Single Element  https://www.hko.gov.hk/cis/individual_day/daily_YYYY.xml
  - HKO Daily Extract                 https://www.hko.gov.hk/cis/dailyExtract/dailyExtract_YYYYMM.xml
  - HKO Monthly Extract               https://www.hko.gov.hk/cis/monthlyExtract/monthlyExtract.xml
  - HKO Yearly Extract                https://www.hko.gov.hk/cis/yearlyExtract/yearlyExtract.xml
  - 9-day forecast (open data)        https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=fnd
  - Current Weather Report            https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread
  - Warning summary                   https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=warnsum
  - Monthly / seasonal forecast and annual outlook pages on https://www.hko.gov.hk/{en,tc}/wxinfo/...

Rules:
  - Never invent or estimate values. Only values published by HKO are written.
  - If a fetch or parse fails, the previous data for that product is kept and the failure is
    recorded in data/update_status.json; the script exits with code 2 so the run shows as failed.
  - Retrieval times are recorded in Hong Kong time (HKT, UTC+8).
"""
import csv, io, json, os, re, sys, calendar, datetime, urllib.request
from html.parser import HTMLParser

SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(SITE, "data")
ARCH = os.path.join(DATA, "archive")
HKT = datetime.timezone(datetime.timedelta(hours=8))
UA = {"User-Agent": "hk-weather-simple-updater/1.0 (static GitHub Pages site)"}

URL = {
    "daily_element": "https://www.hko.gov.hk/cis/individual_day/daily_{y}.xml",
    "daily_extract": "https://www.hko.gov.hk/cis/dailyExtract/dailyExtract_{ym}.xml",
    "monthly_extract": "https://www.hko.gov.hk/cis/monthlyExtract/monthlyExtract.xml",
    "yearly_extract": "https://www.hko.gov.hk/cis/yearlyExtract/yearlyExtract.xml",
    "fnd": "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=fnd&lang={lang}",
    "rhrread": "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang={lang}",
    "warnsum": "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=warnsum&lang={lang}",
    "month": "https://www.hko.gov.hk/{lang}/wxinfo/month/month.htm",
    "season": "https://www.hko.gov.hk/{lang}/wxinfo/season/season.htm",
    "anlf": "https://www.hko.gov.hk/{lang}/wxinfo/season/anlf.htm",
}

status = {"run_started_hkt": None, "products": {}, "errors": []}


def now_hkt():
    return datetime.datetime.now(HKT)


def hkt_str(dt=None):
    return (dt or now_hkt()).strftime("%Y-%m-%d %H:%M HKT")


def fetch(url, tries=3):
    last = None
    for _ in range(tries):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=60) as r:
                if r.status != 200:
                    raise RuntimeError(f"HTTP {r.status}")
                return r.read().decode("utf-8-sig")
        except Exception as e:  # noqa
            last = e
    raise RuntimeError(f"fetch failed: {url}: {last}")


def record(product, ok, url, detail=""):
    status["products"][product] = {"ok": ok, "url": url, "retrieved_hkt": hkt_str(), "detail": detail}
    if not ok:
        status["errors"].append(f"{product}: {detail}")


# ---------------- value helpers ----------------
def clean_value(v):
    """Return (value, flag). Keeps 'Trace'. Blank/***/--- -> ''."""
    v = (v or "").strip()
    flag = ""
    if v.endswith("#"):
        flag = "incomplete"; v = v[:-1].strip()
    if v in ("***", "---"):
        return "", "unavailable"
    if v == "":
        return "", ""
    if v == "Trace":
        return "Trace", "trace"
    return v, flag


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as f:
        r = csv.DictReader(f)
        return r.fieldnames, list(r)


def write_csv(path, header, rows):
    tmp = path + ".tmp"
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=header)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in header})
    os.replace(tmp, path)


# ---------------- daily ----------------
DAILY_CODES = ["MSLP", "MAX_TEMP", "TEMP", "MIN_TEMP", "DEW_PT", "RH", "CLD", "RF", "SUNSHINE"]
DAILY_COLS = ["mean_pressure_hpa", "daily_max_temp_c", "daily_mean_temp_c", "daily_min_temp_c",
              "mean_dew_point_c", "mean_rh_pct", "mean_cloud_pct", "total_rainfall_mm", "bright_sunshine_hours"]


def parse_daily_element(text, year):
    d = json.loads(text)
    out = {}
    for c in d["stn"]["data"]:
        if c["code"] not in DAILY_CODES:
            continue
        for r in c["dayData"]:
            day = int(r[0])
            for m in range(1, 13):
                if day > calendar.monthrange(year, m)[1]:
                    continue
                out.setdefault((year, m, day), {})[c["code"]] = r[m].strip()
    return out


def parse_daily_extract(text, year, month):
    d = json.loads(text)
    out = {}
    for mm in d["stn"]["data"]:
        for r in mm["dayData"]:
            if not str(r[0]).strip().isdigit():
                continue
            day = int(r[0])
            out[(year, month, day)] = {
                "MSLP": r[1], "MAX_TEMP": r[2], "TEMP": r[3], "MIN_TEMP": r[4],
                "DEW_PT": r[5], "RH": r[6], "CLD": r[7], "RF": r[8],
            }
    return out


def update_daily():
    path = os.path.join(ARCH, "hko_daily.csv")
    header, rows = read_csv(path)
    by_date = {r["date"]: r for r in rows}
    today = now_hkt().date()
    years = sorted({today.year - 1, today.year})
    fetched = {}
    ok_any = False
    for y in years:
        url = URL["daily_element"].format(y=y)
        try:
            fetched.update({k: (v, "HKO Daily Data for Single Element (individual_day)") for k, v in parse_daily_element(fetch(url), y).items()})
            record(f"daily_element_{y}", True, url)
            ok_any = True
        except Exception as e:
            record(f"daily_element_{y}", False, url, str(e))
    # Daily Extract for the current and previous month (covers days not yet in daily element)
    months = [(today.year, today.month)]
    pm = (today.replace(day=1) - datetime.timedelta(days=1))
    months.append((pm.year, pm.month))
    for (y, m) in months:
        url = URL["daily_extract"].format(ym=f"{y}{m:02d}")
        try:
            for k, v in parse_daily_extract(fetch(url), y, m).items():
                if k not in fetched:
                    fetched[k] = (v, "HKO Daily Extract")
            record(f"daily_extract_{y}{m:02d}", True, url)
            ok_any = True
        except Exception as e:
            record(f"daily_extract_{y}{m:02d}", False, url, str(e))
    if not ok_any:
        return False
    changed = 0
    for (y, m, d), (vals, src) in sorted(fetched.items()):
        date = f"{y:04d}-{m:02d}-{d:02d}"
        row = by_date.get(date)
        new = {}
        for code, col in zip(DAILY_CODES, DAILY_COLS):
            if code in vals:
                val, flag = clean_value(vals[code])
                new[col] = val
                if code == "RF":
                    new["rainfall_flag"] = flag
        has_temp = any(new.get(c, "") not in ("",) for c in ("daily_max_temp_c", "daily_mean_temp_c", "daily_min_temp_c"))
        if row is None:
            if not has_temp:
                continue  # do not add empty future days
            row = {"date": date}
            by_date[date] = row
            row.update(new)
            row["source"] = src
            changed += 1
        else:
            # fill blanks only when the new source has a value; do not overwrite existing values with blanks
            diff = False
            for k, v in new.items():
                if v != "" and row.get(k, "") != v:
                    # only fill if existing blank, or replace if source is the same product family
                    if row.get(k, "") == "":
                        row[k] = v; diff = True
                    elif k != "rainfall_flag":
                        # HKO may revise recent values; accept revision from official source
                        row[k] = v; diff = True
            if diff:
                row["source"] = src
                changed += 1
    rows = [by_date[k] for k in sorted(by_date)]
    write_csv(path, header, rows)
    status["daily_rows_changed"] = changed
    return True


# ---------------- monthly / annual ----------------
MONTHLY_COLS = ["mean_pressure_hpa", "absolute_daily_max_temp_c", "mean_daily_max_temp_c", "monthly_mean_temp_c",
                "mean_daily_min_temp_c", "absolute_daily_min_temp_c", "mean_dew_point_c", "mean_rh_pct",
                "mean_cloud_pct", "total_rainfall_mm", "bright_sunshine_hours_kings_park",
                "prevailing_wind_dir_deg_waglan", "mean_wind_speed_kmh_waglan"]


def update_monthly():
    url = URL["monthly_extract"]
    try:
        d = json.loads(fetch(url))
    except Exception as e:
        record("monthly_extract", False, url, str(e)); return False
    path = os.path.join(ARCH, "hko_monthly.csv")
    header, _ = read_csv(path)
    rows = []
    for yd in d["stn"]["data"]:
        y = int(yd["year"])
        for r in yd["yearData"]:
            if not str(r[0]).strip().isdigit():
                continue
            row = {"year": y, "month": int(r[0])}
            inc = []
            for i, v in enumerate(r[1:14]):
                val, flag = clean_value(v)
                row[MONTHLY_COLS[i]] = val
                if flag == "incomplete":
                    inc.append(MONTHLY_COLS[i])
                if i == 9 and flag == "trace":
                    row["rainfall_flag"] = "trace"
            row["incomplete_flags"] = ";".join(inc)
            rows.append(row)  # keep months with no data (e.g. 1940-1946) so the grid stays complete
    old_n = len(read_csv(path)[1])
    if len(rows) < max(1600, old_n):
        record("monthly_extract", False, url, f"unexpected row count {len(rows)} (previous {old_n}); previous file kept"); return False
    write_csv(path, header, rows)
    record("monthly_extract", True, url, f"{len(rows)} months")
    return True


def update_annual():
    url = URL["yearly_extract"]
    try:
        d = json.loads(fetch(url))
    except Exception as e:
        record("yearly_extract", False, url, str(e)); return False
    path = os.path.join(ARCH, "hko_annual.csv")
    header, _ = read_csv(path)
    rows = []
    annual_cols = [("annual_mean_temp_c" if c == "monthly_mean_temp_c" else c) for c in MONTHLY_COLS]
    for r in d["stn"]["yearData"]:
        if not str(r[0]).strip().isdigit():
            continue
        row = {"year": int(r[0])}
        for i, v in enumerate(r[1:14]):
            val, flag = clean_value(v)
            row[annual_cols[i]] = val
            if i == 9 and flag == "trace":
                row["rainfall_flag"] = "trace"
        rows.append(row)
    old_n = len(read_csv(path)[1])
    if len(rows) < max(130, old_n):
        record("yearly_extract", False, url, f"unexpected row count {len(rows)} (previous {old_n}); previous file kept"); return False
    write_csv(path, header, rows)
    record("yearly_extract", True, url, f"{len(rows)} years")
    return True


# ---------------- forecasts ----------------
def iso_from_hko(ts):
    # "2026-12-04T11:30:00+08:00" -> "2026-12-04 11:30 HKT"
    m = re.match(r"(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})", ts or "")
    return f"{m.group(1)} {m.group(2)} HKT" if m else ts


def update_9day():
    try:
        en = json.loads(fetch(URL["fnd"].format(lang="en")))
        tc = json.loads(fetch(URL["fnd"].format(lang="tc")))
    except Exception as e:
        record("forecast_9day", False, URL["fnd"].format(lang="en"), str(e)); return None
    tcm = {x["forecastDate"]: x for x in tc.get("weatherForecast", [])}
    rows = []
    for x in en.get("weatherForecast", []):
        d = x["forecastDate"]; t = tcm.get(d, {})
        rows.append([f"{d[:4]}-{d[4:6]}-{d[6:]}", int(x["forecastMintemp"]["value"]), int(x["forecastMaxtemp"]["value"]),
                     x.get("PSR", ""), x.get("forecastWeather", ""), t.get("forecastWeather", ""),
                     x.get("week", ""), t.get("week", "")])
    if len(rows) < 9:
        record("forecast_9day", False, URL["fnd"].format(lang="en"), f"only {len(rows)} days"); return None
    issued = iso_from_hko(en.get("updateTime"))
    record("forecast_9day", True, URL["fnd"].format(lang="en"), f"issued {issued}")
    # Keep the standalone copy in its original (richer) schema, with the full official fields.
    days = []
    for x in en.get("weatherForecast", []):
        d = x["forecastDate"]; t = tcm.get(d, {})
        days.append({
            "forecast_date": f"{d[:4]}-{d[4:6]}-{d[6:]}",
            "weekday_en": x.get("week", ""), "weekday_tc": t.get("week", ""),
            "forecast_min_temp_c": int(x["forecastMintemp"]["value"]), "forecast_max_temp_c": int(x["forecastMaxtemp"]["value"]),
            "forecast_min_rh_pct": (x.get("forecastMinrh") or {}).get("value"), "forecast_max_rh_pct": (x.get("forecastMaxrh") or {}).get("value"),
            "PSR": x.get("PSR", ""), "forecast_weather_en": x.get("forecastWeather", ""), "forecast_weather_tc": t.get("forecastWeather", ""),
            "forecast_wind_en": x.get("forecastWind", ""), "forecast_wind_tc": t.get("forecastWind", ""),
        })
    with open(os.path.join(DATA, "hko_forecast_9day.json"), "w", encoding="utf-8") as f:
        json.dump({"source_url_en": URL["fnd"].format(lang="en"), "source_url_tc": URL["fnd"].format(lang="tc"),
                   "updateTime": en.get("updateTime"),
                   "generalSituation_en": en.get("generalSituation", ""), "generalSituation_tc": tc.get("generalSituation", ""),
                   "retrieved_hkt": hkt_str(), "days": days}, f, ensure_ascii=False, indent=1)
    return {"rows": rows, "issued": issued}


def update_current():
    out = {}
    try:
        en = json.loads(fetch(URL["rhrread"].format(lang="en")))
        tc = json.loads(fetch(URL["rhrread"].format(lang="tc")))
        def pick(d, key, place="Hong Kong Observatory"):
            for x in d.get(key, {}).get("data", []):
                if x.get("place") == place:
                    return x.get("value")
            return None
        out["report_issued"] = iso_from_hko(en.get("updateTime"))
        out["hko_temp_c"] = pick(en, "temperature")
        out["hko_rh_pct"] = pick(en, "humidity")
        record("current_weather_report", True, URL["rhrread"].format(lang="en"), f"issued {out['report_issued']}")
    except Exception as e:
        record("current_weather_report", False, URL["rhrread"].format(lang="en"), str(e))
    try:
        w_en = json.loads(fetch(URL["warnsum"].format(lang="en")))
        if not w_en:
            out["warnings_en"] = "No weather warnings or signals in force."
            out["warnings_tc"] = "現時沒有天氣警告或信號生效。"
        else:
            names_en = [v.get("name", k) for k, v in w_en.items()]
            w_tc = json.loads(fetch(URL["warnsum"].format(lang="tc")))
            names_tc = [v.get("name", k) for k, v in w_tc.items()]
            out["warnings_en"] = "Warnings/signals in force: " + "; ".join(names_en) + "."
            out["warnings_tc"] = "生效的警告／信號：" + "；".join(names_tc) + "。"
        record("warning_summary", True, URL["warnsum"].format(lang="en"))
    except Exception as e:
        record("warning_summary", False, URL["warnsum"].format(lang="en"), str(e))
    return out


# ---------------- outlook pages ----------------
class TextExtractor(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.skip = 0
    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
        if tag in ("br", "p", "div", "li", "tr", "td", "h1", "h2", "h3"):
            self.parts.append("\n")
    def handle_endtag(self, tag):
        if tag in ("script", "style") and self.skip:
            self.skip -= 1
        if tag in ("p", "div", "li", "tr", "td"):
            self.parts.append("\n")
    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)
    def text(self):
        return "".join(self.parts)


def visible_lines(html):
    # drop HTML comments so hidden/retired content is not treated as current
    html = re.sub(r"<!--.*?-->", "", html, flags=re.S)
    p = TextExtractor(); p.feed(html)
    return [l.strip() for l in p.text().split("\n") if l.strip()]


def parse_expecting(lines, lang):
    """Parse 'Hong Kong is expecting: 1. <cat> temperature 2. <cat> rainfall'.

    HKO puts the category and the variable in one text node, e.g.
    'above-normal temperature' / '氣溫高於正常'. Only known categories are
    accepted; anything unexpected returns None (reported as a failure)."""
    key = "Hong Kong is expecting" if lang == "en" else "預料香港"
    try:
        i = next(k for k, l in enumerate(lines) if key in l)
    except StopIteration:
        return None
    seg = [s for s in lines[i + 1:i + 9] if s not in ("1.", "2.")]
    res = {}
    if lang == "en":
        cats = ["near-normal", "near normal", "above-normal", "above normal", "below-normal", "below normal",
                "normal to above-normal", "normal to above normal", "normal to below-normal", "normal to below normal"]
        cats.sort(key=len, reverse=True)
        for s in seg:
            for var in ("temperature", "rainfall"):
                if s.lower().endswith(" " + var):
                    cat = s[: -len(var)].strip()
                    if cat.lower() in cats:
                        res[var] = cat
    else:
        cats = ["接近正常", "高於正常", "低於正常", "正常至偏多", "正常至偏少", "正常至偏高", "正常至偏低",
                "偏多", "偏少", "偏高", "偏低", "正常"]
        for s in seg:
            for var, word in (("temperature", "氣溫"), ("rainfall", "雨量")):
                if s.startswith(word):
                    cat = s[len(word):].strip()
                    if cat in cats:
                        res[var] = cat
    return res if len(res) == 2 else None


def find_period(lines, kind, lang):
    if kind == "month":
        pat = r"Monthly Forecast for ([A-Z][a-z]+ \d{4})$" if lang == "en" else r"^(\d{4}年\d{1,2}月)預報$"
    else:
        pat = r"Seasonal Forecast for (.+)$" if lang == "en" else r"^(.+?)季度預報（(.+)）$"
    for l in lines:
        m = re.search(pat, l)
        if m and "will be available" not in l and "公佈" not in l:
            if kind == "season" and lang == "tc":
                return f"{m.group(1)}（{m.group(2)}）"
            return m.group(1)
    return None


def find_assessment(lines, lang):
    for l in lines:
        m = re.search(r"Assessment \(as of ([^)]+)\)" if lang == "en" else r"評估（([^）]+)）", l)
        if m:
            return m.group(1)
    return None


MONTHS_EN = {m: i for i, m in enumerate(["January","February","March","April","May","June","July","August","September","October","November","December"], 1)}


def to_iso_date(s):
    if not s:
        return None
    m = re.match(r"(\d{1,2}) (\w+) (\d{4})", s)
    if m and m.group(2) in MONTHS_EN:
        return f"{int(m.group(3)):04d}-{MONTHS_EN[m.group(2)]:02d}-{int(m.group(1)):02d}"
    m = re.match(r"(\d{4})年(\d{1,2})月(\d{1,2})日", s)
    if m:
        return f"{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    return s


def update_outlooks(previous):
    products = {p["product"]: p for p in previous.get("products", [])}
    for kind, product in (("month", "Monthly Forecast"), ("season", "Seasonal Forecast")):
        got = {}
        for lang in ("en", "tc"):
            url = URL[kind].format(lang=lang)
            try:
                lines = visible_lines(fetch(url))
                cat = parse_expecting(lines, lang)
                period = find_period(lines, kind, lang)
                assessed = find_assessment(lines, lang)
                if not cat:
                    raise RuntimeError("could not parse categories")
                got[lang] = {"cat": cat, "period": period, "assessed": assessed, "lines": lines}
                record(f"{kind}_forecast_{lang}", True, url, f"period {period}")
            except Exception as e:
                record(f"{kind}_forecast_{lang}", False, url, str(e))
        if "en" in got and "tc" in got:
            p = dict(products.get(product, {}))
            p["product"] = product
            if got["en"]["period"]:
                p["valid_period"] = got["en"]["period"] if kind == "month" else got["en"]["period"]
            if got["tc"]["period"]:
                p["valid_period_tc"] = got["tc"]["period"]
            a = to_iso_date(got["en"]["assessed"])
            if a:
                p["assessment_date"] = a
            for var in ("temperature", "rainfall"):
                old = p.get(var, {}) or {}
                p[var] = {"en": got["en"]["cat"][var], "tc": got["tc"]["cat"][var], "numeric_range": old.get("numeric_range")}
            if kind == "season":
                # cold days sentence, only if present
                txt_en = " ".join(got["en"]["lines"])
                m = re.search(r"number of cold days in Hong Kong this winter is expected to be ([^,]+), at about (\d+) to (\d+) days", txt_en)
                txt_tc = " ".join(got["tc"]["lines"])
                mtc = re.search(r"寒冷天氣日數(正常至偏少|正常至偏多|接近正常|正常|偏少|偏多)，約(\d+)至(\d+)日", txt_tc)
                if m and mtc:
                    old = p.get("cold_days", {}) or {}
                    p["cold_days"] = dict(old)
                    p["cold_days"].update({"en": f"{m.group(1)}, about {m.group(2)} to {m.group(3)} days",
                                           "tc": f"{mtc.group(1)}，約{mtc.group(2)}至{mtc.group(3)}日",
                                           "range_days": [int(m.group(2)), int(m.group(3))]})
                else:
                    p.pop("cold_days", None)
            p["source_url_en"] = URL[kind].format(lang="en")
            p["source_url_tc"] = URL[kind].format(lang="tc")
            p["retrieved_hkt"] = hkt_str()
            products[product] = p
    # Annual outlook: only use visible content. If HKO shows only "will be available", mark it.
    ann = dict(products.get("Annual Outlook", {}))
    vis = {}
    for lang in ("en", "tc"):
        url = URL["anlf"].format(lang=lang)
        try:
            lines = visible_lines(fetch(url))
            vis[lang] = lines
            record(f"annual_outlook_{lang}", True, url)
        except Exception as e:
            record(f"annual_outlook_{lang}", False, url, str(e))
    if "en" in vis:
        txt = " ".join(vis["en"])
        m = re.search(r"annual outlook for (\d{4}) will be available in ([A-Za-z]+ \d{4})", txt)
        has_table = "Annual rainfall in Hong Kong" in txt
        if m and not has_table:
            ann["visible_status_en"] = f"The annual outlook for {m.group(1)} will be available in {m.group(2)}."
            if "tc" in vis:
                mt = re.search(r"(\d{4})年全年展望將於([^。]+?)發佈", " ".join(vis["tc"]))
                if mt:
                    ann["visible_status_tc"] = f"{mt.group(1)} 年全年展望將於 {mt.group(2)} 發佈。"
            if ann:
                ann["display_status"] = "not_currently_shown"
        elif has_table:
            ann["display_status"] = "shown"
            # parse visible table
            def after(label, lines):
                for j, l in enumerate(lines):
                    if l == label:
                        return lines[j + 1:j + 3]
                return []
            rf = after("Annual rainfall in Hong Kong", vis["en"])
            tc_ = after("Number of tropical cyclones", vis["en"])
            tp = after("Annual mean temperature in Hong Kong", vis["en"])
            if rf:
                rng = re.findall(r"\d+", " ".join(rf[1:2]))
                ann["annual_rainfall"] = {"en": " ".join(rf), "tc": (ann.get("annual_rainfall") or {}).get("tc", ""),
                                          "range_mm": [int(x) for x in rng[:2]] if len(rng) >= 2 else None}
        products["Annual Outlook"] = ann
    order = ["Monthly Forecast", "Seasonal Forecast", "Annual Outlook"]
    return {"note": previous.get("note", ""), "products": [products[k] for k in order if k in products]}


# ---------------- rebuild site JSON ----------------
def fnum(v):
    try:
        return float(v)
    except Exception:
        return None


def r1(v):
    return None if v is None else round(v, 1)


def linreg(xs, ys):
    n = len(xs)
    xm = sum(xs) / n; ym = sum(ys) / n
    sxx = sum((x - xm) ** 2 for x in xs)
    sxy = sum((x - xm) * (y - ym) for x, y in zip(xs, ys))
    b = sxy / sxx
    return b, ym - b * xm


def trend(rows, col, y0, y1):
    pts = [(int(r["year"]), fnum(r[col])) for r in rows if y0 <= int(r["year"]) <= y1 and fnum(r[col]) is not None]
    b, a0 = linreg([p[0] for p in pts], [p[1] for p in pts])
    return {"from": y0, "to": y1, "n": len(pts), "slope_per_decade": round(b * 10, 3), "intercept": a0, "slope": b,
            "y_at_from": round(a0 + b * y0, 3), "y_at_to": round(a0 + b * y1, 3)}


def rebuild_site_json(fc, current, outlooks):
    path = os.path.join(DATA, "history_forecast.json")
    site = json.load(open(path, encoding="utf-8"))
    _, daily = read_csv(os.path.join(ARCH, "hko_daily.csv"))
    _, monthly = read_csv(os.path.join(ARCH, "hko_monthly.csv"))
    _, annual = read_csv(os.path.join(ARCH, "hko_annual.csv"))

    # observed-through = last date with a daily max/mean/min value
    obs_dates = [r["date"] for r in daily if any(r.get(c, "") for c in ("daily_max_temp_c", "daily_mean_temp_c", "daily_min_temp_c"))]
    observed_through = max(obs_dates)

    site["annual"]["rows"] = [[int(r["year"]), r1(fnum(r["annual_mean_temp_c"])), r1(fnum(r["mean_daily_max_temp_c"])),
                               r1(fnum(r["mean_daily_min_temp_c"])), r1(fnum(r["total_rainfall_mm"])),
                               r1(fnum(r["absolute_daily_max_temp_c"])), r1(fnum(r["absolute_daily_min_temp_c"]))] for r in annual]
    site["monthly"]["rows"] = [[int(r["year"]), int(r["month"]), r1(fnum(r["monthly_mean_temp_c"])),
                                0.0 if r["total_rainfall_mm"] == "Trace" else r1(fnum(r["total_rainfall_mm"])),
                                r1(fnum(r["mean_daily_max_temp_c"])), r1(fnum(r["mean_daily_min_temp_c"]))] for r in monthly]

    od = datetime.date.fromisoformat(observed_through)
    start_recent = (od.replace(day=1) - datetime.timedelta(days=62)).replace(day=1).isoformat()
    recent = []
    for r in daily:
        if start_recent <= r["date"] <= observed_through:
            rf = r["total_rainfall_mm"]
            recent.append([r["date"], r1(fnum(r["daily_max_temp_c"])), r1(fnum(r["daily_mean_temp_c"])), r1(fnum(r["daily_min_temp_c"])),
                           0.0 if rf == "Trace" else r1(fnum(rf)), "trace" if rf == "Trace" else ""])
    site["recent_daily"]["rows"] = recent

    # December extremes and daily values
    dec = [r for r in daily if r["date"][5:7] == "12" and r["date"] <= observed_through]
    by_year = {}
    for r in dec:
        by_year.setdefault(int(r["date"][:4]), []).append(r)
    rows = []
    for y in sorted(by_year):
        g = by_year[y]
        def ext(col, fn):
            vals = [(fnum(r[col]), r["date"][5:]) for r in g if fnum(r[col]) is not None]
            if not vals:
                return None, []
            v = fn(x[0] for x in vals)
            return r1(v), [d for x, d in vals if x == v]
        mx, mxd = ext("daily_max_temp_c", max)
        mn, mnd = ext("daily_mean_temp_c", max)
        lo, lod = ext("daily_min_temp_c", min)
        rows.append([y, mx, mxd, mn, mnd, lo, lod, sum(1 for r in g if fnum(r["daily_max_temp_c"]) is not None)])
    site["december_extremes_by_year"]["rows"] = rows
    site["december_daily"]["rows"] = [[r["date"], r1(fnum(r["daily_max_temp_c"])), r1(fnum(r["daily_mean_temp_c"])), r1(fnum(r["daily_min_temp_c"]))] for r in dec]

    site["trend_lines"] = {
        "annual_mean_temp_1885_2025": trend(annual, "annual_mean_temp_c", 1885, 2025),
        "annual_mean_temp_1996_2025": trend(annual, "annual_mean_temp_c", 1996, 2025),
        "annual_rainfall_1884_2025": trend(annual, "total_rainfall_mm", 1884, 2025),
    }

    # year-to-date rainfall for the year of observed_through (computed from daily data)
    ytd = 0.0
    for r in daily:
        if r["date"][:4] == observed_through[:4] and r["date"] <= observed_through:
            v = r["total_rainfall_mm"]
            if v == "Trace" or v == "":
                continue
            ytd += float(v)
    site["year_to_date"] = dict(site.get("year_to_date", {}))
    site["year_to_date"].update({"year": int(observed_through[:4]), "through": observed_through, "rainfall_mm": round(ytd, 1)})

    if fc:
        site["forecast_9day"]["rows"] = fc["rows"]
        site["meta"]["forecast_issued"] = fc["issued"]
    if outlooks:
        site["outlooks"] = outlooks
    cur = dict(site.get("current", {}))
    for k, v in (current or {}).items():
        if v is not None:
            cur[k] = v
    site["current"] = cur
    site["meta"]["observed_through"] = observed_through
    run_time = hkt_str()
    site["meta"]["retrieved_hkt"] = run_time
    site["meta"]["last_auto_update_hkt"] = run_time
    failed = sorted({re.sub(r"_(en|tc)$", "", k) for k, v in status["products"].items() if not v.get("ok")})
    site["meta"]["update_failed_products"] = failed
    site["meta"]["auto_update"] = {
        "method": "Scheduled GitHub Action (.github/workflows/update-data.yml) running scripts/update_data.py",
        "schedule_hkt": "07:17, 10:17, 13:17, 16:17, 19:17, 22:17 HKT daily",
        "status_file": "data/update_status.json",
    }

    site["briefing"] = build_briefing(site, daily)
    site["sources"] = build_sources(site)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(site, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)
    return site


# ---------------- briefing (computed comparisons labelled) ----------------
def fmt_date_en(iso):
    d = datetime.date.fromisoformat(iso)
    return f"{d.day} {d.strftime('%B %Y')}"


def fmt_date_tc(iso):
    d = datetime.date.fromisoformat(iso)
    return f"{d.year} 年 {d.month} 月 {d.day} 日"


def build_briefing(site, daily):
    rec = site.get("december_records", {})
    stmt_date = rec.get("date")
    items_en, items_tc = [], []
    # December record statement (only while the statement date is within the latest December)
    if stmt_date and observed_same_december(stmt_date, site["meta"]["observed_through"]):
        items_en.append(f"On {fmt_date_en(stmt_date)} the daily maximum at the Observatory headquarters was {rec['daily_max_c']}°C. HKO statement (press weather bulletin, {rec['bulletin_time_hkt'].replace('18:45 HKT, 3 Dec 2026','18:45 HKT, 3 December')}): this is the highest so far on record since 1884 for December. The previous December record was {rec['previous_december_max_c']}°C ({' and '.join(fmt_date_en(x) for x in rec['previous_december_max_dates'])}).")
        items_tc.append(f"{fmt_date_tc(stmt_date)}，天文台總部每日最高氣溫 {rec['daily_max_c']}°C。天文台表述（新聞稿天氣稿，12 月 3 日 18:45）：這是自 1884 年以來十二月的最高紀錄；之前的十二月紀錄為 {rec['previous_december_max_c']}°C（{'及 '.join(fmt_date_tc(x) for x in rec['previous_december_max_dates'])}）。")
        # computed daily-mean comparison for December
        dec = [r for r in daily if r["date"][5:7] == "12" and fnum(r["daily_mean_temp_c"]) is not None]
        cur = next((r for r in dec if r["date"] == stmt_date), None)
        if cur:
            v = fnum(cur["daily_mean_temp_c"])
            others = sorted([(fnum(r["daily_mean_temp_c"]), r["date"]) for r in dec if r["date"] != stmt_date], reverse=True)
            higher = [o for o in others if o[0] > v]
            if not higher and others:
                pv, pd_ = others[0]
                items_en.append(f"The daily mean on the same day was {v:.1f}°C. Computed here from HKO daily data: this is above {pv:.1f}°C on {fmt_date_en(pd_)}, the previous highest December daily mean. The HKO bulletin confirmed the daily maximum record only.")
                items_tc.append(f"同日每日平均氣溫 {v:.1f}°C。本研究以天文台每日數據計算：這高於 {fmt_date_tc(pd_)} 的 {pv:.1f}°C，即之前最高的十二月每日平均氣溫。天文台新聞稿只確認了每日最高氣溫的紀錄。")
            elif higher:
                hv, hd = higher[0]
                items_en.append(f"The daily mean on {fmt_date_en(stmt_date)} was {v:.1f}°C. Computed here: the highest December daily mean on record is {hv:.1f}°C ({fmt_date_en(hd)}).")
                items_tc.append(f"{fmt_date_tc(stmt_date)} 的每日平均氣溫為 {v:.1f}°C。本研究計算：歷來最高的十二月每日平均氣溫為 {hv:.1f}°C（{fmt_date_tc(hd)}）。")
    # early-December average comparison (computed), kept only while observed data is still in that December
    if stmt_date and observed_same_december(stmt_date, site["meta"]["observed_through"]):
        sd = datetime.date.fromisoformat(stmt_date)
        obs = datetime.date.fromisoformat(site["meta"]["observed_through"])
        if sd.day == 3:
            vals_by_year = {}
            for r in daily:
                if r["date"][5:7] == "12" and 1 <= int(r["date"][8:10]) <= 3 and fnum(r["daily_mean_temp_c"]) is not None:
                    vals_by_year.setdefault(int(r["date"][:4]), []).append(fnum(r["daily_mean_temp_c"]))
            avgs = sorted([(sum(v) / 3, y) for y, v in vals_by_year.items() if len(v) == 3], reverse=True)
            if avgs and avgs[0][1] == sd.year and len(avgs) > 1:
                (a0, y0), (a1, y1) = avgs[0], avgs[1]
                if a0 == a1:
                    ties = [y for a, y in avgs if a == a0 and y != y0]
                    items_en.append(f"The average daily mean for 1–3 December {y0} was {a0:.1f}°C, equal to {', '.join(str(t) for t in ties)} for the same dates since 1884 (computed here from HKO daily data).")
                    items_tc.append(f"{y0} 年 12 月 1–3 日的平均每日平均氣溫為 {a0:.1f}°C，與 1884 年以來同期的 {'、'.join(str(t) for t in ties)} 年相同（本研究以天文台每日數據計算）。")
                else:
                    items_en.append(f"The average daily mean for 1–3 December {y0} was {a0:.1f}°C, the highest for those dates since 1884 (computed here from HKO daily data; next was {a1:.1f}°C in {y1}).")
                    items_tc.append(f"{y0} 年 12 月 1–3 日的平均每日平均氣溫為 {a0:.1f}°C，是 1884 年以來同期最高（本研究以天文台每日數據計算；其次為 {y1} 年的 {a1:.1f}°C）。")
    # current
    cur = site.get("current", {})
    if cur.get("hko_temp_c") is not None:
        t_ = cur.get("report_issued", "")
        m = re.match(r"(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})", t_)
        when_en = f"{m.group(2)} HKT on {fmt_date_en(m.group(1))}" if m else t_
        when_tc = f"{fmt_date_tc(m.group(1))} {m.group(2)}" if m else t_
        rh = f", relative humidity {cur['hko_rh_pct']}%" if cur.get("hko_rh_pct") is not None else ""
        rht = f"，相對濕度 {cur['hko_rh_pct']}%" if cur.get("hko_rh_pct") is not None else ""
        items_en.append(f"Current Weather Report at {when_en}: Observatory {cur['hko_temp_c']}°C{rh}. {cur.get('warnings_en','')}".strip())
        items_tc.append(f"{when_tc} 的天氣報告：天文台 {cur['hko_temp_c']}°C{rht}。{cur.get('warnings_tc','')}".strip())
    # 9-day summary
    fc = site["forecast_9day"]["rows"]
    if fc:
        issued = site["meta"].get("forecast_issued", "")
        m = re.match(r"(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})", issued)
        iss_en = f"issued {m.group(2)} HKT, {fmt_date_en(m.group(1))}" if m else issued
        iss_tc = f"{fmt_date_tc(m.group(1))} {m.group(2)} 發出" if m else issued
        first4 = fc[:4]
        lo = min(r[1] for r in first4); hi = max(r[2] for r in first4)
        cold = min(fc, key=lambda r: (r[1], r[2]))
        d0 = datetime.date.fromisoformat(first4[0][0]); d1 = datetime.date.fromisoformat(first4[-1][0])
        lo_hi = max(r[1] for r in first4); mx_lo = min(r[2] for r in first4); mx_hi = max(r[2] for r in first4)
        rng = lambda a, b: f"{a}" if a == b else f"{a}–{b}"
        items_en.append(f"9-day forecast ({iss_en}): forecast lows of {rng(lo, lo_hi)}°C and highs of {rng(mx_lo, mx_hi)}°C on {d0.day}–{d1.day} {d1.strftime('%B')}; the lowest forecast minimum is {cold[1]}°C (forecast high {cold[2]}°C) on {fmt_date_en(cold[0])}.")
        items_tc.append(f"九日預報（{iss_tc}）：{d0.month} 月 {d0.day}–{d1.day} 日預報最低 {rng(lo, lo_hi)}°C、最高 {rng(mx_lo, mx_hi)}°C；預報最低的一日為 {fmt_date_tc(cold[0])}，最低 {cold[1]}°C、最高 {cold[2]}°C。")
    # outlooks
    ps = {p["product"]: p for p in site.get("outlooks", {}).get("products", [])}
    parts_en, parts_tc = [], []
    mf = ps.get("Monthly Forecast")
    if mf:
        parts_en.append(f"HKO Monthly Forecast for {mf.get('valid_period')}: temperature {mf['temperature']['en']}, rainfall {mf['rainfall']['en']}.")
        parts_tc.append(f"天文台{mf.get('valid_period_tc','')}月預報：氣溫{mf['temperature']['tc']}，雨量{mf['rainfall']['tc']}。")
    sf = ps.get("Seasonal Forecast")
    if sf:
        cd_en = f", cold days {sf['cold_days']['en']}" if sf.get("cold_days") else ""
        cd_tc = f"，寒冷天氣日數{sf['cold_days']['tc']}" if sf.get("cold_days") else ""
        parts_en.append(f"Seasonal Forecast for {sf.get('valid_period')}: temperature {sf['temperature']['en']}, rainfall {sf['rainfall']['en']}{cd_en}.")
        parts_tc.append(f"{sf.get('valid_period_tc','')}季度預報：氣溫{sf['temperature']['tc']}，雨量{sf['rainfall']['tc']}{cd_tc}。")
    if parts_en:
        items_en.append(" ".join(parts_en)); items_tc.append(" ".join(parts_tc))
    an = ps.get("Annual Outlook")
    ytd = site.get("year_to_date")
    if an and ytd and an.get("annual_rainfall", {}).get("range_mm"):
        lo, hi = an["annual_rainfall"]["range_mm"]
        inside = lo <= ytd["rainfall_mm"] <= hi
        note_en = "" if an.get("display_status") != "not_currently_shown" else " (This outlook is no longer shown on the HKO Annual Outlook page, which says the next annual outlook will be available later.)"
        note_tc = "" if an.get("display_status") != "not_currently_shown" else "（天文台全年展望頁面現已不再顯示此展望，並表示下一次全年展望稍後發佈。）"
        items_en.append(f"Rainfall accumulated in {ytd['year']} to {fmt_date_en(ytd['through'])}: {ytd['rainfall_mm']:.1f} mm, {'inside' if inside else 'outside'} the {lo}–{hi} mm range in HKO’s Annual Outlook for {ytd['year']}.{note_en}")
        items_tc.append(f"截至 {fmt_date_tc(ytd['through'])}，{ytd['year']} 年累積雨量 {ytd['rainfall_mm']:.1f} 毫米，{'在' if inside else '不在'}天文台 {ytd['year']} 年全年展望的 {lo}–{hi} 毫米範圍之內。{note_tc}")
    return {"en": items_en, "tc": items_tc}


def observed_same_december(stmt_date, observed_through):
    return stmt_date[:7] == observed_through[:7] and observed_through >= stmt_date


def build_sources(site):
    """Sources table = products fetched by this run (with this run's retrieval time),
    followed by static reference sources (marked "static": true, not refreshed by the job)."""
    src = []
    prods = status["products"]
    label = {
        "daily_element": ("HKO Daily Data for Single Element (daily values for the year)", "單一氣象元素的每日數據（該年每日數據）"),
        "daily_extract": ("HKO Daily Extract (daily values for the month)", "每日數據摘錄（該月每日數據）"),
        "monthly_extract": ("HKO Monthly Extract of Meteorological Observations, 1884 onwards", "每月氣象觀測數據摘錄，1884 年起"),
        "yearly_extract": ("HKO Yearly Extract of Meteorological Observations, 1884 onwards", "每年氣象觀測數據摘錄，1884 年起"),
        "forecast_9day": ("9-day weather forecast (English and Traditional Chinese)", "九天天氣預報（英文及繁體中文）"),
        "current_weather_report": ("Current Weather Report", "本港地區天氣報告"),
        "warning_summary": ("Warning Summary", "天氣警告一覽"),
        "month_forecast": ("Monthly Forecast", "月預報"),
        "season_forecast": ("Seasonal Forecast", "季度預報"),
        "annual_outlook": ("Annual Outlook", "全年展望"),
        "obs_current_report_rhrread": ("Current Weather Report: UV index, district rainfall, regional temperatures, lightning occurrence (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "本港地區天氣報告：紫外線指數、分區雨量、各區氣溫、閃電（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"),
        "obs_local_forecast_flw": ("Local Weather Forecast (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "本港地區天氣預報（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"),
        "obs_warning_summary_warnsum": ("Weather Warning Summary (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "天氣警告一覽（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"),
        "obs_warning_info": ("Detailed Weather Warning Information (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "詳細天氣警告資訊（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"),
        "obs_special_tips_swt": ("Special Weather Tips (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "特別天氣提示（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"),
        "obs_visibility_ltmv": ("Latest 10-minute mean visibility (LTMV; English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "最新十分鐘平均能見度（LTMV；英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"),
        "obs_lightning_lhl": ("Cloud-to-ground and cloud-to-cloud lightning counts by region (LHL; English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "各區雲對地及雲間閃電次數（LHL；英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"),
        "obs_yesterday_ryes": ("Yesterday's Weather and Radiation Level Report (RYES), per station, including environmental gamma radiation dose rate (English and Traditional Chinese); loaded live in the browser, snapshot as fallback", "昨日天氣及輻射水平報告（RYES），各氣象站，包括環境伽瑪輻射劑量率（英文及繁體中文）；瀏覽器直接讀取最新數據，快照作後備"),
        "obs_heat_index_hkhi": ("Hong Kong Heat Index: 10 most recent 10-minute means (CSV, English and Traditional Chinese); snapshot", "香港暑熱指數：最近十個十分鐘平均（CSV，英文及繁體中文）；快照"),
        "obs_wbgt": ("Wet Bulb Globe Temperature: 10 most recent 60-minute means (CSV, English and Traditional Chinese); snapshot", "濕球黑球溫度：最近十個六十分鐘平均（CSV，英文及繁體中文）；快照"),
        "obs_tides": ("Hourly heights of astronomical tides (HHOT) and times and heights of astronomical high and low tides (HLT), 14 tide stations, current and next month; loaded live in the browser, snapshot as fallback", "每小時天文潮汐高度（HHOT）及天文漲潮和退潮的時間和高度（HLT），14 個潮汐站，本月及下月；瀏覽器直接讀取最新數據，快照作後備"),
        "obs_radar": ("HKO radar image list used by the official radar pages (official radar image URLs with HKT frame times; images are hotlinked from HKO, not stored)", "天文台雷達圖像頁面所用的雷達圖像清單（官方雷達圖像網址及香港時間；圖像直接由天文台載入，本站不儲存）"),
    }
    seen = {}
    for key, info in prods.items():
        base = re.sub(r"_(en|tc)$", "", key)
        base2 = re.sub(r"_\d{4,6}$", "", base)
        if base in seen:  # en/tc pair of the same product -> one row, keep the English URL
            row = seen[base]
            if not info.get("ok"):
                row["content_en"] += " [one language failed, previous data kept]"
                row["content_tc"] += "［其中一種語言更新失敗，保留先前數據］"
            continue
        lab = label.get(base2) or label.get(base) or (key, key)
        m = re.search(r"_(\d{4,6})$", base)
        suffix_en = suffix_tc = ""
        if m:
            v = m.group(1)
            suffix_en = f", {v[:4]}" + (f"-{v[4:]}" if len(v) == 6 else "")
            suffix_tc = f"，{v[:4]} 年" + (f" {int(v[4:])} 月" if len(v) == 6 else "")
        detail = info.get("detail", "")
        ok = "" if info.get("ok") else " [update failed, previous data kept]"
        okt = "" if info.get("ok") else "［更新失敗，保留先前數據］"
        det_en = detail if detail and info.get("ok") and not detail.startswith("period") else ""
        det_tc = det_en
        m2 = re.fullmatch(r"(\d+) (months|years)", det_en)
        if m2:
            det_tc = f"{m2.group(1)} 個月" if m2.group(2) == "months" else f"{m2.group(1)} 年"
        m3 = re.fullmatch(r"issued (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) HKT", det_en)
        if m3:
            dd = datetime.date.fromisoformat(m3.group(1))
            det_tc = f"{dd.year} 年 {dd.month} 月 {dd.day} 日 {m3.group(2)} 發出"
        row = {"url": info["url"], "content_en": lab[0] + suffix_en + (f" — {det_en}" if det_en else "") + ok,
               "content_tc": lab[1] + suffix_tc + (f" — {det_tc}" if det_tc else "") + okt,
               "retrieved_hkt": info["retrieved_hkt"], "auto_updated": True}
        seen[base] = row
        src.append(row)
    for s in site.get("sources", []):
        if s.get("static"):
            src.append(s)
    return src


def main():
    status["run_started_hkt"] = hkt_str()
    update_daily()
    update_monthly()
    update_annual()
    fc = update_9day()
    current = update_current()
    prev_outlooks = json.load(open(os.path.join(DATA, "history_forecast.json"), encoding="utf-8")).get("outlooks", {})
    outlooks = update_outlooks(prev_outlooks)
    site = rebuild_site_json(fc, current, outlooks)
    # Station-level data for the map: latest station observations and station climate series.
    # Failures keep the previous station data (handled inside station_data) and are reported here.
    try:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import station_data
        station_data.update_station_data()
        for k, v in station_data.status["products"].items():
            if k.startswith("station_climate_"):
                continue  # summarised below
            status["products"]["stations_" + k] = v
        clim = {k: v for k, v in station_data.status["products"].items() if k.startswith("station_climate_")}
        if clim:
            bad = sorted(k[len("station_climate_"):] for k, v in clim.items() if not v["ok"])
            status["products"]["stations_climate_series"] = {
                "ok": not bad,
                "url": station_data.URL["individual_day"].format(s="<STN>", y="<YYYY>"),
                "retrieved_hkt": hkt_str(),
                "detail": f"{len(clim)} station climate files" + (f"; failed (previous data kept): {', '.join(bad)}" if bad else ""),
            }
        for e in station_data.status["errors"]:
            if not e.startswith("station_climate_"):
                status["errors"].append("stations: " + e)
        bad = [k for k, v in clim.items() if not v["ok"]]
        if bad:
            status["errors"].append(f"stations: climate series failed for {len(bad)} station(s): " +
                                    ", ".join(sorted(k[len('station_climate_'):] for k in bad)))
    except Exception as e:  # noqa
        status["errors"].append(f"stations: station data update failed: {e}")

    # Official observation products for the Observations / Warnings / Radar / Tides sections
    # (UV index, visibility, lightning, tides, local forecast, warnings, special tips, regional rainfall and
    # temperature, yesterday's weather and radiation, Hong Kong Heat Index, WBGT, radar image list).
    # Snapshot: data/observations.json. Failures keep the previous snapshot for that product.
    try:
        import observations_data
        obs_status, obs_errors, obs = observations_data.update_observations(DATA)
        for k, v in obs_status.items():
            status["products"]["obs_" + k] = v
        status["errors"].extend("observations: " + e for e in obs_errors)
        # The Local Weather Forecast in the briefing comes from flw; refresh it from the snapshot just taken.
        flw = (obs.get("products") or {}).get("local_forecast_flw")
        if flw and not flw.get("snapshot_kept_from_previous") and obs_status.get("local_forecast_flw", {}).get("ok"):
            cur = dict(site.get("current", {}))
            for lang, suffix in (("en", "en"), ("tc", "tc")):
                f = flw.get(lang) or {}
                if f.get("forecastDesc"):
                    cur["local_forecast_" + suffix] = f["forecastDesc"]
                if f.get("outlook"):
                    cur["outlook_" + suffix] = f["outlook"]
                if f.get("updateTime"):
                    cur["local_forecast_issued"] = iso_from_hko(f["updateTime"])
            site["current"] = cur
        site["sources"] = build_sources(site)
        with open(os.path.join(DATA, "history_forecast.json"), "w", encoding="utf-8") as f:
            json.dump(site, f, ensure_ascii=False, separators=(",", ":"))
    except Exception as e:  # noqa
        status["errors"].append(f"observations: observation snapshot failed: {e}")

    status["run_finished_hkt"] = hkt_str()
    status["observed_through"] = site["meta"]["observed_through"]
    with open(os.path.join(DATA, "update_status.json"), "w", encoding="utf-8") as f:
        json.dump(status, f, ensure_ascii=False, indent=1)
    if status["errors"]:
        print("Completed with errors (previous data kept for failed products):")
        for e in status["errors"]:
            print("  -", e)
        return 2
    print("All products updated. Observed through", site["meta"]["observed_through"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
