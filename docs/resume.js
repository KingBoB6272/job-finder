/* Reads a resume (PDF, Word .docx, or text) inside the browser and pulls out the useful parts.
   Nothing here sends the resume anywhere. */
"use strict";
(function () {
  // ---------- reading files ----------
  async function readDocx(buf) {
    // A .docx is a zip file. Find word/document.xml and unzip it with the browser's own tools.
    const v = new DataView(buf), u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
      if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("not a docx");
    let p = v.getUint32(eocd + 16, true);
    const count = v.getUint16(eocd + 10, true);
    for (let n = 0; n < count; n++) {
      const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
      const nameLen = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), comment = v.getUint16(p + 32, true);
      const local = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
      if (name === "word/document.xml") {
        const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const raw = u8.subarray(start, start + size);
        let xml;
        if (method === 0) xml = new TextDecoder().decode(raw);
        else {
          const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
          xml = await new Response(stream).text();
        }
        return xml
          .replace(/<w:tab\/>/g, "\t").replace(/<w:br\/>/g, "\n").replace(/<\/w:p>/g, "\n")
          .replace(/<[^>]+>/g, "")
          .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
      }
      p += 46 + nameLen + extra + comment;
    }
    throw new Error("no text in docx");
  }

  async function readPdf(buf) {
    // pdf.js (free, open source) is loaded only when someone uploads a PDF. It runs in this browser.
    const base = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
    const pdfjs = await import(base + "pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
    let out = "";
    for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let lastY = null;
      for (const it of content.items) {
        const y = it.transform ? Math.round(it.transform[5]) : lastY;
        if (lastY !== null && y !== lastY && !out.endsWith("\n")) out += "\n";
        out += it.str;
        if (it.hasEOL) out += "\n";
        lastY = y;
      }
      out += "\n";
    }
    return out;
  }

  async function readFile(file) {
    const name = (file.name || "").toLowerCase();
    if (name.endsWith(".txt") || file.type === "text/plain") return file.text();
    const buf = await file.arrayBuffer();
    if (name.endsWith(".docx")) return readDocx(buf);
    if (name.endsWith(".pdf") || file.type === "application/pdf") return readPdf(buf);
    if (name.endsWith(".doc")) throw new Error("Old .doc files can't be read. Save it as .docx or PDF, or paste the text.");
    throw new Error("Please use a PDF, .docx, or .txt file.");
  }

  // ---------- understanding the text ----------
  const SKILLS = [
    // computers and tech
    "python", "java", "javascript", "c#", "c++", "html", "css", "sql", "excel", "microsoft office", "word", "powerpoint",
    "outlook", "google sheets", "google docs", "windows", "mac", "linux", "networking", "troubleshooting", "hardware",
    "software", "help desk", "technical support", "active directory", "office 365", "microsoft 365", "cybersecurity",
    "network security", "firewalls", "tcp/ip", "comptia", "a+", "security+", "network+", "cad", "solidworks", "3d printing",
    "photoshop", "canva", "video editing", "social media", "wordpress", "data entry", "typing", "quickbooks", "salesforce",
    // people and service
    "customer service", "communication", "teamwork", "leadership", "problem solving", "cash handling", "cashier",
    "point of sale", "pos", "sales", "retail", "merchandising", "inventory", "scheduling", "phone etiquette",
    "multitasking", "time management", "bilingual", "spanish", "training", "conflict resolution", "public speaking",
    // trades, warehouse, driving
    "forklift", "warehouse", "shipping", "receiving", "packing", "stocking", "driving", "commercial driver", "cdl",
    "welding", "carpentry", "electrical", "plumbing", "hvac", "maintenance", "landscaping", "cleaning", "janitorial",
    "safety", "osha", "power tools", "machine operation", "assembly", "manufacturing",
    // food and hospitality
    "food service", "food safety", "servsafe", "cooking", "food prep", "barista", "serving", "bartending", "hospitality",
    "front desk", "housekeeping",
    // health and care
    "cna", "cpr", "first aid", "bls", "patient care", "medical terminology", "medical billing", "phlebotomy", "pharmacy",
    "caregiving", "childcare", "elder care", "nursing", "hipaa", "emr",
    // office and other
    "filing", "bookkeeping", "accounting", "payroll", "administrative", "receptionist", "writing", "editing", "research",
    "tutoring", "teaching", "marketing", "event planning", "project management", "organization", "reliability",
  ];

  // resume words → job ideas to suggest
  const IDEAS = [
    [/\b(it|information technology|network|cyber|computer|help desk|tech support|comptia|python|programming)\b/i, ["IT help desk", "IT support", "technical support"]],
    [/customer service|cashier|retail|sales associate|store|shift lead|smoothie|barista|restaurant|server/i, ["customer service", "retail", "cashier"]],
    [/restaurant|food|kitchen|cook|barista|server|smoothie|cafe|dishwasher|host(ess)?\b/i, ["restaurant", "food service"]],
    [/warehouse|forklift|shipping|receiving|stocking|packing|loader|delivery/i, ["warehouse", "delivery driver"]],
    [/patient|cna|nurse|nursing|medical|clinic|hospital|caregiv|pharmacy|phlebotom/i, ["medical assistant", "patient care", "caregiver"]],
    [/teach|tutor|child ?care|daycare|camp counselor|coach/i, ["tutor", "childcare", "teacher assistant"]],
    [/data entry|typing|office|administrative|receptionist|filing|clerical|excel/i, ["data entry", "administrative assistant", "receptionist"]],
    [/sales|marketing|social media|call center|telemarketing/i, ["sales representative", "call center", "social media"]],
    [/welding|construction|carpentry|electrical|plumbing|hvac|maintenance|mechanic/i, ["maintenance technician", "construction"]],
    [/hotel|front desk|housekeeping|hospitality|casino/i, ["front desk", "hospitality"]],
    [/writ|edit|journal|blog|content/i, ["writer", "content moderator"]],
  ];

  const HEADINGS = {
    about: /^(professional )?(summary|objective|profile|about me|career objective|professional objective)\b/i,
    work: /^(work |professional |employment |relevant )?(experience|history|employment)( history)?\b/i,
    education: /^(education|academic|schooling|training)\b/i,
    skills: /^((technical|core|key|professional) )?(skills|abilities|qualifications|competencies|strengths)\b/i,
    other: /^(projects?|activities|leadership|awards|honors|certifications?|licenses?|references|volunteer|interests)\b/i,
  };

  function sections(lines) {
    const out = { top: [], about: [], work: [], education: [], skills: [], other: [] };
    let cur = "top";
    for (const line of lines) {
      const clean = line.replace(/[:|•\-–—]+\s*$/, "").trim();
      const short = clean.length < 40 && clean.split(/\s+/).length <= 5;
      const hit = short && Object.entries(HEADINGS).find(([, re]) => re.test(clean));
      if (hit) { cur = hit[0]; continue; }
      out[cur].push(line);
    }
    return out;
  }

  function parse(text) {
    const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    const all = lines.join("\n");
    const lower = all.toLowerCase();
    const r = {};

    const email = all.match(/[\w.+-]+@[\w-]+\.[\w.-]+/);
    if (email) r.email = email[0];
    const phone = all.match(/(?:\+?1[\s.-]?)?\(?\b(\d{3})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})\b/);
    if (phone) r.phone = `(${phone[1]}) ${phone[2]}-${phone[3]}`;
    const place = all.match(/([A-Z][A-Za-z .'-]{1,30}),\s*([A-Z]{2})\.?\s+(\d{5})(?:-\d{4})?\b/);
    if (place) { r.city = place[1].trim(); r.state = place[2]; r.zip = place[3]; }
    else { const z = all.match(/\b([A-Z]{2})\s+(\d{5})\b/); if (z) { r.state = z[1]; r.zip = z[2]; } }
    const street = all.match(/\b\d{1,6}\s+[A-Za-z0-9 .'-]{2,40}\b(?:street|st|avenue|ave|road|rd|drive|dr|lane|ln|boulevard|blvd|court|ct|way|place|pl|circle|cir|highway|hwy)\b\.?(?:\s*(?:apt|unit|#)\s*\w+)?/i);
    if (street) r.street = street[0];

    // Name: the first short line made only of words, near the top.
    for (const l of lines.slice(0, 6)) {
      const parts = l.replace(/[|,].*$/, "").trim().split(/\s+/);
      if (parts.length >= 2 && parts.length <= 4 && parts.every((w) => /^[A-Za-z][A-Za-z.'-]*$/.test(w)) && !HEADINGS.about.test(l)) {
        const nice = parts.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
        r.firstName = nice[0]; r.lastName = nice[nice.length - 1];
        break;
      }
    }

    const s = sections(lines);
    const join = (arr) => arr.join("\n").trim();
    r.aboutMe = join(s.about).replace(/\n/g, " ");
    r.workHistory = join(s.work);
    r.education = join(s.education);

    // Skills: from the skills section plus any known skills found anywhere.
    const found = new Set();
    for (const l of s.skills) {
      for (const piece of l.replace(/^[^:]{2,30}:/, "").split(/[,;•|·]| and /)) {
        const t = piece.replace(/^[\s●○•▪◦■□►▸✓✔*·–—-]+/, "").trim().replace(/\.$/, "");
        if (t.length > 1 && t.length < 40) found.add(t);
      }
    }
    for (const k of SKILLS) {
      const re = new RegExp("(^|[^a-z0-9+#])" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^a-z0-9+#])", "i");
      if (re.test(lower)) found.add(k);
    }
    const seen = new Set();
    r.skills = [...found].filter((x) => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 30);
    r.skillsText = join(s.skills) || r.skills.join(", ");

    const ideas = [];
    for (const [re, list] of IDEAS) if (re.test(all)) for (const w of list) if (!ideas.includes(w)) ideas.push(w);
    r.ideas = ideas.length ? ideas.slice(0, 8) : ["customer service", "retail", "data entry", "warehouse"];

    if (!r.aboutMe) {
      const lastJob = (s.work.find((l) => l.length < 80) || "").replace(/\|.*$/, "").trim();
      r.aboutMe = lastJob ? `Most recently: ${lastJob}.` : "";
    }
    return r;
  }

  window.Resume = { readFile, parse, SKILLS };
})();
