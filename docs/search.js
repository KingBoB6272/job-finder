// Job labels (same rules as the daily robot) and the "Search now" live search.
// Only sources that allow a browser to read them, need no key, and don't forbid it.
(function () {
  "use strict";

  // ---------- labels: full-time / experience / senior / manager / degree / license ----------
  const FULL_TIME = /\bfull[\s-]?time\b|\bpermanent\b/i;
  const PART_TIME = /\bpart[\s-]?time\b|\bprn\b|\bper diem\b|\bseasonal\b|\bon[\s-]?call\b|\bflexible hours\b/i;
  const NUM = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten)";
  const EXP_YEARS = new RegExp(`(?:at least|minimum(?: of)?|min\\.?)?\\s*${NUM}\\s*(?:\\+|plus)?\\s*(?:(?:-|–|to|or)\\s*${NUM}\\s*)?(?:years?|yrs?)['’]?\\s*(?:of\\s+)?(?:[\\w/&-]+\\s+){0,4}?(?:experience|exp\\b)`, "i");
  const EXP_WORDS = /\bexperience (?:is )?required\b|\brequires? (?:prior |previous )?experience\b|\bproven (?:track record|experience)\b|\bexperienced (?:professional|technician|analyst|engineer)\b/i;
  const SENIOR_TITLE = /\b(senior|sr\.?|principal|staff|architect|head of|vp|vice president|tier (?:iii|3)|level 3|lead engineer|team lead|chief)\b/i;
  const MANAGER = /\b(manager|supervisor|director|superintendent|principal|head of|chief|foreman|vice president|vp)\b/i;
  const ENTRY = /entry[\s-]?level|no experience|junior|\bjr\.?\b|intern(ship)?\b|trainee|apprentice|we will train|will train|student/i;
  const DEGREE = /\b(bachelor'?s|master'?s|ph\.?d|doctorate|b\.?s\.?n|associate'?s degree|college degree|(?:4|four)[\s-]year degree|degree (?:is )?required|degree in|b\.?[as]\.? degree)\b/i;
  const LICENSES = [
    ["CDL", /\bcdl\b|commercial driver'?s? licen[cs]e/i, /\bcdl\b/i],
    ["Nursing (RN)", /\bregistered nurse\b|\brn licen[cs]e|\bactive rn\b/i, /\bregistered nurse\b|\brn\b/i],
    ["Nursing (LPN)", /\blpn\b|licensed practical nurse/i, /\blpn\b|licensed practical/i],
    ["CNA", /\bcna\b|certified nursing assistant/i, /\bcna\b|nursing assistant/i],
    ["Teaching", /educator licen[cs]e|teaching licen[cs]e|teacher certification|teaching certificate/i, /(?<!assistant )(?<!substitute )\bteacher\b(?!\s+(?:assistant|aide))/i],
    ["Pharmacy", /pharmacist licen[cs]e|pharmacy technician certification|\bcpht?\b/i, /\bpharmacist\b/i],
    ["Cosmetology", /cosmetology licen[cs]e/i, /\bcosmetologist\b|\bhair stylist\b/i],
    ["Insurance", /(insurance|producer) licen[cs]e/i, /\blicensed (insurance )?agent\b/i],
    ["Real estate", /real estate licen[cs]e/i, /\brealtor\b/i],
    ["Medical (MD/NP/PA)", /\b(md|do|np|pa-c)\b licen[cs]e|board certified/i, /\bphysician\b|nurse practitioner|physician assistant|\bmd\b/i],
  ];
  const LICENSE_NAMES = LICENSES.map((l) => l[0]);

  function needsDegree(text) {
    return text.split(/(?<=[.;•\n])\s+/).some((s) => DEGREE.test(s) && !/prefer|or equivalent|a plus|bonus|not required/i.test(s));
  }
  function labels(title, jtype, text, level) {
    const both = title + " " + text, low = " " + title.toLowerCase() + " ";
    let full = FULL_TIME.test(jtype) || (!jtype && FULL_TIME.test(both));
    let part = PART_TIME.test(jtype) || PART_TIME.test(both);
    // Hours written as a code in the title: "... - Days - FT" / "- PT" / "- PRN".
    if (/(^|[\s\-–(/])FT($|[\s\-–)/])/.test(title)) { full = true; part = false; }
    else if (/(^|[\s\-–(/])(PT|PRN)($|[\s\-–)/])/.test(title)) part = true;
    const senior = (SENIOR_TITLE.test(title) && !low.includes("shift lead")) || !!(level && /senior|mid|experienced|lead|manager|director|executive|expert/i.test(level));
    return {
      fullTime: full && !part, partTime: part,
      needsExp: senior || EXP_YEARS.test(text) || EXP_WORDS.test(text),
      senior, manager: MANAGER.test(title) && !low.includes("shift lead"),
      needsDegree: needsDegree(text),
      license: LICENSES.filter(([, inText, inTitle]) => inTitle.test(title) || inText.test(text)).map((l) => l[0]),
      entry: ENTRY.test(both + " " + (level || "")) && !senior,
      volunteer: /\bvolunteer|\bunpaid\b/i.test(title + " " + jtype),
    };
  }

  // ---------- helpers ----------
  const parser = new DOMParser();   // inert: never runs scripts or loads images from job text
  const strip = (s) => {
    s = String(s || ""); if (!/[<&]/.test(s)) return s.replace(/\s+/g, " ").trim();
    const doc = parser.parseFromString(s.replace(/<(br|p|li|div)\b/gi, " <$1"), "text/html");
    return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
  };
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const iso = (v) => {
    if (v == null || v === "") return "";
    const n = Number(v);
    const d = !isNaN(n) && String(v).trim() !== "" ? new Date(n > 1e12 ? n : n * 1000) : new Date(v);
    return isNaN(d) ? "" : d.toISOString().slice(0, 10);
  };
  function money(lo, hi, period) {
    lo = +lo || 0; hi = +hi || 0; if (!lo && !hi) return "";
    const hourly = /^hour/i.test(period || "") || (Math.max(lo, hi) > 0 && Math.max(lo, hi) < 300);
    const f = (v) => hourly ? "$" + v.toFixed(2).replace(/\.00$/, "") : v >= 1000 ? "$" + Math.round(v / 1000) + "k" : "$" + v;
    return (lo && hi && lo !== hi ? f(lo) + "–" + f(hi) : f(lo || hi)) + (hourly ? "/hr" : "/yr");
  }
  async function hash(s) {
    const b = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
    return [...new Uint8Array(b)].slice(0, 6).map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  function place(loc, towns) {
    const n = norm(loc);
    const hit = Object.keys(towns || {}).sort((a, b) => b.length - a.length).find((t) => n.includes(norm(t)));
    return hit ? towns[hit] : null;
  }
  async function job(source, title, company, url, o = {}) {
    title = strip(title); const text = strip(o.desc).slice(0, 400), jtype = String(o.jtype || "").replace(/_/g, "-").toLowerCase();
    const j = {
      id: await hash(source + "|" + url), title, company: strip(company) || "Unknown company", url,
      location: strip(o.location) || (o.remote ? "Remote" : ""), remote: !!o.remote, posted: iso(o.date),
      pay: o.pay || "", payYear: 0, type: jtype, desc: text, source, sourceUrl: o.sourceUrl || "",
      lat: o.lat ?? null, lon: o.lon ?? null,
      ...labels(title, jtype, text, o.level || ""),
    };
    return j;
  }
  async function getJSON(url, ms = 15000) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal, headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } finally { clearTimeout(timer); }
  }
  const usFriendly = (loc) => !loc || /(^|[^a-z])(us|usa|u\.s\.?|united states|america|americas|north america|worldwide|anywhere|global|remote)([^a-z]|$)/i.test(loc);

  // ---------- readers ----------
  const readers = {
    async remoteok() {
      const d = await getJSON("https://remoteok.com/api");
      return Promise.all(d.slice(1).filter((j) => usFriendly(j.location)).map((j) => job("Remote OK", j.position, j.company, j.url,
        { remote: true, location: j.location || "Remote", date: j.date, pay: money(j.salary_min, j.salary_max), desc: (j.tags || []).join(" ") + " " + (j.description || ""), sourceUrl: "https://remoteok.com" })));
    },
    async jobicy(words) {
      const out = [];
      for (const w of [""].concat(words.slice(0, 3))) {
        const d = await getJSON("https://jobicy.com/api/v2/remote-jobs?count=50&geo=usa" + (w ? "&tag=" + encodeURIComponent(w) : ""));
        for (const j of d.jobs || []) out.push(await job("Jobicy", j.jobTitle, j.companyName, j.url, { remote: true, location: j.jobGeo || "USA", date: j.pubDate,
          pay: money(j.salaryMin, j.salaryMax, j.salaryPeriod), jtype: (j.jobType || []).join(", "), level: j.jobLevel || "",
          desc: (j.jobLevel || "") + " " + (j.jobExcerpt || "") + " " + (j.jobDescription || ""), sourceUrl: "https://jobicy.com" }));
      }
      return out;
    },
    async smartrecruiters(b) {
      const d = await getJSON(`https://api.smartrecruiters.com/v1/companies/${b.id}/postings?limit=100` + (b.city ? "&city=" + encodeURIComponent(b.city) : ""));
      return Promise.all((d.content || []).map((j) => { const l = j.location || {};
        return job(b.name, j.name, (j.company || {}).name || b.name, `https://jobs.smartrecruiters.com/${b.id}/${j.id}`, { location: l.fullLocation || l.city, remote: !!l.remote,
          date: j.releasedDate, jtype: (j.typeOfEmployment || {}).label, level: (j.experienceLevel || {}).label,
          desc: [(j.experienceLevel || {}).label, (j.function || {}).label, (j.department || {}).label].filter(Boolean).join(" "),
          lat: l.latitude ? +l.latitude : null, lon: l.longitude ? +l.longitude : null, sourceUrl: `https://jobs.smartrecruiters.com/${b.id}` }); }));
    },
    async greenhouse(b) {
      const d = await getJSON(`https://boards-api.greenhouse.io/v1/boards/${b.id}/jobs?content=true`);
      return Promise.all((d.jobs || []).map((j) => job(b.name, j.title, b.name, j.absolute_url, { location: (j.location || {}).name, remote: /remote/i.test((j.location || {}).name || ""),
        date: j.updated_at, desc: strip(j.content), sourceUrl: `https://boards.greenhouse.io/${b.id}` })));
    },
    async lever(b) {
      const d = await getJSON(`https://api.lever.co/v0/postings/${b.id}?mode=json`);
      return Promise.all(d.map((j) => job(b.name, j.text, b.name, j.hostedUrl, { location: (j.categories || {}).location, remote: j.workplaceType === "remote",
        date: j.createdAt, jtype: (j.categories || {}).commitment, desc: j.descriptionPlain, sourceUrl: `https://jobs.lever.co/${b.id}` })));
    },
    async ashby(b) {
      const d = await getJSON(`https://api.ashbyhq.com/posting-api/job-board/${b.id}`);
      return Promise.all((d.jobs || []).filter((j) => j.isListed !== false).map((j) => job(b.name, j.title, b.name, j.jobUrl, { location: j.location, remote: !!j.isRemote,
        date: j.publishedAt, jtype: j.employmentType, desc: j.descriptionPlain, sourceUrl: `https://jobs.ashbyhq.com/${b.id}` })));
    },
    async paylocity(b) {
      const d = await getJSON(`https://recruiting.paylocity.com/recruiting/v2/api/feed/jobs/${b.id}`);
      return Promise.all((d.jobs || []).map((j) => { const l = j.jobLocation || {};
        return job(b.name, j.title || j.jobTitle, b.name, j.displayUrl || j.applyUrl || `https://recruiting.paylocity.com/Recruiting/Jobs/Details/${j.jobId}`,
          { location: [l.city || j.locationName || b.city, l.state].filter(Boolean).join(", "), date: j.publishedDate, jtype: j.employmentType, desc: j.description,
            sourceUrl: `https://recruiting.paylocity.com/recruiting/jobs/All/${b.id}` }); }));
    },
  };

  // Turn a job-board link someone pastes into {type, id}.
  function parseBoard(url) {
    const u = String(url || "").trim();
    const pats = [
      ["greenhouse", /(?:boards|job-boards)(?:-api)?\.greenhouse\.io\/(?:v1\/boards\/)?([A-Za-z0-9_-]+)/],
      ["lever", /(?:jobs|api)\.lever\.co\/(?:v0\/postings\/)?([A-Za-z0-9_.-]+)/],
      ["ashby", /(?:jobs|api)\.ashbyhq\.com\/(?:posting-api\/job-board\/)?([A-Za-z0-9_.%-]+)/],
      ["smartrecruiters", /(?:jobs|careers|api)\.smartrecruiters\.com\/(?:v1\/companies\/)?([A-Za-z0-9_-]+)/],
      ["paylocity", /paylocity\.com\/recruiting\/(?:jobs\/All|v2\/api\/feed\/jobs)\/([0-9a-f-]{36})/i],
    ];
    for (const [type, re] of pats) { const m = u.match(re); if (m) return { type, id: decodeURIComponent(m[1]), name: decodeURIComponent(m[1]).replace(/[-_]/g, " ") }; }
    return null;
  }

  // ---------- Search now ----------
  // onStep(done, total, text) is called as it goes. One broken source never stops the rest.
  async function searchNow({ words = [], myBoards = [], liveBoards = [], towns = {}, onStep = () => {} }) {
    const steps = [
      ["Getting the robot's latest list", async () => { const r = await fetch("jobs.json?d=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }, "feed"],
      ["Checking Remote OK", () => readers.remoteok(), "jobs"],
      ["Checking Jobicy for your job titles", () => readers.jobicy(words), "jobs"],
    ];
    const boards = [...liveBoards, ...myBoards].filter((b, i, all) => readers[b.type] && all.findIndex((x) => x.type === b.type && x.id === b.id) === i);
    boards.forEach((b, i) => steps.push([`Checking employer ${i + 1} of ${boards.length}: ${b.name}`, () => readers[b.type](b), "jobs"]));
    let feed = null; const jobs = [], failed = [];
    for (let i = 0; i < steps.length; i++) {
      const [text, run, kind] = steps[i];
      onStep(i, steps.length, text + "…");
      try {
        const got = await run();
        if (kind === "feed") feed = got;
        else for (const j of got) {
          if (!j.title || !/^https?:\/\//.test(j.url)) continue;
          if (!j.remote && j.lat == null) { const p = place(j.location, (feed && feed.towns) || towns); if (!p) continue; [j.lat, j.lon] = p; }
          jobs.push(j);
        }
      } catch (e) { failed.push(text.replace(/^Checking (employer \d+ of \d+: )?/, "")); }
    }
    onStep(steps.length, steps.length, "Done");
    return { feed, jobs, failed, checked: steps.length };
  }

  window.JobSearch = { labels, LICENSE_NAMES, searchNow, parseBoard, norm };
})();
