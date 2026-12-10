/* Job Finder web app. Everything personal stays on your devices and in your own private sync note. */
"use strict";

// ---------- storage ----------
const STATE_KEY = "jf.state", SYNC_KEY = "jf.sync";
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
let state = load(STATE_KEY, { jobs: {}, profile: { data: {}, t: 0 } });
let sync = load(SYNC_KEY, { token: "", gistId: "", last: 0 });
const saveState = (fromSync) => {
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
  if (!fromSync) scheduleSync();
};
const saveSync = () => localStorage.setItem(SYNC_KEY, JSON.stringify(sync));

let feed = { jobs: [], careerPages: [], searchWords: [], sources: {} };
let filter = "best", mineFilter = "saved";

// ---------- small helpers ----------
const $ = (s) => document.querySelector(s);
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : String(k));
  return e;
}
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.hidden = true), 2200);
}
async function copy(text, what = "Copied") {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = el("textarea", { style: "position:fixed;opacity:0" }); ta.value = text;
    document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove();
  }
  toast(what + " ✓");
}
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "#");
function ago(dateStr) {
  if (!dateStr) return "";
  const days = Math.floor((Date.now() - new Date(dateStr + "T12:00:00").getTime()) / 864e5);
  if (days <= 0) return "Posted today";
  if (days === 1) return "Posted yesterday";
  return `Posted ${days} days ago`;
}

// ---------- profile / apply kit ----------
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
const DEFAULT_COVER =
  "Hello {company} hiring team,\n\nI'm applying for the {title} position. {aboutMe}\n\n" +
  "{skills}\n\nThank you for your time. I would welcome the chance to talk.\n\n{firstName} {lastName}\n{phone} | {email}";
const prof = () => state.profile.data || {};
function fillIn(text, job) {
  const p = prof();
  return (text || "")
    .replaceAll("{company}", job ? job.company : "your company")
    .replaceAll("{title}", job ? job.title : "this position")
    .replaceAll("{skills}", job ? skillLine(job) : "")
    .replace(/\{(\w+)\}/g, (m, k) => (p[k] != null ? p[k] : ""))
    .replace(/\n{3,}/g, "\n\n").trim();
}
function skillLine(job) {
  const text = (job.title + " " + (job.desc || "")).toLowerCase();
  const mine = (prof().skills || "").split(/[,;\n•]+/).map((s) => s.replace(/^[^:]*:/, "").trim()).filter(Boolean);
  const pieces = mine.flatMap((s) => s.split(/,| and /)).map((s) => s.trim()).filter((s) => s.length > 1);
  const hits = [...new Set(pieces.filter((s) => text.includes(s.toLowerCase())))].slice(0, 4);
  const base = hits.length
    ? `This role lines up with what I know: ${hits.join(", ")}.`
    : "I learn new systems quickly and enjoy helping people solve technical problems.";
  return base + " I'm reliable, calm under pressure, and ready to learn.";
}
function coverNote(job) { return fillIn(prof().coverTemplate || DEFAULT_COVER, job); }

function renderKit() {
  const list = $("#kit-list"); list.replaceChildren();
  const p = prof();
  const items = [["fullName", "Full name", 0, false, [p.firstName, p.lastName].filter(Boolean).join(" ")],
    ["address", "Full address", 1, false, [p.street || "", [p.city, p.state].filter(Boolean).join(", ") + (p.zip ? " " + p.zip : "")].filter((s) => s.trim()).join("\n")],
    ...FIELDS.map(([key, label, long, hidden]) => [key, label, !!long, !!hidden, fillIn(p[key] || "", null)])];
  if (!Object.keys(p).length) {
    list.append(el("div", { class: "panel" }, el("p", {}, "Your apply kit is empty. Tap ", el("b", {}, "Load my info file"),
      " and pick ", el("b", {}, "my-info.json"), " from your JobFinder-private folder, or tap ", el("b", {}, "Edit my answers"), ".")));
  }
  for (const [, label, , hidden, value] of items) {
    if (hidden) continue;
    list.append(el("div", { class: "panel kit-item" },
      el("div", { class: "label" }, label),
      el("div", { class: "kit-value" + (value ? "" : " empty") }, value || "Not filled in yet"),
      el("button", { class: "btn primary", disabled: !value, onclick: () => copy(value, label + " copied") }, "Copy")));
  }
}
function openKitEditor() {
  const box = $("#kit-fields"); box.replaceChildren();
  const p = prof();
  for (const [key, label, long] of FIELDS) {
    const id = "f-" + key;
    const input = long ? el("textarea", { id, name: key }) : el("input", { id, name: key, autocomplete: "off" });
    input.value = p[key] || (key === "coverTemplate" ? DEFAULT_COVER : "");
    box.append(el("label", { for: id }, label), input);
  }
  $("#kit-dialog").showModal();
}
$("#kit-form").addEventListener("submit", (e) => {
  if (e.submitter && e.submitter.value === "save") {
    const data = {};
    for (const [key] of FIELDS) data[key] = $("#f-" + key).value.trim();
    state.profile = { data, t: Date.now() }; saveState(); renderKit(); toast("Saved");
  }
});
$("#kit-edit").onclick = openKitEditor;
$("#kit-load").onclick = () => $("#kit-file").click();
$("#kit-file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    state.profile = { data, t: Date.now() }; saveState(); renderKit(); toast("Your info is loaded");
  } catch { toast("That file didn't work. Pick my-info.json."); }
  e.target.value = "";
};
$("#kit-ext").onclick = () => {
  const p = { ...prof() }; delete p.coverTemplate;
  for (const k of ["whyWork", "aboutMe"]) p[k] = fillIn(p[k] || "", null);
  copy(JSON.stringify({ jobFinderProfile: 1, ...p }), "Info copied for the PC helper");
};

// ---------- job cards ----------
// One tap: copy the cover note, open the real application, and mark the job Applied.
function quickApply(job) {
  const text = coverNote(job);
  const copied = navigator.clipboard ? navigator.clipboard.writeText(text).catch(() => {}) : null;
  if (!copied) copy(text, "Cover note copied");
  window.open(safeUrl(job.url), "_blank", "noopener"); // opened right away so phones don't block it
  mark(job, "applied", true);
  toast("Cover note copied ✓ Application opened. Paste the note where it asks. Marked as applied.");
}

function mark(job, s, force) {
  const cur = state.jobs[job.id];
  const next = !force && cur && cur.s === s ? "" : s; // tap again to undo
  const { id, title, company, url, location, pay, remote, miles, source, posted, desc } = job;
  state.jobs[job.id] = { s: next, t: Date.now(), job: { id, title, company, url, location, pay, remote, miles, source, posted, desc: (desc || "").slice(0, 300) } };
  saveState(); renderAll();
  toast({ saved: "Saved to My jobs", hidden: "Hidden. Find it under My jobs > Hidden", applied: "Marked as applied 🎉" }[next] || "Undone");
}
const status = (id) => (state.jobs[id] && state.jobs[id].s) || "";

function card(job) {
  const s = status(job.id);
  const fitClass = job.score >= 55 ? "hi" : job.score >= 35 ? "mid" : "lo";
  const fitWord = job.score >= 55 ? "Great fit" : job.score >= 35 ? "Good fit" : "Maybe";
  const note = el("div", { class: "note", hidden: true });
  const facts = [
    job.remote ? "🌐 Remote" : `📍 ${job.miles != null ? job.miles + " mi · " : ""}${job.location || "Local"}`,
    job.pay ? "💵 " + job.pay : null,
    job.posted ? "📅 " + ago(job.posted) : null,
    job.type ? "🕒 " + job.type : null,
  ].filter(Boolean);
  const isNew = feed.updated && job.firstSeen === feed.updated.slice(0, 10);
  return el("article", { class: "card" },
    el("div", { class: "row", style: "margin:0 0 6px;gap:6px" },
      job.score != null ? el("span", { class: "fit " + fitClass }, fitWord) : null,
      isNew ? el("span", { class: "tag" }, "NEW") : null,
      s === "applied" ? el("span", { class: "tag applied" }, "✓ Applied") : null),
    el("h3", {}, job.title),
    el("div", { class: "company" }, job.company),
    el("div", { class: "facts" }, facts.map((f) => el("span", {}, f))),
    job.why && job.why.length ? el("p", { class: "why" }, "Why: " + job.why.join(" · ")) : null,
    el("div", { class: "actions" },
      el("button", { class: "btn primary wide quick", onclick: () => quickApply(job) }, "⚡ Quick Apply"),
      el("a", { class: "btn wide", href: safeUrl(job.url), target: "_blank", rel: "noopener" }, "Just open the job ↗"),
      el("button", { class: "btn save" + (s === "saved" ? " on" : ""), onclick: () => mark(job, "saved") }, s === "saved" ? "★ Saved" : "☆ Save"),
      el("button", { class: "btn good" + (s === "applied" ? " on" : ""), onclick: () => mark(job, "applied") }, s === "applied" ? "✓ Applied" : "Applied"),
      el("button", { class: "btn no", onclick: () => mark(job, "hidden") }, s === "hidden" ? "Unhide" : "Not interested"),
      el("button", {
        class: "btn", onclick: (e) => {
          if (note.hidden) {
            const text = coverNote(job);
            note.replaceChildren(el("pre", {}, text), el("button", { class: "btn primary", style: "width:100%", onclick: () => copy(text, "Cover note copied") }, "Copy cover note"));
          }
          note.hidden = !note.hidden; e.target.textContent = note.hidden ? "Cover note" : "Hide note";
        }
      }, "Cover note")),
    note,
    el("div", { class: "src" }, "Found on ", el("a", { href: safeUrl(job.sourceUrl || job.url), target: "_blank", rel: "noopener" }, job.source),
      job.alsoOn && job.alsoOn.length ? " (also on " + job.alsoOn.join(", ") + ")" : ""));
}

function renderJobs() {
  const list = $("#job-list"); list.replaceChildren();
  const visible = feed.jobs.filter((j) => !["hidden", "applied"].includes(status(j.id)));
  const pick = {
    best: (j) => j.score >= 35, near: (j) => j.local, remote: (j) => j.remote, all: () => true,
  }[filter];
  const shown = visible.filter(pick);
  const near = shown.filter((j) => j.local), far = shown.filter((j) => !j.local);
  if (filter !== "remote") {
    list.append(el("h2", { class: "section-title" }, `📍 Near ${feed.home || "you"} (within ${feed.radiusMiles || 25} miles) · ${near.length}`));
    if (!near.length) list.append(el("p", { class: "empty-msg" },
      filter === "best" ? "No close-by tech jobs in today's automatic list. Tap \"Near me\" to see every local job, or use Quick Search below."
        : "No local jobs right now. Try Quick Search below."));
    near.forEach((j) => list.append(card(j)));
  }
  if (filter !== "near") {
    list.append(el("h2", { class: "section-title" }, `🌐 Remote / online · ${far.length}`));
    if (!far.length) list.append(el("p", { class: "empty-msg" }, "No remote jobs match right now."));
    far.forEach((j) => list.append(card(j)));
  }
}

function renderMine() {
  const list = $("#mine-list"); list.replaceChildren();
  const live = Object.fromEntries(feed.jobs.map((j) => [j.id, j]));
  const items = Object.entries(state.jobs).filter(([, v]) => v.s === mineFilter).sort((a, b) => b[1].t - a[1].t);
  if (!items.length) {
    list.append(el("p", { class: "empty-msg" }, { saved: "Nothing saved yet. Tap ☆ Save on a job.", applied: "No applications marked yet.", hidden: "No hidden jobs." }[mineFilter]));
  }
  for (const [id, v] of items) {
    const j = live[id] || { ...v.job, id };
    const c = card(j);
    if (mineFilter === "applied") c.querySelector(".row").append(el("span", { class: "src" }, "Applied " + new Date(v.t).toLocaleDateString()));
    if (!live[id]) c.querySelector(".row").append(el("span", { class: "src" }, "(no longer listed)"));
    list.append(c);
  }
}

function renderQuick() {
  const words = feed.searchWords && feed.searchWords.length ? feed.searchWords : ["IT help desk"];
  const where = feed.home || "Ocean Springs, MS", r = feed.radiusMiles || 25;
  const pt = (feed.jobType || "").startsWith("part");
  const q = encodeURIComponent;
  const box = $("#quick-buttons"); box.replaceChildren();
  const pickId = "quick-word";
  const select = el("select", { id: pickId, class: "btn", style: "grid-column:1/-1" }, words.map((w) => el("option", { value: w }, "Search for: " + w)));
  const links = [
    ["Indeed", (w) => `https://www.indeed.com/jobs?q=${q(w)}&l=${q(where)}&radius=${r}` + (pt ? "&sc=0kf%3Ajt%28parttime%29%3B" : "")],
    ["Google Jobs", (w) => `https://www.google.com/search?q=${q(w + (pt ? " part time" : "") + " jobs near " + where)}&ibp=htl;jobs`],
    ["ZipRecruiter", (w) => `https://www.ziprecruiter.com/jobs-search?search=${q(w)}&location=${q(where)}&radius=${r}`],
    ["LinkedIn", (w) => `https://www.linkedin.com/jobs/search/?keywords=${q(w)}&location=${q(where)}&distance=${r}` + (pt ? "&f_JT=P" : "")],
    ["MS Works (state job site)", () => "https://www.mississippiworks.org/"],
    ["MS State Government Jobs", (w) => `https://www.governmentjobs.com/careers/mississippi?keywords=${q(w)}`],
  ];
  box.append(select);
  for (const [name, make] of links) {
    box.append(el("button", { class: "btn", onclick: () => window.open(make(select.value), "_blank", "noopener") }, name + " ↗"));
  }
  const cbox = $("#career-buttons"); cbox.replaceChildren();
  for (const c of feed.careerPages || []) cbox.append(el("a", { class: "btn", href: safeUrl(c.url), target: "_blank", rel: "noopener" }, c.name + " ↗"));
  $("#credits").replaceChildren("Job listings from Remotive, Remote OK, Jobicy, Himalayas, Arbeitnow and local employer job boards. Every Apply button goes to the original posting.");
}

function renderFeedStatus() {
  const box = $("#feed-status"); box.replaceChildren();
  if (!feed.updated) { box.append(el("p", { class: "bad" }, "No job list found yet.")); return; }
  const hours = (Date.now() - new Date(feed.updated).getTime()) / 36e5;
  const fresh = hours < 30;
  box.append(el("p", { class: "big-state " + (fresh ? "ok" : "bad") },
    fresh ? "✓ Running. Last search: " : "⚠ Not updated lately. Last search: ",
    new Date(feed.updated).toLocaleString()));
  const ul = el("ul");
  for (const [name, s] of Object.entries(feed.sources || {}))
    ul.append(el("li", {}, (s.ok ? "✓ " : "✗ ") + name + (s.ok ? ` — ${s.count} jobs` : " — not working today")));
  box.append(ul);
  const m = location.hostname.match(/^([\w-]+)\.github\.io$/);
  if (m) {
    const repo = location.pathname.split("/")[1];
    box.append(el("a", { class: "btn", href: `https://github.com/${m[1]}/${repo}/actions`, target: "_blank", rel: "noopener" }, "See the daily search robot on GitHub ↗"));
  }
}

function renderStatus() {
  const s = $("#status");
  if (!feed.updated) { s.textContent = "Couldn't load jobs. Check your internet."; return; }
  const d = new Date(feed.updated);
  const hours = (Date.now() - d.getTime()) / 36e5;
  const near = feed.jobs.filter((j) => j.local).length;
  s.textContent = `${feed.jobs.length} jobs (${near} nearby) · updated ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` +
    (hours > 30 ? " ⚠ list is old" : "") + (sync.token ? " · sync on" : "");
}

function renderAll() { renderJobs(); renderMine(); renderStatus(); }

// ---------- navigation ----------
document.querySelectorAll(".tab").forEach((b) => (b.onclick = () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== "view-" + b.dataset.view));
  window.scrollTo(0, 0);
}));
document.querySelectorAll("[data-filter]").forEach((b) => (b.onclick = () => {
  filter = b.dataset.filter;
  document.querySelectorAll("[data-filter]").forEach((x) => x.classList.toggle("on", x === b));
  renderJobs();
}));
document.querySelectorAll("[data-mine]").forEach((b) => (b.onclick = () => {
  mineFilter = b.dataset.mine;
  document.querySelectorAll("[data-mine]").forEach((x) => x.classList.toggle("on", x === b));
  renderMine();
}));

// ---------- sync through a secret GitHub gist ----------
const GIST_DESC = "Job Finder sync data (secret - do not share)", GIST_FILE = "jobfinder-sync.json";
async function gh(path, opts = {}) {
  const res = await fetch("https://api.github.com" + path, {
    ...opts,
    headers: { Authorization: "Bearer " + sync.token, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
  });
  if (res.status === 401) throw new Error("GitHub didn't accept that key. Check it and try again.");
  if (!res.ok) throw new Error("GitHub said: " + res.status);
  return res.json();
}
function merge(a, b) {
  const out = { jobs: { ...a.jobs }, profile: a.profile && a.profile.t >= ((b.profile || {}).t || 0) ? a.profile : b.profile };
  for (const [id, v] of Object.entries(b.jobs || {})) if (!out.jobs[id] || v.t > out.jobs[id].t) out.jobs[id] = v;
  return out;
}
let syncing = false, syncTimer;
function scheduleSync() { if (sync.token) { clearTimeout(syncTimer); syncTimer = setTimeout(doSync, 1500); } }
async function doSync(loud) {
  if (!sync.token || syncing) return;
  syncing = true; setSyncState("Syncing…");
  try {
    if (!sync.gistId) {
      const mine = await gh("/gists?per_page=100");
      const found = mine.find((g) => g.description === GIST_DESC);
      sync.gistId = found ? found.id
        : (await gh("/gists", { method: "POST", body: JSON.stringify({ description: GIST_DESC, public: false, files: { [GIST_FILE]: { content: JSON.stringify(state) } } }) })).id;
      saveSync();
    }
    const g = await gh("/gists/" + sync.gistId);
    const f = g.files[GIST_FILE];
    let remote = { jobs: {}, profile: { data: {}, t: 0 } };
    if (f) remote = JSON.parse(f.truncated ? await (await fetch(f.raw_url)).text() : f.content);
    const merged = merge(state, remote);
    const changedHere = JSON.stringify(merged) !== JSON.stringify(state);
    if (JSON.stringify(merged) !== JSON.stringify(remote))
      await gh("/gists/" + sync.gistId, { method: "PATCH", body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(merged) } } }) });
    state = merged; saveState(true);
    sync.last = Date.now(); saveSync();
    if (changedHere) { renderAll(); renderKit(); }
    setSyncState("✓ Sync is on. Last synced " + new Date(sync.last).toLocaleTimeString(), true);
    if (loud) toast("Synced ✓");
  } catch (e) {
    setSyncState("⚠ " + e.message, false);
    if (loud) toast(e.message);
  } finally { syncing = false; renderStatus(); }
}
function setSyncState(msg, ok) {
  const s = $("#sync-state"); s.textContent = msg; s.className = "big-state " + (ok === true ? "ok" : ok === false ? "bad" : "");
}
$("#sync-connect").onclick = () => {
  const t = $("#sync-token").value.trim();
  if (!/^(ghp_|github_pat_|gho_)\w+/.test(t)) { toast("That doesn't look like a GitHub key. It starts with ghp_"); return; }
  sync = { token: t, gistId: "", last: 0 }; saveSync(); $("#sync-token").value = ""; doSync(true);
};
$("#sync-now").onclick = () => (sync.token ? doSync(true) : toast("Turn on sync first"));
$("#sync-off").onclick = () => { sync = { token: "", gistId: "", last: 0 }; saveSync(); setSyncState("Sync is off."); renderStatus(); toast("Sync turned off on this device"); };
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") doSync(); });

// ---------- backup ----------
$("#backup-save").onclick = () => {
  const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify(state, null, 1)], { type: "application/json" })), download: "jobfinder-backup.json" });
  a.click();
};
$("#backup-load").onclick = () => $("#backup-file").click();
$("#backup-file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { state = merge(state, JSON.parse(await f.text())); saveState(); renderAll(); renderKit(); toast("Backup restored"); }
  catch { toast("That backup file didn't work."); }
  e.target.value = "";
};

// ---------- start ----------
async function start() {
  try {
    const res = await fetch("jobs.json?d=" + Date.now(), { cache: "no-store" });
    feed = await res.json();
  } catch { /* offline: the service worker may still give us yesterday's list */ }
  renderAll(); renderKit(); renderQuick(); renderFeedStatus();
  if (sync.token) { setSyncState("Sync is on."); doSync(); }
}
start();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
