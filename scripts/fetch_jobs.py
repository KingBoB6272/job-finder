"""Daily job fetcher. Uses only free public job APIs that need no key or account.

Run:  python scripts/fetch_jobs.py
Writes docs/jobs.json, which the web app reads.
"""
import hashlib
import html
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
OUT = ROOT / "docs" / "jobs.json"
UA = "JobFinder/1.0 (personal job search; runs once a day)"
MAX_AGE_DAYS = 45


# ---------- helpers ----------

def get(url, as_json=True):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json, */*"})
    with urllib.request.urlopen(req, timeout=40) as r:
        data = r.read().decode("utf-8-sig", errors="replace")
    return json.loads(data) if as_json else data


def strip_html(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    s = html.unescape(s)
    return re.sub(r"\s+", " ", s).strip()


def iso(value):
    """Turn many date styles into YYYY-MM-DD."""
    if value in (None, ""):
        return ""
    try:
        if isinstance(value, (int, float)) or str(value).isdigit():
            v = float(value)
            if v > 1e12:
                v /= 1000
            return datetime.fromtimestamp(v, tz=timezone.utc).strftime("%Y-%m-%d")
        s = str(value).replace("Z", "+00:00")
        return datetime.fromisoformat(s[:19]).strftime("%Y-%m-%d")
    except Exception:
        try:
            from email.utils import parsedate_to_datetime
            return parsedate_to_datetime(str(value)).strftime("%Y-%m-%d")
        except Exception:
            return ""


def miles(lat1, lon1, lat2, lon2):
    r = 3958.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def money(lo, hi, period="", cur="USD"):
    try:
        lo = float(lo or 0)
        hi = float(hi or 0)
    except (TypeError, ValueError):
        return ""
    if not lo and not hi:
        return ""
    sym = "$" if (cur or "USD").upper() == "USD" else (cur.upper() + " ")
    hourly = (period or "").lower().startswith("hour") or (0 < max(lo, hi) < 300)
    unit = "/hr" if hourly else "/yr"

    def f(v):
        if hourly:
            return f"{sym}{v:,.2f}".replace(".00", "")
        return f"{sym}{v/1000:,.0f}k" if v >= 1000 else f"{sym}{v:,.0f}"
    if lo and hi and lo != hi:
        return f"{f(lo)}–{f(hi)}{unit}"
    return f"{f(lo or hi)}{unit}"


US_OK = re.compile(r"(^|[^a-z])(us|usa|u\.s\.?|united states|america|americas|north america|worldwide|anywhere|global|remote)([^a-z]|$)")


def us_friendly(loc):
    loc = (loc or "").strip().lower()
    return (not loc) or bool(US_OK.search(loc))


FULL_TIME = re.compile(r"\bfull[\s-]?time\b|\bpermanent\b", re.I)
PART_TIME = re.compile(r"\bpart[\s-]?time\b|\bprn\b|\bper diem\b|\bseasonal\b|\bon[\s-]?call\b|\bflexible hours\b", re.I)
# "2+ years of experience", "minimum 3 years experience", "1-2 years' related experience", "at least one year of experience"
NUM = r"(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)"
EXP_YEARS = re.compile(
    rf"(?:at least|minimum(?: of)?|min\.?)?\s*{NUM}\s*(?:\+|plus)?\s*(?:(?:-|–|to|or)\s*{NUM}\s*)?(?:years?|yrs?)['’]?\s*"
    r"(?:of\s+)?(?:[\w/&-]+\s+){0,4}?(?:experience|exp\b)", re.I)
EXP_WORDS = re.compile(r"\bexperience (?:is )?required\b|\brequires? (?:prior |previous )?experience\b|"
                       r"\bproven (?:track record|experience)\b|\bexperienced (?:professional|technician|analyst|engineer)\b", re.I)
SENIOR_LEVELS = re.compile(r"senior|mid[\s-]?(?:senior|level|weight)|experienced|lead|manager|director|executive|expert", re.I)


def hard_block(title, jtype, fulltext, level):
    """Returns why a job is thrown out, or '' to keep it. Rules are switched on in config.json."""
    rules = CONFIG.get("hardFilters", {})
    if rules.get("noFullTime"):
        if FULL_TIME.search(jtype) and not PART_TIME.search(jtype):
            return "full-time"
        if not jtype and FULL_TIME.search(title + " " + fulltext) and not PART_TIME.search(title + " " + fulltext):
            return "full-time"
    if rules.get("noExperienceNeeded"):
        lowered = " " + title.lower() + " "
        if any(w in lowered for w in CONFIG["seniorWords"]) and "shift lead" not in lowered:
            return "senior title"
        if level and SENIOR_LEVELS.search(level):
            return "needs experience"
        if EXP_YEARS.search(fulltext) or EXP_WORDS.search(fulltext):
            return "needs experience"
    return ""


def job(source, title, company, url, *, location="", remote=False, date="", pay="", jtype="",
        desc="", lat=None, lon=None, source_url="", level=""):
    title = strip_html(title)
    company = strip_html(company) or "Unknown company"
    jtype_clean = (jtype or "").replace("_", "-").lower()
    blocked = hard_block(title, jtype_clean, strip_html(desc), level or "")
    return {
        "_block": blocked,
        "id": hashlib.sha1(f"{source}|{url}".encode()).hexdigest()[:12],
        "title": title,
        "company": company,
        "url": url,
        "location": re.sub(r"(,\s*)+", ", ", strip_html(location)).strip(", ") or ("Remote" if remote else ""),
        "remote": bool(remote),
        "posted": iso(date),
        "pay": pay,
        "type": jtype_clean,
        "desc": strip_html(desc)[:600],
        "source": source,
        "sourceUrl": source_url,
        "lat": lat,
        "lon": lon,
    }


# ---------- remote feeds ----------

def remotive():
    seen, out = set(), []
    for word in CONFIG["searchWords"]:
        data = get("https://remotive.com/api/remote-jobs?search=" + urllib.parse.quote(word))
        for j in data.get("jobs", []):
            if j["id"] in seen or not us_friendly(j.get("candidate_required_location")):
                continue
            seen.add(j["id"])
            out.append(job("Remotive", j["title"], j["company_name"], j["url"], remote=True,
                           location=j.get("candidate_required_location") or "Remote",
                           date=j.get("publication_date"), pay=j.get("salary") or "",
                           jtype=j.get("job_type"), desc=j.get("description"),
                           source_url="https://remotive.com"))
        time.sleep(1)
    return out


def remoteok():
    out = []
    for j in get("https://remoteok.com/api")[1:]:
        if not us_friendly(j.get("location")):
            continue
        out.append(job("Remote OK", j.get("position"), j.get("company"), j.get("url"), remote=True,
                       location=j.get("location") or "Remote", date=j.get("date"),
                       pay=money(j.get("salary_min"), j.get("salary_max")),
                       desc=" ".join(j.get("tags") or []) + " " + (j.get("description") or ""),
                       source_url="https://remoteok.com"))
    return out


def jobicy():
    out = []
    data = get("https://jobicy.com/api/v2/remote-jobs?count=100&geo=usa")
    for j in data.get("jobs", []):
        out.append(job("Jobicy", j["jobTitle"], j["companyName"], j["url"], remote=True,
                       location=j.get("jobGeo") or "USA", date=j.get("pubDate"),
                       pay=money(j.get("salaryMin"), j.get("salaryMax"), j.get("salaryPeriod"), j.get("salaryCurrency")),
                       jtype=", ".join(j.get("jobType") or []),
                       desc=(j.get("jobLevel") or "") + " " + (j.get("jobExcerpt") or ""),
                       level=j.get("jobLevel") or "",
                       source_url="https://jobicy.com"))
    return out


def himalayas():
    seen, out = set(), []
    for word in CONFIG["searchWords"]:
        data = get("https://himalayas.app/jobs/api/search?country=US&q=" + urllib.parse.quote(word))
        for j in data.get("jobs", []):
            link = j.get("applicationLink") or j.get("guid")
            restr = ", ".join(j.get("locationRestrictions") or [])
            if link in seen or not us_friendly(restr):
                continue
            seen.add(link)
            out.append(job("Himalayas", j["title"], j["companyName"], link, remote=True,
                           location=restr or "Remote", date=j.get("pubDate"),
                           pay=money(j.get("minSalary"), j.get("maxSalary"), j.get("salaryPeriod"), j.get("currency")),
                           jtype=j.get("employmentType"),
                           desc=" ".join(j.get("seniority") or []) + " " + (j.get("excerpt") or ""),
                           level=" ".join(j.get("seniority") or []),
                           source_url="https://himalayas.app"))
        time.sleep(1)
    return out


def arbeitnow():
    out = []
    data = get("https://www.arbeitnow.com/api/job-board-api")
    for j in data.get("data", []):
        if not j.get("remote") or not us_friendly(j.get("location")):
            continue
        out.append(job("Arbeitnow", j["title"], j["company_name"], j["url"], remote=True,
                       location=j.get("location") or "Remote", date=j.get("created_at"),
                       jtype=", ".join(j.get("job_types") or []), desc=j.get("description"),
                       source_url="https://www.arbeitnow.com"))
    return out


# ---------- local employer boards ----------

def smartrecruiters(emp):
    out, offset = [], 0
    city = "&city=" + urllib.parse.quote(emp["city"]) if emp.get("city") else ""
    while True:
        data = get(f"https://api.smartrecruiters.com/v1/companies/{emp['id']}/postings?limit=100&offset={offset}{city}")
        for j in data.get("content", []):
            loc = j.get("location") or {}
            out.append(job(emp["name"], j["name"], (j.get("company") or {}).get("name") or emp["name"],
                           f"https://jobs.smartrecruiters.com/{emp['id']}/{j['id']}",
                           location=loc.get("fullLocation") or loc.get("city", ""),
                           remote=bool(loc.get("remote")), date=j.get("releasedDate"),
                           jtype=(j.get("typeOfEmployment") or {}).get("label", ""),
                           desc=" ".join(filter(None, [(j.get("experienceLevel") or {}).get("label"),
                                                       (j.get("function") or {}).get("label"),
                                                       (j.get("department") or {}).get("label")])),
                           level=(j.get("experienceLevel") or {}).get("label", ""),
                           lat=float(loc["latitude"]) if loc.get("latitude") else None,
                           lon=float(loc["longitude"]) if loc.get("longitude") else None,
                           source_url=f"https://jobs.smartrecruiters.com/{emp['id']}"))
        offset += 100
        if offset >= data.get("totalFound", 0) or offset >= 2000:
            return out
        time.sleep(0.5)


def greenhouse(emp):
    data = get(f"https://boards-api.greenhouse.io/v1/boards/{emp['id']}/jobs?content=true")
    return [job(emp["name"], j["title"], emp["name"], j["absolute_url"],
                location=(j.get("location") or {}).get("name", ""), date=j.get("updated_at"),
                desc=html.unescape(j.get("content") or ""),
                source_url=f"https://boards.greenhouse.io/{emp['id']}") for j in data.get("jobs", [])]


def lever(emp):
    data = get(f"https://api.lever.co/v0/postings/{emp['id']}?mode=json")
    return [job(emp["name"], j["text"], emp["name"], j["hostedUrl"],
                location=(j.get("categories") or {}).get("location", ""),
                remote=(j.get("workplaceType") == "remote"), date=j.get("createdAt"),
                jtype=(j.get("categories") or {}).get("commitment", ""), desc=j.get("descriptionPlain"),
                source_url=f"https://jobs.lever.co/{emp['id']}") for j in data]


def rss(emp):
    root = ET.fromstring(get(emp["url"], as_json=False).encode("utf-8"))
    return [job(emp["name"], it.findtext("title"), emp["name"], it.findtext("link"),
                location=emp.get("city", ""), date=it.findtext("pubDate"), desc=it.findtext("description"),
                source_url=emp["url"]) for it in root.iter("item")]


# ---------- scoring ----------

def has(text, words):
    return [w for w in words if w in text]


def score(j):
    title = " " + j["title"].lower() + " "
    text = title + " " + j["desc"].lower() + " " + j["type"]
    s, why = 0, []
    strong = has(title, CONFIG["titleStrong"])
    medium = has(title, CONFIG["titleMedium"])
    if strong:
        s += 50; why.append("job title matches IT support")
    elif medium:
        s += 25; why.append("job title is tech related")
    skills = has(text, CONFIG["skills"])
    if skills:
        s += min(20, 4 * len(skills)); why.append("uses your skills: " + ", ".join(skills[:4]))
    if has(text, CONFIG["entryWords"]):
        s += 10; why.append("entry level friendly")
    if "part" in j["type"] or "part-time" in text or "part time" in text:
        s += 10; why.append("part-time")
    elif "full" in j["type"]:
        s -= 5
    senior = [w for w in has(title, CONFIG["seniorWords"]) if not ("lead" in w and "shift" in title)]
    if senior or has(text, ["5+ years", "7+ years", "10+ years"]):
        s -= 35; why.append("may want more experience")
    if j.get("local"):
        s += 15; why.append("close to home")
    if not strong and not medium:
        s = min(s, 20)  # not a tech job: keep it, but low on the list
    j["score"] = max(0, min(100, s))
    j["why"] = why


def place(j):
    home = CONFIG["home"]
    if j["lat"] is not None and j["lon"] is not None:
        d = miles(home["lat"], home["lon"], j["lat"], j["lon"])
        j["miles"] = round(d, 1)
        j["local"] = (not j["remote"]) and d <= CONFIG["radiusMiles"]
    else:
        towns = CONFIG["localTowns"]
        hit = next((t for t in towns if t.lower() in j["location"].lower()), None)
        j["miles"] = round(miles(home["lat"], home["lon"], *towns[hit]), 1) if hit else None
        j["local"] = (not j["remote"]) and bool(hit) and j["miles"] <= CONFIG["radiusMiles"]
    j.pop("lat", None); j.pop("lon", None)


def norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


# ---------- main ----------

def main():
    results, status = [], {}
    feeds = {"remotive": remotive, "remoteok": remoteok, "jobicy": jobicy, "himalayas": himalayas,
             "arbeitnow": arbeitnow}
    tasks = [(name, fn) for name, fn in feeds.items() if CONFIG["sources"].get(name)]
    makers = {"smartrecruiters": smartrecruiters, "greenhouse": greenhouse, "lever": lever, "rss": rss}
    for emp in CONFIG["employers"]:
        tasks.append((emp["name"], lambda e=emp: makers[e["type"]](e)))

    for name, fn in tasks:
        try:
            found = fn()
            results += found
            status[name] = {"ok": True, "count": len(found)}
            print(f"  OK   {name}: {len(found)} jobs")
        except Exception as e:  # one broken feed never stops the others
            status[name] = {"ok": False, "error": str(e)[:200]}
            print(f"  FAIL {name}: {e}", file=sys.stderr)

    old = {}
    if OUT.exists():
        try:
            old = {j["id"]: j for j in json.loads(OUT.read_text(encoding="utf-8")).get("jobs", [])}
        except Exception:
            pass

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    cutoff = datetime.now(timezone.utc).timestamp() - MAX_AGE_DAYS * 86400
    keep, by_key, by_url = [], {}, {}
    removed = {}
    for j in results:
        if not j["title"] or not j["url"]:
            continue
        why_out = j.pop("_block", "")
        if why_out:  # hard filter: never shown
            removed[why_out] = removed.get(why_out, 0) + 1
            continue
        place(j)
        score(j)
        if not j["local"] and (not j["remote"] or j["score"] < 30):
            continue  # far-away on-site jobs and weak remote matches are dropped
        if j["posted"]:
            try:
                if datetime.fromisoformat(j["posted"]).replace(tzinfo=timezone.utc).timestamp() < cutoff:
                    continue
            except ValueError:
                pass
        j["firstSeen"] = old.get(j["id"], {}).get("firstSeen", today)
        key = norm(j["company"]) + "|" + norm(j["title"]) + "|" + ("remote" if j["remote"] else norm(j["location"]))
        dup = by_key.get(key) or by_url.get(j["url"])
        if dup:  # same job from two places: keep the one with more info
            if not dup["pay"] and j["pay"]:
                dup["pay"] = j["pay"]
            if j["source"] not in dup.setdefault("alsoOn", []) and j["source"] != dup["source"]:
                dup["alsoOn"].append(j["source"])
            continue
        by_key[key] = j
        by_url[j["url"]] = j
        keep.append(j)

    keep.sort(key=lambda j: (not j["local"], -j["score"], j["posted"] or ""), reverse=False)
    out = {
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "home": CONFIG["home"]["name"],
        "radiusMiles": CONFIG["radiusMiles"],
        "sources": status,
        "careerPages": CONFIG["careerPages"],
        "searchWords": CONFIG["searchWords"],
        "jobType": CONFIG["jobType"],
        "filteredOut": removed,
        "jobs": keep,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    local = sum(1 for j in keep if j["local"])
    print(f"Hard filters removed: {removed}")
    print(f"Saved {len(keep)} jobs ({local} local, {len(keep) - local} remote) to {OUT}")
    if not any(s["ok"] for s in status.values()):
        sys.exit("Every job source failed.")


if __name__ == "__main__":
    main()
