"""Daily job collector. Uses only free public job APIs that need no key or account.

It gathers a wide set of jobs for everyone who uses the app and labels each one
(full-time? needs experience? senior? volunteer?). Each person's own filters and
ranking happen in their browser, using their own resume.

Run:  python scripts/fetch_jobs.py      Writes docs/jobs.json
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
    if value in (None, ""):
        return ""
    try:
        if isinstance(value, (int, float)) or str(value).isdigit():
            v = float(value)
            if v > 1e12:
                v /= 1000
            return datetime.fromtimestamp(v, tz=timezone.utc).strftime("%Y-%m-%d")
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")[:19]).strftime("%Y-%m-%d")
    except Exception:
        try:
            from email.utils import parsedate_to_datetime
            return parsedate_to_datetime(str(value)).strftime("%Y-%m-%d")
        except Exception:
            return ""


def money(lo, hi, period="", cur="USD"):
    try:
        lo, hi = float(lo or 0), float(hi or 0)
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


def pay_number(pay):
    """Rough yearly pay, for sorting. 0 if unknown."""
    nums = [float(n.replace(",", "")) for n in re.findall(r"[\d,]+(?:\.\d+)?", pay or "")]
    if not nums:
        return 0
    v = min(nums)
    if "k" in (pay or "").lower() and v < 1000:
        v *= 1000
    return round(v * 2080) if "/hr" in (pay or "") else round(v)


US_OK = re.compile(r"(^|[^a-z])(us|usa|u\.s\.?|united states|america|americas|north america|worldwide|anywhere|global|remote)([^a-z]|$)")


def us_friendly(loc):
    loc = (loc or "").strip().lower()
    return (not loc) or bool(US_OK.search(loc))


# ---------- labels: full-time / experience / senior / volunteer ----------

FULL_TIME = re.compile(r"\bfull[\s-]?time\b|\bpermanent\b", re.I)
PART_TIME = re.compile(r"\bpart[\s-]?time\b|\bprn\b|\bper diem\b|\bseasonal\b|\bon[\s-]?call\b|\bflexible hours\b", re.I)
NUM = r"(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)"
EXP_YEARS = re.compile(
    rf"(?:at least|minimum(?: of)?|min\.?)?\s*{NUM}\s*(?:\+|plus)?\s*(?:(?:-|–|to|or)\s*{NUM}\s*)?(?:years?|yrs?)['’]?\s*"
    r"(?:of\s+)?(?:[\w/&-]+\s+){0,4}?(?:experience|exp\b)", re.I)
EXP_WORDS = re.compile(r"\bexperience (?:is )?required\b|\brequires? (?:prior |previous )?experience\b|"
                       r"\bproven (?:track record|experience)\b|\bexperienced (?:professional|technician|analyst|engineer)\b", re.I)
SENIOR_LEVELS = re.compile(r"senior|mid[\s-]?(?:senior|level|weight)|experienced|lead|manager|director|executive|expert", re.I)
ENTRY = re.compile(r"entry[\s-]?level|no experience|junior|\bjr\.?\b|intern(ship)?\b|trainee|apprentice|we will train|will train|student", re.I)


def labels(title, jtype, text, level):
    both = title + " " + text
    lowered = " " + title.lower() + " "
    full = bool(FULL_TIME.search(jtype)) or (not jtype and bool(FULL_TIME.search(both)))
    part = bool(PART_TIME.search(jtype)) or bool(PART_TIME.search(both))
    senior = (any(w in lowered for w in CONFIG["seniorWords"]) and "shift lead" not in lowered) or \
        bool(level and SENIOR_LEVELS.search(level))
    needs_exp = senior or bool(EXP_YEARS.search(text)) or bool(EXP_WORDS.search(text))
    return {
        "fullTime": full and not part,
        "partTime": part,
        "needsExp": needs_exp,
        "senior": senior,
        "entry": bool(ENTRY.search(both + " " + (level or ""))) and not senior,
        "volunteer": bool(re.search(r"\bvolunteer|\bunpaid\b", title + " " + jtype, re.I)),
    }


def job(source, title, company, url, *, location="", remote=False, date="", pay="", jtype="",
        desc="", lat=None, lon=None, source_url="", level=""):
    title = strip_html(title)
    text = strip_html(desc)
    jtype = (jtype or "").replace("_", "-").lower()
    j = {
        "id": hashlib.sha1(f"{source}|{url}".encode()).hexdigest()[:12],
        "title": title,
        "company": strip_html(company) or "Unknown company",
        "url": url,
        "location": re.sub(r"(,\s*)+", ", ", strip_html(location)).strip(", ") or ("Remote" if remote else ""),
        "remote": bool(remote),
        "posted": iso(date),
        "pay": pay,
        "payYear": pay_number(pay),
        "type": jtype,
        "desc": text[:500],
        "source": source,
        "sourceUrl": source_url,
        "lat": lat,
        "lon": lon,
    }
    j.update(labels(title, jtype, text, level or ""))
    return j


# ---------- remote feeds ----------

def remotive():
    data = get("https://remotive.com/api/remote-jobs")  # once a day, as Remotive asks
    return [job("Remotive", j["title"], j["company_name"], j["url"], remote=True,
                location=j.get("candidate_required_location") or "Remote", date=j.get("publication_date"),
                pay=j.get("salary") or "", jtype=j.get("job_type"), desc=j.get("description"),
                source_url="https://remotive.com")
            for j in data.get("jobs", []) if us_friendly(j.get("candidate_required_location"))]


def remoteok():
    return [job("Remote OK", j.get("position"), j.get("company"), j.get("url"), remote=True,
                location=j.get("location") or "Remote", date=j.get("date"),
                pay=money(j.get("salary_min"), j.get("salary_max")),
                desc=" ".join(j.get("tags") or []) + " " + (j.get("description") or ""),
                source_url="https://remoteok.com")
            for j in get("https://remoteok.com/api")[1:] if us_friendly(j.get("location"))]


def jobicy():
    data = get("https://jobicy.com/api/v2/remote-jobs?count=100&geo=usa")
    return [job("Jobicy", j["jobTitle"], j["companyName"], j["url"], remote=True,
                location=j.get("jobGeo") or "USA", date=j.get("pubDate"),
                pay=money(j.get("salaryMin"), j.get("salaryMax"), j.get("salaryPeriod"), j.get("salaryCurrency")),
                jtype=", ".join(j.get("jobType") or []),
                desc=(j.get("jobLevel") or "") + " " + (j.get("jobExcerpt") or "") + " " + strip_html(j.get("jobDescription")),
                level=j.get("jobLevel") or "", source_url="https://jobicy.com")
            for j in data.get("jobs", [])]


def himalayas():
    seen, out = set(), []
    for word in CONFIG["poolSearches"]:
        try:
            data = get("https://himalayas.app/jobs/api/search?country=US&q=" + urllib.parse.quote(word))
        except Exception as e:
            print(f"    himalayas '{word}' skipped: {e}", file=sys.stderr)
            continue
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
                           desc=" ".join(j.get("seniority") or []) + " " + (j.get("excerpt") or "") + " " + strip_html(j.get("description")),
                           level=" ".join(j.get("seniority") or []), source_url="https://himalayas.app"))
        time.sleep(1.5)
    return out


def arbeitnow():
    data = get("https://www.arbeitnow.com/api/job-board-api")
    return [job("Arbeitnow", j["title"], j["company_name"], j["url"], remote=True,
                location=j.get("location") or "Remote", date=j.get("created_at"),
                jtype=", ".join(j.get("job_types") or []), desc=j.get("description"),
                source_url="https://www.arbeitnow.com")
            for j in data.get("data", []) if j.get("remote") and us_friendly(j.get("location"))]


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
    towns = CONFIG.get("towns", {})
    keep, by_key, by_url = [], {}, {}
    for j in results:
        if not j["title"] or not j["url"] or not j["url"].startswith("http"):
            continue
        if j["posted"]:
            try:
                if datetime.fromisoformat(j["posted"]).replace(tzinfo=timezone.utc).timestamp() < cutoff:
                    continue
            except ValueError:
                pass
        if not j["remote"] and j["lat"] is None:  # local job with only a town name: look it up
            hit = next((t for t in towns if t.lower() in j["location"].lower()), None)
            if hit:
                j["lat"], j["lon"] = towns[hit]
        if not j["remote"] and j["lat"] is None:
            continue  # on-site job we can't place on a map: nobody could tell if it's near them
        if j["lat"] is not None:
            j["lat"], j["lon"] = round(j["lat"], 4), round(j["lon"], 4)
        j["firstSeen"] = old.get(j["id"], {}).get("firstSeen", today)
        key = norm(j["company"]) + "|" + norm(j["title"]) + "|" + ("remote" if j["remote"] else norm(j["location"]))
        dup = by_key.get(key) or by_url.get(j["url"])
        if dup:  # same job from two places: keep one, with the most info
            if not dup["pay"] and j["pay"]:
                dup["pay"], dup["payYear"] = j["pay"], j["payYear"]
            if j["source"] != dup["source"] and j["source"] not in dup.setdefault("alsoOn", []):
                dup["alsoOn"].append(j["source"])
            continue
        by_key[key] = j
        by_url[j["url"]] = j
        keep.append(j)

    keep.sort(key=lambda j: j["posted"] or "", reverse=True)
    out = {
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "sources": status,
        "careerAreas": CONFIG.get("careerAreas", []),
        "jobs": keep,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    local = sum(1 for j in keep if not j["remote"])
    print(f"Saved {len(keep)} jobs ({local} on-site, {len(keep) - local} remote), "
          f"{OUT.stat().st_size // 1024} KB, to {OUT}")
    if not any(s["ok"] for s in status.values()):
        sys.exit("Every job source failed.")


if __name__ == "__main__":
    main()
