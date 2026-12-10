/* Job Finder. Each person's resume, answers, and saved jobs stay in their own browser
   (and, only if they turn it on, in their own private GitHub sync note). */
"use strict";

// ---------- storage ----------
const STATE_KEY = "jf.state", SYNC_KEY = "jf.sync";
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const blank = () => ({ jobs: {}, profile: { data: {}, t: 0 }, prefs: { data: {}, t: 0 }, settings: { data: {}, t: 0 }, questions: {}, replies: {} });
let state = Object.assign(blank(), load(STATE_KEY, {}));
let sync = load(SYNC_KEY, { token: "", gistId: "", last: 0 });
const saveState = (fromSync) => { localStorage.setItem(STATE_KEY, JSON.stringify(state)); if (!fromSync) scheduleSync(); };
const saveSync = () => localStorage.setItem(SYNC_KEY, JSON.stringify(sync));
const prefs = () => state.prefs.data || {};
const prof = () => state.profile.data || {};

let feed = { jobs: [], careerAreas: [], sources: {} };
let ranked = [];             // jobs after this person's filters, with scores
let filter = "best", mineFilter = "saved", shown = 30;
let draft = null;            // setup form while it's being filled in

// ---------- helpers ----------
const $ = (s) => document.querySelector(s);
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "style") e.style.cssText = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}
function toast(msg, ms = 2600) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), ms);
}
function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  fallbackCopy(text); return Promise.resolve();
}
function fallbackCopy(text) {
  const ta = el("textarea", { style: "position:fixed;opacity:0" }); ta.value = text;
  document.body.append(ta); ta.select(); try { document.execCommand("copy"); } catch {} ta.remove();
}
const copy = (text, what = "Copied") => copyText(text).then(() => toast(what + " ✓"));
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "#");
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function ago(d) {
  if (!d) return "";
  const days = Math.floor((Date.now() - new Date(d + "T12:00:00").getTime()) / 864e5);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`;
}
function miles(a, b, c, d) {
  const r = (x) => (x * Math.PI) / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 7917.6 * Math.asin(Math.sqrt(h));
}
const firstName = () => prof().firstName || "";

// ---------- apply kit ----------
const FIELDS = [
  ["firstName", "First name"], ["lastName", "Last name"], ["phone", "Phone"], ["email", "Email"],
  ["street", "Street address"], ["city", "City"], ["state", "State"], ["zip", "ZIP code"],
  ["linkedin", "LinkedIn or website"],
  ["workHistory", "Work history", 1], ["education", "Education", 1], ["skills", "Skills", 1],
  ["availability", "Availability", 1], ["desiredPay", "Desired pay"], ["startDate", "When can you start?"],
  ["authorized", "Legally allowed to work in the U.S.?"], ["over18", "Are you 18 or older?"],
  ["references", "References", 1], ["whyWork", "Why do you want to work here?", 1],
  ["aboutMe", "Tell us about yourself", 1],
  ["coverTemplate", "Cover note template (use {company}, {title}, {skills})", 1, true],
];
const DEFAULT_WHY = "I'm excited about the chance to work at {company}. I'm dependable, I learn quickly, and I enjoy helping people. I'd work hard and be a great addition to the team.";
const DEFAULT_COVER =
  "Hello {company} hiring team,\n\nI'm applying for the {title} position. {aboutMe}\n\n" +
  "{skills}\n\nThank you for your time. I would welcome the chance to talk.\n\n{firstName} {lastName}\n{phone} | {email}";

function fillIn(text, job) {
  const p = prof();
  return (text || "")
    .replaceAll("{company}", job ? job.company : "your company")
    .replaceAll("{title}", job ? job.title : "this position")
    .replaceAll("{skills}", job ? skillLine(job) : "")
    .replace(/\{(\w+)\}/g, (m, k) => (p[k] != null ? p[k] : ""))
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
function skillHits(job) {
  const text = (" " + job.title + " " + (job.desc || "") + " ").toLowerCase();
  return (prefs().skills || []).filter((s) => {
    const k = s.toLowerCase().trim();
    return k.length > 1 && new RegExp("(^|[^a-z0-9+#])" + esc(k) + "($|[^a-z0-9+#])").test(text);
  });
}
function skillLine(job) {
  const hits = skillHits(job).slice(0, 4);
  return (hits.length
    ? `This role lines up with what I know: ${hits.join(", ")}.`
    : "I learn new things quickly and enjoy helping people.") + " I'm reliable, friendly, and ready to work hard.";
}
const coverNote = (job) => fillIn(prof().coverTemplate || DEFAULT_COVER, job);

function renderKit() {
  const list = $("#kit-list"); list.replaceChildren();
  const p = prof();
  const items = [
    ["Full name", [p.firstName, p.lastName].filter(Boolean).join(" ")],
    ["Full address", [p.street || "", [p.city, p.state].filter(Boolean).join(", ") + (p.zip ? " " + p.zip : "")].filter((s) => s.trim()).join("\n")],
    ...FIELDS.filter((f) => !f[3]).map(([key, label]) => [label, fillIn(key === "whyWork" ? p[key] || DEFAULT_WHY : p[key] || "", null)]),
  ];
  for (const [label, value] of items) {
    list.append(el("div", { class: "kit-item" + (value ? "" : " missing") },
      el("div", { class: "kit-label" }, label),
      el("div", { class: "kit-value" }, value || "Not filled in yet — tap Edit"),
      el("button", { class: "btn primary small", disabled: !value, onclick: () => copy(value, label + " copied") }, "Copy")));
  }
}
function openKitEditor() {
  const box = $("#kit-fields"); box.replaceChildren();
  const p = prof();
  for (const [key, label, long] of FIELDS) {
    const id = "f-" + key;
    const input = long ? el("textarea", { id, name: key }) : el("input", { id, name: key, autocomplete: "off" });
    input.value = p[key] || (key === "coverTemplate" ? DEFAULT_COVER : key === "whyWork" ? DEFAULT_WHY : "");
    box.append(el("label", { for: id }, label), input);
  }
  $("#kit-dialog").showModal();
}
$("#kit-form").addEventListener("submit", (e) => {
  if (e.submitter && e.submitter.value === "save") {
    const data = { ...prof() };
    for (const [key] of FIELDS) data[key] = $("#f-" + key).value.trim();
    state.profile = { data, t: Date.now() }; saveState(); renderKit(); renderHeader(); toast("Saved");
  }
});
$("#kit-edit").onclick = openKitEditor;
$("#kit-ext").onclick = () => {
  const p = { ...prof() }; delete p.coverTemplate;
  p.whyWork = fillIn(p.whyWork || DEFAULT_WHY, null); p.aboutMe = fillIn(p.aboutMe || "", null);
  copy(JSON.stringify({ jobFinderProfile: 1, ...p }), "Info copied for the PC helper");
};

// ---------- setup (welcome + resume) ----------
function showSetup(step) {
  $("#app").hidden = true; $("#setup").hidden = false;
  $("#step-1").hidden = step !== 1; $("#step-2").hidden = step !== 2;
  document.querySelectorAll(".dot").forEach((d, i) => d.classList.toggle("on", i < step));
  window.scrollTo(0, 0);
}
function showApp() { $("#setup").hidden = true; $("#app").hidden = false; }

async function useResumeText(text) {
  if (!text || text.trim().length < 30) { $("#read-status").textContent = "That resume looks empty. Try another file or paste the text."; return; }
  const parsed = Resume.parse(text);
  startDraft(parsed, true);
}
function startDraft(parsed, fromResume) {
  const p = prof(), pr = prefs();
  draft = {
    fromResume,
    parsed,
    wants: new Set(pr.words || []),
    wantOptions: [...new Set([...(pr.words || []), ...(parsed.ideas || [])])],
    skills: new Set(fromResume ? parsed.skills || [] : pr.skills || []),
    skillOptions: [...new Set([...(pr.skills || []), ...(parsed.skills || [])])],
  };
  if (!draft.wants.size) (parsed.ideas || []).slice(0, 2).forEach((w) => draft.wants.add(w));
  $("#p-first").value = parsed.firstName || p.firstName || "";
  $("#p-last").value = parsed.lastName || p.lastName || "";
  $("#p-zip").value = (pr.place && pr.place.zip) || parsed.zip || p.zip || "";
  $("#zip-place").textContent = pr.place && pr.place.zip === $("#p-zip").value ? "📍 " + pr.place.name : "";
  setRadio("hours", pr.hours || "any"); setRadio("where", pr.where || "both");
  $("#p-radius").value = String(pr.radius || 25);
  $("#p-noexp").checked = !!pr.noExp; $("#p-volunteer").checked = pr.volunteer !== false;
  $("#hello").textContent = parsed.firstName ? `Hi ${parsed.firstName}! Check your details` : "Check your details";
  drawPickChips();
  showSetup(2);
  if ($("#p-zip").value.length === 5 && !$("#zip-place").textContent) lookupZip();
}
const setRadio = (name, v) => { const r = document.querySelector(`input[name=${name}][value=${v}]`); if (r) r.checked = true; };
const getRadio = (name) => (document.querySelector(`input[name=${name}]:checked`) || {}).value;

function drawPickChips() {
  const draw = (box, options, picked) => {
    box.replaceChildren(...options.map((o) => el("button", {
      type: "button", class: "pick" + (picked.has(o) ? " on" : ""), "aria-pressed": String(picked.has(o)),
      onclick: () => { picked.has(o) ? picked.delete(o) : picked.add(o); drawPickChips(); },
    }, (picked.has(o) ? "✓ " : "+ ") + o)));
  };
  draw($("#want-chips"), draft.wantOptions, draft.wants);
  draw($("#skill-chips"), draft.skillOptions, draft.skills);
}
function addChip(inputSel, optionsKey, setKey) {
  const v = $(inputSel).value.trim(); if (!v) return;
  if (!draft[optionsKey].includes(v)) draft[optionsKey].unshift(v);
  draft[setKey].add(v); $(inputSel).value = ""; drawPickChips();
}
$("#want-add-btn").onclick = () => addChip("#want-add", "wantOptions", "wants");
$("#skill-add-btn").onclick = () => addChip("#skill-add", "skillOptions", "skills");
$("#want-add").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); addChip("#want-add", "wantOptions", "wants"); } };
$("#skill-add").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); addChip("#skill-add", "skillOptions", "skills"); } };

let zipInfo = null;
async function lookupZip() {
  const zip = $("#p-zip").value.trim();
  zipInfo = null; $("#zip-place").textContent = "";
  if (!/^\d{5}$/.test(zip)) return null;
  $("#zip-place").textContent = "Finding…";
  try {
    const r = await fetch("https://api.zippopotam.us/us/" + zip);
    if (!r.ok) throw new Error();
    const d = await r.json(), pl = d.places[0];
    zipInfo = { zip, name: `${pl["place name"]}, ${pl["state abbreviation"]}`, state: pl["state abbreviation"], stateName: pl.state, lat: +pl.latitude, lon: +pl.longitude };
    $("#zip-place").textContent = "📍 " + zipInfo.name;
    return zipInfo;
  } catch { $("#zip-place").textContent = "Couldn't find that ZIP"; return null; }
}
$("#p-zip").addEventListener("input", () => { if ($("#p-zip").value.length === 5) lookupZip(); });

$("#resume-file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  $("#read-status").textContent = "Reading your resume…";
  try { await useResumeText(await Resume.readFile(f)); $("#read-status").textContent = ""; }
  catch (err) { $("#read-status").textContent = (err && err.message && err.message.length > 20 ? err.message : "Sorry, that file couldn't be read.") + " You can paste the text instead."; }
  e.target.value = "";
};
$("#use-text").onclick = () => useResumeText($("#resume-text").value);
$("#skip-resume").onclick = () => startDraft({ ideas: ["customer service", "retail", "data entry", "warehouse", "IT support", "food service"], skills: [] }, false);
$("#back-1").onclick = () => showSetup(1);

$("#step-2").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!draft.wants.size) { toast("Pick at least one kind of job"); return; }
  const where = getRadio("where");
  let place = prefs().place;
  if (where !== "remote") {
    if (!zipInfo || zipInfo.zip !== $("#p-zip").value.trim()) place = (await lookupZip()) || (place && place.zip === $("#p-zip").value.trim() ? place : null);
    else place = zipInfo;
    if (!place) { toast("Enter your 5-digit ZIP code so we can find jobs near you"); $("#p-zip").focus(); return; }
  }
  const hours = getRadio("hours");
  state.prefs = {
    t: Date.now(),
    data: { words: [...draft.wants], skills: [...draft.skills], place, where, hours, radius: +$("#p-radius").value,
      noExp: $("#p-noexp").checked, volunteer: $("#p-volunteer").checked },
  };
  // Fill the apply kit from the resume, without wiping answers the person already typed.
  const p = { ...prof() }, r = draft.parsed || {};
  const take = (k, v) => { if (v && (draft.fromResume || !p[k])) p[k] = v; };
  take("firstName", $("#p-first").value.trim()); take("lastName", $("#p-last").value.trim());
  for (const k of ["email", "phone", "street", "workHistory", "education", "aboutMe"]) take(k, r[k]);
  take("skills", r.skillsText || [...draft.skills].join(", "));
  if (place) { take("city", r.city || place.name.split(",")[0]); take("state", r.state || place.state); take("zip", r.zip || place.zip); }
  if (!p.availability) p.availability = { part: "Part-time.", full: "Full-time.", any: "Full-time or part-time." }[hours] + " I can work a flexible schedule.";
  if (!p.references) p.references = "Available upon request.";
  if (!p.startDate) p.startDate = "Right away";
  if (!p.whyWork) p.whyWork = DEFAULT_WHY;
  state.profile = { data: p, t: Date.now() };
  saveState();
  draft = null;
  showApp(); refresh(); go("jobs");
  toast(firstName() ? `All set, ${firstName()}! Here are your jobs.` : "All set! Here are your jobs.");
});

// ---------- ranking ----------
const STOP = new Set(["and", "the", "for", "job", "jobs", "work", "a", "an", "of", "in", "to", "or", "time", "part", "full"]);
function rank() {
  const pr = prefs(), words = (pr.words || []).map((w) => w.toLowerCase());
  const home = pr.place;
  const out = [];
  for (const j0 of feed.jobs) {
    const j = { ...j0 };
    // hard filters this person chose
    if (pr.hours === "part" && j.fullTime) continue;
    if (pr.noExp && j.needsExp) continue;
    if (pr.volunteer === false && j.volunteer) continue;
    if (j.remote) { if (pr.where === "local") continue; }
    else {
      if (pr.where === "remote" || !home || j.lat == null) continue;
      j.miles = Math.round(miles(home.lat, home.lon, j.lat, j.lon) * 10) / 10;
      if (j.miles > (pr.radius || 25)) continue;
      j.local = true;
    }
    // how well it fits
    const title = " " + j.title.toLowerCase() + " ", text = title + " " + (j.desc || "").toLowerCase();
    let s = 0, why = [], match = 0;
    for (const w of words) {
      const toks = w.split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t));
      if (title.includes(w)) match = Math.max(match, 50);
      else if (toks.length && toks.every((t) => new RegExp("\\b" + esc(t)).test(title))) match = Math.max(match, 42);
      else if (toks.some((t) => t.length > 2 && new RegExp("\\b" + esc(t)).test(title))) match = Math.max(match, 25);
      else if (text.includes(w)) match = Math.max(match, 12);
    }
    s += match;
    if (match >= 42) why.push("matches the jobs you want");
    j.hits = skillHits(j);
    s += Math.min(20, j.hits.length * 5);
    if (pr.noExp && j.entry) { s += 10; why.push("good for beginners"); }
    if (pr.hours === "part" && j.partTime) { s += 10; why.push("part-time"); }
    if (pr.hours === "full" && j.fullTime) s += 5;
    if (j.local) { s += 15; why.push("close to home"); }
    if (j.pay) s += 3;
    if (match < 25) s = Math.min(s, 22);
    j.score = Math.max(0, Math.min(100, s));
    j.why = why;
    out.push(j);
  }
  ranked = out;
}

// ---------- job cards ----------
const status = (id) => (state.jobs[id] && state.jobs[id].s) || "";
function mark(job, s, force) {
  const cur = state.jobs[job.id];
  const next = !force && cur && cur.s === s ? "" : s;
  const { id, title, company, url, location, pay, remote, miles: mi, source, posted, desc, type } = job;
  state.jobs[job.id] = { s: next, t: Date.now(), job: { id, title, company, url, location, pay, remote, miles: mi, source, posted, type, desc: (desc || "").slice(0, 300) } };
  saveState(); renderJobs(); renderMine(); renderHeader();
  if (!force) toast({ saved: "Saved to My jobs ⭐", hidden: "Hidden. Find it in My jobs → Hidden", applied: "Marked as applied 🎉", queued: "Back in Claude's queue" }[next] || "Undone");
}
const claudeOn = () => !!(state.settings && state.settings.data && state.settings.data.claude);
function quickApply(job) {
  if (claudeOn()) {
    if (status(job.id) === "queued") { go("mine"); pickMine("queued"); return; }
    mark(job, "queued", true);
    const e = state.jobs[job.id];
    e.claude = { status: "waiting", note: "Waiting for Claude", t: Date.now() };
    e.coverNote = coverNote(job);
    saveState(); renderMine();
    if (sync.token) toast("🤖 Sent to Claude's queue. On your PC, tell Claude: \"do my apply queue\".", 5000);
    else { toast("⚠ Saved on this device only. Turn on sync (Settings) so Claude on your PC can see it.", 6000); }
    return;
  }
  const text = coverNote(job);
  copyText(text);
  window.open(safeUrl(job.url), "_blank", "noopener"); // right away, so phones don't block it
  mark(job, "applied", true);
  toast("Cover note copied ✓ Application opened. Paste the note where it asks, then submit it yourself.", 4500);
}

function card(job) {
  const s = status(job.id);
  const sc = job.score;
  const tone = sc == null ? "" : sc >= 55 ? "hi" : sc >= 35 ? "mid" : "lo";
  const note = el("div", { class: "note", hidden: true });
  const hours = job.partTime && !job.fullTime ? "Part-time" : job.fullTime ? "Full-time" : job.type ? job.type.replace(/\b\w/g, (c) => c.toUpperCase()) : "";
  const isNew = feed.updated && job.firstSeen === feed.updated.slice(0, 10);
  const noteBtn = el("button", {
    class: "mini", onclick: () => {
      if (note.hidden) {
        const text = coverNote(job);
        note.replaceChildren(el("pre", {}, text), el("button", { class: "btn primary full", onclick: () => copy(text, "Cover note copied") }, "Copy cover note"));
      }
      note.hidden = !note.hidden; noteBtn.classList.toggle("on", !note.hidden);
    },
  }, el("span", { "aria-hidden": "true" }, "✉"), "Note");
  return el("article", { class: "card" + (s === "applied" ? " done" : "") },
    el("div", { class: "card-head" },
      sc != null ? el("div", { class: "ring " + tone, style: `--p:${sc}`, title: `Fit score ${sc} out of 100` }, el("span", {}, sc)) : null,
      el("div", { class: "head-text" },
        el("h3", {}, job.title),
        el("div", { class: "company" }, job.company)),
      el("div", { class: "badges" },
        isNew ? el("span", { class: "badge new" }, "NEW") : null,
        s === "applied" ? el("span", { class: "badge ok" }, "✓ Applied") : null,
        s === "saved" ? el("span", { class: "badge save" }, "★ Saved") : null)),
    el("div", { class: "meta" },
      el("span", { class: "pill" }, job.remote ? "🌐 Remote" : `📍 ${job.miles != null ? job.miles + " mi · " : ""}${(job.location || "").replace(/, United States$/, "")}`),
      job.pay ? el("span", { class: "pill pay" }, "💵 " + job.pay) : null,
      hours ? el("span", { class: "pill" }, "🕒 " + hours) : null,
      job.entry ? el("span", { class: "pill green" }, "🌱 Beginner friendly") : null,
      job.posted ? el("span", { class: "pill muted" }, "📅 " + ago(job.posted)) : null),
    job.hits && job.hits.length ? el("div", { class: "hits" }, el("span", { class: "hits-label" }, "Your skills:"), job.hits.slice(0, 5).map((h) => el("span", { class: "hit" }, "✓ " + h))) : null,
    s === "queued" ? claudeBox(job) : null,
    ...repliesFor(job.id).map((r) => el("div", { class: "claude-status " + (REPLY_WORDS[r.kind] || REPLY_WORDS.other)[1] },
      "📬 " + (REPLY_WORDS[r.kind] || REPLY_WORDS.other)[0], el("div", { style: "font-weight:500" }, r.summary))),
    el("button", { class: "btn primary full quick", onclick: () => quickApply(job) }, claudeOn() ? (s === "queued" ? "🤖 In Claude's queue" : "🤖 Quick Apply with Claude") : "⚡ Quick Apply"),
    el("div", { class: "mini-row" },
      el("button", { class: "mini" + (s === "saved" ? " on" : ""), onclick: () => mark(job, "saved") }, el("span", { "aria-hidden": "true" }, s === "saved" ? "★" : "☆"), s === "saved" ? "Saved" : "Save"),
      el("button", { class: "mini" + (s === "applied" ? " on good" : ""), onclick: () => mark(job, "applied") }, el("span", { "aria-hidden": "true" }, "✓"), "Applied"),
      noteBtn,
      el("button", { class: "mini no", onclick: () => mark(job, "hidden") }, el("span", { "aria-hidden": "true" }, "✕"), s === "hidden" ? "Unhide" : "Hide")),
    note,
    el("div", { class: "src" },
      "via ", el("a", { href: safeUrl(job.sourceUrl || job.url), target: "_blank", rel: "noopener" }, job.source),
      " · ", el("a", { href: safeUrl(job.url), target: "_blank", rel: "noopener" }, "Open the job ↗")));
}

function renderJobs() {
  const list = $("#job-list"); list.replaceChildren();
  const q = $("#q").value.trim().toLowerCase();
  const pick = { best: (j) => j.score >= 35, near: (j) => j.local, remote: (j) => j.remote, all: () => true }[filter];
  let jobs = ranked.filter((j) => !["hidden", "applied", "queued"].includes(status(j.id)) && pick(j));
  if (q) jobs = jobs.filter((j) => (j.title + " " + j.company + " " + (j.desc || "")).toLowerCase().includes(q));
  const sort = $("#sort").value;
  jobs.sort(sort === "new" ? (a, b) => (b.posted || "").localeCompare(a.posted || "")
    : sort === "pay" ? (a, b) => (b.payYear || 0) - (a.payYear || 0) || b.score - a.score
      : (a, b) => (b.local === true) - (a.local === true) || b.score - a.score);
  if (!jobs.length) {
    const pr = prefs();
    list.append(el("div", { class: "empty" },
      el("div", { class: "empty-icon" }, "🔍"),
      el("h3", {}, q ? "No jobs match that search" : filter === "near" ? "No jobs near you in today's list" : "No matches here yet"),
      el("p", {}, filter === "near" || filter === "best"
        ? "Most nearby jobs live on the big job sites. Use the buttons below to search them for you — or tap All."
        : "Try All, or change your search in Settings."),
      pr.noExp || pr.hours === "part" ? el("p", { class: "hint" }, "Your filters: " + [pr.hours === "part" ? "part-time only" : "", pr.noExp ? "no experience needed" : ""].filter(Boolean).join(", ") + ".") : null));
    return;
  }
  jobs.slice(0, shown).forEach((j) => list.append(card(j)));
  if (jobs.length > shown) list.append(el("button", { class: "btn full more", onclick: () => { shown += 30; renderJobs(); } }, `Show more (${jobs.length - shown} left)`));
}

// ---------- Claude queue + questions ----------
const CLAUDE_WORDS = {
  waiting: ["⏳ Waiting for Claude", ""], working: ["🤖 Claude is filling it out", ""],
  "needs-info": ["❓ Claude needs an answer from you (see Questions above)", "warn"],
  "needs-you": ["👋 Your turn: open the job to sign in, upload, or check", "warn"],
  filled: ["✅ Filled out. Waiting for you to check it and submit", "good"],
  submitted: ["🎉 Submitted", "good"], skipped: ["⏭ Skipped", "warn"],
};
function claudeBox(job) {
  const c = (state.jobs[job.id] || {}).claude || { status: "waiting" };
  const [words, tone] = CLAUDE_WORDS[c.status] || [c.status, ""];
  return el("div", { class: "claude-status " + tone }, words, c.note && c.note !== words ? el("div", { style: "font-weight:500" }, c.note) : null);
}
function renderQuestions() {
  const box = $("#questions-box");
  const open = Object.entries(state.questions || {}).filter(([, q]) => !q.a).sort((a, b) => a[1].t - b[1].t);
  box.hidden = !open.length; box.replaceChildren();
  const tab = document.querySelector('.tab[data-view="mine"]');
  const newReplies = Object.values(state.replies || {}).filter((r) => !r.seen).length;
  if (tab) tab.dataset.badge = open.length + newReplies;
  if (!open.length) return;
  box.append(el("div", { class: "questions" },
    el("h2", {}, `❓ Claude has ${open.length} question${open.length > 1 ? "s" : ""} for you`),
    el("p", { class: "hint" }, "Answer these so Claude can finish your applications. Your answers are saved and reused for future jobs."),
    open.map(([id, q]) => {
      const ta = el("textarea", { "aria-label": q.q, placeholder: "Your answer" });
      return el("div", { class: "question" },
        el("div", { class: "q" }, q.q),
        q.job ? el("div", { class: "for" }, "For: " + q.job.title + " at " + q.job.company) : null,
        q.choices && q.choices.length ? el("div", { class: "pick-chips" }, q.choices.map((ch) => el("button", { type: "button", class: "pick", onclick: () => { ta.value = ch; } }, ch))) : null,
        ta,
        el("button", { class: "btn primary full", onclick: () => {
          if (!ta.value.trim()) { toast("Type an answer first"); return; }
          state.questions[id] = { ...q, a: ta.value.trim(), t: Date.now() };
          saveState(); renderQuestions(); toast("Answer saved ✓ Claude will use it");
        } }, "Save answer"));
    })));
}
// ---------- email replies (Claude reads your email when you ask and adds them here) ----------
const REPLY_WORDS = {
  interview: ["They want to interview you!", "good"], offer: ["Job offer!", "good"],
  "next-step": ["Next step needed", "warn"], received: ["Application received", ""],
  rejected: ["Not moving forward", "warn"], other: ["Message from employer", ""],
};
const repliesFor = (jobId) => Object.values(state.replies || {}).filter((r) => r.jobId === jobId).sort((a, b) => b.t - a.t);
function replyCard(id, r) {
  const [words, tone] = REPLY_WORDS[r.kind] || REPLY_WORDS.other;
  return el("article", { class: "card" },
    el("div", { class: "claude-status " + tone }, (r.seen ? "📬 " : "🆕 ") + words),
    el("h3", {}, r.title || r.company || "Email reply"),
    el("div", { class: "hint" }, [r.company, r.from, r.date].filter(Boolean).join(" · ")),
    el("p", {}, r.summary),
    r.url ? el("a", { class: "btn full", href: safeUrl(r.url), target: "_blank", rel: "noopener" }, "Open the email ↗") : null,
    r.seen ? null : el("button", { class: "btn primary full", onclick: () => {
      state.replies[id] = { ...r, seen: true, t: Date.now() }; saveState(); renderMine();
    } }, "Got it"));
}
function pickMine(which) {
  mineFilter = which;
  document.querySelectorAll("[data-mine]").forEach((x) => x.classList.toggle("on", x.dataset.mine === which));
  renderMine();
}

function renderMine() {
  renderQuestions();
  const anyQueued = Object.values(state.jobs).some((v) => v.s === "queued");
  $("#queue-chip").hidden = !(claudeOn() || anyQueued);
  $("#queue-help").hidden = mineFilter !== "queued";
  const list = $("#mine-list"); list.replaceChildren();
  const replies = Object.entries(state.replies || {});
  const unseen = replies.filter(([, r]) => !r.seen).length;
  $("#replies-chip").hidden = !replies.length;
  $("#replies-chip").textContent = "📬 Replies" + (unseen ? ` (${unseen} new)` : "");
  if (mineFilter === "replies") {
    list.append(el("p", { class: "hint" }, "Answers from employers that Claude found in your email. On your PC, tell Claude \"check my job emails\" to look for new ones."));
    if (!replies.length) list.append(el("div", { class: "empty" }, el("div", { class: "empty-icon" }, "📭"), el("p", {}, "No replies yet.")));
    for (const [id, r] of replies.sort((a, b) => (a[1].seen - b[1].seen) || (b[1].t - a[1].t))) list.append(replyCard(id, r));
    return;
  }
  const queuedIds = Object.keys(state.jobs).filter((id) => state.jobs[id].s === "queued");
  if (mineFilter === "queued" && queuedIds.length) {
    list.append(el("button", { class: "btn danger full", onclick: () => {
      if (!confirm(`Remove all ${queuedIds.length} job${queuedIds.length > 1 ? "s" : ""} from Claude's queue?`)) return;
      const t = Date.now();
      for (const id of queuedIds) state.jobs[id] = { ...state.jobs[id], s: "", t, claude: null };
      for (const [qid, q] of Object.entries(state.questions || {})) if (!q.a) delete state.questions[qid];
      saveState(); renderJobs(); renderMine(); renderHeader(); toast("Queue cleared ✓");
    } }, `🗑 Clear the queue (${queuedIds.length})`));
  }
  if (mineFilter === "queued" && !sync.token) {
    list.append(el("div", { class: "questions" },
      el("h2", {}, "⚠ Claude can't see this queue yet"),
      el("p", {}, "Sync is off, so these jobs are only saved on this device. Turn on sync in Settings (it takes about a minute), on this device and on your PC."),
      el("button", { class: "btn primary full", onclick: () => { go("settings"); $("#sync-token").scrollIntoView({ block: "center" }); } }, "Turn on sync")));
  }
  const live = Object.fromEntries(ranked.map((j) => [j.id, j]));
  const all = Object.fromEntries(feed.jobs.map((j) => [j.id, j]));
  const items = Object.entries(state.jobs).filter(([, v]) => v.s === mineFilter).sort((a, b) => b[1].t - a[1].t);
  if (!items.length) {
    list.append(el("div", { class: "empty" }, el("div", { class: "empty-icon" }, { saved: "☆", applied: "📨", hidden: "🙈" }[mineFilter]),
      el("p", {}, { saved: "Nothing saved yet. Tap ☆ Save on a job to keep it here.", applied: "Jobs you apply to show up here, so you can keep track.", hidden: "No hidden jobs.", queued: "Claude's queue is empty. Tap 🤖 Quick Apply with Claude on a job to add it." }[mineFilter])));
  }
  for (const [id, v] of items) {
    const j = live[id] || all[id] || { ...v.job, id };
    const c = card(j);
    const extra = [mineFilter === "applied" ? "Applied " + new Date(v.t).toLocaleDateString() : "", !all[id] ? "No longer listed" : ""].filter(Boolean).join(" · ");
    if (extra) c.querySelector(".meta").append(el("span", { class: "pill muted" }, extra));
    list.append(c);
  }
}

// ---------- quick search + local employers ----------
function renderQuick() {
  const pr = prefs(), words = pr.words && pr.words.length ? pr.words : ["jobs"];
  const select = $("#quick-word");
  select.replaceChildren(...words.map((w) => el("option", { value: w }, "Search for: " + w)));
  const place = pr.place, where = place ? place.name : "", zip = place ? place.zip : "", r = pr.radius || 25;
  const pt = pr.hours === "part", q = encodeURIComponent;
  const links = [
    ["Indeed", (w) => `https://www.indeed.com/jobs?q=${q(w)}&l=${q(where)}&radius=${r}` + (pt ? "&sc=0kf%3Ajt%28parttime%29%3B" : "")],
    ["Google Jobs", (w) => `https://www.google.com/search?q=${q(w + (pt ? " part time" : "") + " jobs" + (where ? " near " + where : ""))}&ibp=htl;jobs`],
    ["ZipRecruiter", (w) => `https://www.ziprecruiter.com/jobs-search?search=${q(w)}&location=${q(where)}&radius=${r}`],
    ["LinkedIn", (w) => `https://www.linkedin.com/jobs/search/?keywords=${q(w)}&location=${q(where)}&distance=${r}` + (pt ? "&f_JT=P" : "")],
    ["Snagajob (hourly jobs)", (w) => `https://www.snagajob.com/search?q=${q(w)}&w=${q(zip)}&radius=${r}`],
    ["USAJOBS (government)", (w) => `https://www.usajobs.gov/search/results/?k=${q(w)}&l=${q(where)}&r=${r}`],
  ];
  if (place && place.state === "MS") links.push(["MS Works (state job site)", () => "https://www.mississippiworks.org/"]);
  else if (place) links.push([`${place.stateName || place.state} state job site`, () => `https://www.google.com/search?q=${q((place.stateName || place.state) + " state job bank")}`]);
  const box = $("#quick-buttons");
  box.replaceChildren(...links.map(([name, make]) => el("button", { class: "btn", onclick: () => window.open(make(select.value), "_blank", "noopener") }, name + " ↗")));

  const areas = (feed.careerAreas || []).filter((a) => place && miles(place.lat, place.lon, a.lat, a.lon) <= a.radiusMiles);
  $("#career-wrap").hidden = !areas.length;
  $("#career-buttons").replaceChildren(...areas.flatMap((a) => a.pages.map((c) => el("a", { class: "btn", href: safeUrl(c.url), target: "_blank", rel: "noopener" }, c.name + " ↗"))));
  if (areas.length) $("#career-title").textContent = "Big employers on the " + areas[0].area;
}

// ---------- header, settings ----------
function renderHeader() {
  $("#greeting").textContent = firstName() ? `Hi, ${firstName()} 👋` : "Job Finder";
  const s = $("#status");
  if (!feed.updated) { s.textContent = "Couldn't load jobs. Check your internet."; return; }
  const best = ranked.filter((j) => j.score >= 35 && !["hidden", "applied"].includes(status(j.id))).length;
  const d = new Date(feed.updated), old = (Date.now() - d) / 36e5 > 30;
  s.textContent = `${best} good matches today · updated ${d.toLocaleDateString([], { month: "short", day: "numeric" })}` + (old ? " ⚠ list is old" : "") + (sync.token ? " · synced" : "");
}
function renderPrefs() {
  const pr = prefs();
  const rows = [
    ["Jobs", (pr.words || []).join(", ") || "—"],
    ["Where", pr.where === "remote" ? "Remote only" : `${pr.place ? pr.place.name : "?"}, within ${pr.radius || 25} miles` + (pr.where === "local" ? " (no remote)" : " + remote")],
    ["Hours", { part: "Part-time only", full: "Full-time", any: "Either" }[pr.hours] || "Either"],
    ["Experience", pr.noExp ? "Hide jobs that ask for experience" : "Show all"],
    ["Volunteer jobs", pr.volunteer === false ? "Hidden" : "Shown"],
    ["Skills", (pr.skills || []).slice(0, 12).join(", ") || "—"],
  ];
  $("#prefs-summary").replaceChildren(...rows.map(([k, v]) => el("div", { class: "pref-row" }, el("b", {}, k), el("span", {}, v))));
}
function renderFeedStatus() {
  const box = $("#feed-status"); box.replaceChildren();
  if (!feed.updated) { box.append(el("p", { class: "bad" }, "No job list found yet.")); return; }
  const fresh = (Date.now() - new Date(feed.updated)) / 36e5 < 30;
  box.append(el("p", { class: "big-state " + (fresh ? "ok" : "bad") }, (fresh ? "✓ Running. Last search: " : "⚠ Not updated lately. Last search: ") + new Date(feed.updated).toLocaleString()));
  box.append(el("ul", { class: "sources" }, Object.entries(feed.sources || {}).map(([n, s]) => el("li", {}, (s.ok ? "✓ " : "✗ ") + n + (s.ok ? ` — ${s.count} jobs` : " — not working today")))));
  const m = location.hostname.match(/^([\w-]+)\.github\.io$/);
  if (m) box.append(el("a", { class: "btn", href: `https://github.com/${m[1]}/${location.pathname.split("/")[1]}/actions`, target: "_blank", rel: "noopener" }, "See the daily search robot ↗"));
}
function refresh() { rank(); shown = 30; renderHeader(); renderJobs(); renderMine(); renderKit(); renderQuick(); renderPrefs(); renderFeedStatus(); }

function go(view) {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("on", x.dataset.view === view));
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== "view-" + view));
  window.scrollTo(0, 0);
}
document.querySelectorAll(".tab").forEach((b) => (b.onclick = () => go(b.dataset.view)));
document.querySelectorAll("[data-filter]").forEach((b) => (b.onclick = () => {
  filter = b.dataset.filter; shown = 30;
  document.querySelectorAll("[data-filter]").forEach((x) => x.classList.toggle("on", x === b));
  renderJobs();
}));
document.querySelectorAll("[data-mine]").forEach((b) => (b.onclick = () => pickMine(b.dataset.mine)));
$("#claude-mode").onchange = (e) => {
  state.settings = { data: { ...(state.settings || {}).data, claude: e.target.checked }, t: Date.now() };
  saveState(); renderJobs(); renderMine();
  toast(e.target.checked ? (sync.token ? "🤖 Quick Apply now sends jobs to Claude" : "🤖 On. Now turn on sync below so jobs reach your PC") : "Quick Apply opens jobs again", 4000);
};
let qTimer; $("#q").addEventListener("input", () => { clearTimeout(qTimer); qTimer = setTimeout(() => { shown = 30; renderJobs(); }, 200); });
$("#sort").onchange = () => { shown = 30; renderJobs(); };
$("#edit-prefs").onclick = () => startDraft({ ideas: prefs().words || [], skills: prefs().skills || [] }, false);
$("#new-resume").onclick = () => showSetup(1);

// ---------- share ----------
async function share() {
  const url = location.origin + location.pathname;
  const data = { title: "Job Finder", text: "Free job finder: upload your resume and it finds jobs that fit you. No sign-up.", url };
  if (navigator.share) { try { await navigator.share(data); return; } catch (e) { if (e && e.name === "AbortError") return; } }
  copy(url, "Link copied — paste it in a text or email");
}
$("#share-top").onclick = share; $("#share-settings").onclick = share;

// ---------- sync through a secret GitHub gist (optional) ----------
const GIST_DESC = "Job Finder sync data (secret - do not share)", GIST_FILE = "jobfinder-sync.json";
async function gh(path, opts = {}) {
  const res = await fetch("https://api.github.com" + path, { ...opts, headers: { Authorization: "Bearer " + sync.token, Accept: "application/vnd.github+json", "Content-Type": "application/json" } });
  if (res.status === 401) throw new Error("GitHub didn't accept that key. It may be mistyped, expired, or deleted. Make a new one with Get my key.");
  if (res.status === 403 || res.status === 404) throw new Error("That key can't save notes. Make a new key with Get my key and be sure the \"gist\" box is ticked (and don't use a fine-grained token).");
  if (!res.ok) throw new Error("GitHub said: " + res.status + ". Try Sync now again in a minute.");
  return res.json();
}
function merge(a, b) {
  const newer = (x, y) => ((x || {}).t || 0) >= ((y || {}).t || 0) ? x || y : y;
  const out = { jobs: { ...(a.jobs || {}) }, profile: newer(a.profile, b.profile), prefs: newer(a.prefs, b.prefs),
    settings: newer(a.settings, b.settings), questions: { ...(a.questions || {}) }, replies: { ...(a.replies || {}) } };
  for (const [id, v] of Object.entries(b.replies || {})) if (!out.replies[id] || v.t > out.replies[id].t) out.replies[id] = v;
  for (const [id, v] of Object.entries(b.jobs || {})) if (!out.jobs[id] || v.t > out.jobs[id].t) out.jobs[id] = v;
  for (const [id, v] of Object.entries(b.questions || {})) if (!out.questions[id] || v.t > out.questions[id].t) out.questions[id] = v;
  return Object.assign(blank(), out);
}
let syncing = false, syncTimer;
function scheduleSync() { if (sync.token) { clearTimeout(syncTimer); syncTimer = setTimeout(doSync, 1500); } }
async function doSync(loud) {
  if (!sync.token || syncing) return;
  syncing = true; setSyncState("Syncing…");
  try {
    if (!sync.gistId) {
      const found = (await gh("/gists?per_page=100")).find((g) => g.description === GIST_DESC);
      sync.gistId = found ? found.id : (await gh("/gists", { method: "POST", body: JSON.stringify({ description: GIST_DESC, public: false, files: { [GIST_FILE]: { content: JSON.stringify(state) } } }) })).id;
      saveSync();
    }
    const f = (await gh("/gists/" + sync.gistId)).files[GIST_FILE];
    const remote = f ? JSON.parse(f.truncated ? await (await fetch(f.raw_url)).text() : f.content) : blank();
    const merged = merge(state, remote);
    const changedHere = JSON.stringify(merged) !== JSON.stringify(state);
    if (JSON.stringify(merged) !== JSON.stringify(remote))
      await gh("/gists/" + sync.gistId, { method: "PATCH", body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(merged) } } }) });
    state = merged; saveState(true);
    sync.last = Date.now(); saveSync();
    if (changedHere) { if (prefs().words) { showApp(); refresh(); } }
    let who = sync.login;
    if (!who) { try { who = (await gh("/user")).login; sync.login = who; saveSync(); } catch { who = ""; } }
    setSyncState("✓ Sync is on" + (who ? " (GitHub: " + who + ")" : "") + ". Last synced " + new Date(sync.last).toLocaleTimeString(), true);
    if (loud) toast("Synced ✓");
  } catch (e) { setSyncState("⚠ " + e.message, false); if (loud) toast(e.message); }
  finally { syncing = false; renderHeader(); }
}
function setSyncState(msg, ok) { const s = $("#sync-state"); s.textContent = msg; s.className = "big-state " + (ok === true ? "ok" : ok === false ? "bad" : ""); }
$("#sync-connect").onclick = () => {
  const t = $("#sync-token").value.trim();
  if (!/^(ghp_|github_pat_|gho_)\w+/.test(t)) { toast("That doesn't look like a GitHub key. It starts with ghp_"); return; }
  sync = { token: t, gistId: "", last: 0 }; saveSync(); $("#sync-token").value = ""; doSync(true);
};
$("#sync-now").onclick = () => (sync.token ? doSync(true) : toast("Turn on sync first"));
$("#sync-off").onclick = () => { sync = { token: "", gistId: "", last: 0 }; saveSync(); setSyncState("Sync is off."); renderHeader(); toast("Sync turned off on this device"); };
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") doSync(); });

// ---------- backup / wipe ----------
$("#backup-save").onclick = () => el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(state, null, 1)], { type: "application/json" })), download: "jobfinder-backup.json" }).click();
$("#backup-load").onclick = () => $("#backup-file").click();
$("#backup-file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const data = JSON.parse(await f.text()); state = merge(state, data); saveState(); if (prefs().words) { showApp(); refresh(); } toast("Backup restored"); }
  catch { toast("That backup file didn't work."); }
  e.target.value = "";
};
$("#wipe").onclick = () => {
  if (!confirm("Delete your resume info, answers, and saved jobs from this device? This can't be undone.")) return;
  localStorage.removeItem(STATE_KEY); localStorage.removeItem(SYNC_KEY);
  state = blank(); sync = { token: "", gistId: "", last: 0 };
  showSetup(1); toast("Deleted from this device");
};

// ---------- passcode (keeps strangers out; friends get the code from you) ----------
const GATE_HASH = "2d48e7f090ea98d70def0d543f803abe34ddc9824b94242035b89860d5473b35";
async function hashCode(code) {
  const data = new TextEncoder().encode("jobfinder:" + code.trim().toLowerCase());
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const unlocked = () => localStorage.getItem("jf.unlocked") === GATE_HASH;
function showGate() {
  $("#gate").hidden = false; $("#setup").hidden = true; $("#app").hidden = true;
  setTimeout(() => $("#gate-code").focus(), 50);
}
$("#gate-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if ((await hashCode($("#gate-code").value)) === GATE_HASH) {
    localStorage.setItem("jf.unlocked", GATE_HASH);
    $("#gate").hidden = true; $("#gate-code").value = ""; start();
  } else { $("#gate-msg").textContent = "That passcode isn't right. Ask the person who shared this app."; }
});

// ---------- start ----------
async function start() {
  if (!unlocked()) { showGate(); return; }
  $("#claude-mode").checked = claudeOn();
  try { feed = await (await fetch("jobs.json?d=" + Date.now(), { cache: "no-store" })).json(); }
  catch { /* offline: the service worker may still have yesterday's list */ }
  if (prefs().words && prefs().words.length) { showApp(); refresh(); }
  else if (Object.keys(prof()).length) startDraft({ firstName: prof().firstName, lastName: prof().lastName, zip: prof().zip, ideas: ["IT help desk", "IT support", "technical support", "customer service"], skills: (prof().skills || "").split(/[,;\n]+/).map((x) => x.replace(/^[^:]*:/, "").trim()).filter((x) => x && x.length < 40).slice(0, 20) }, false);
  else showSetup(1);
  if (sync.token) { setSyncState("Sync is on."); doSync(); }
}
start();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
