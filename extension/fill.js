/* Job Finder auto-fill. FILLS FIELDS ONLY.
   It never clicks, never presses Enter, never submits, and never touches password,
   payment, bank, ID-number, or file-upload fields. You review and click Submit yourself. */
(function () {
  if (globalThis.jobFinderFill) return;

  const NEVER = /pass(word|code)?|pwd|\bpin\b|ssn|social.?security|card.?(number|no)|credit|cvv|cvc|security.?code|routing|account.?(number|no)|bank|iban|license.?number|passport|\bdob\b|birth|captcha|otp|one.?time|verification.?code|username|user.?name|login/i;
  const SKIP_TYPES = new Set(["password", "hidden", "file", "submit", "button", "reset", "image", "checkbox", "radio", "search", "range", "color"]);
  const AUTOCOMPLETE = {
    "given-name": "firstName", "family-name": "lastName", name: "fullName", email: "email", tel: "phone",
    "tel-national": "phone", "street-address": "street", "address-line1": "street", "address-level2": "city",
    "address-level1": "state", "postal-code": "zip", url: "linkedin",
  };
  const RULES = [
    [/middle|maiden|nick/i, null],
    [/first.?name|given.?name|fname|forename/i, "firstName"],
    [/last.?name|surname|family.?name|lname/i, "lastName"],
    [/full.?name|legal.?name|applicant.?name|your.?name|^\s*name\s*\*?\s*$/i, "fullName"],
    [/e.?mail/i, "email"],
    [/phone|mobile|cell|telephone/i, "phone"],
    [/zip|postal/i, "zip"],
    [/\bcity\b|\btown\b/i, "city"],
    [/\bstate\b|province/i, "state"],
    [/street|address.?(line)?.?1|^\s*address\s*\*?\s*$|mailing.?address|home.?address/i, "street"],
    [/linkedin|website|portfolio/i, "linkedin"],
    [/why.*(work|join|interest|apply|want)|interest(ed)? in (this|the|our)/i, "whyWork"],
    [/about (yourself|you)|summary|describe yourself/i, "aboutMe"],
    [/availab|schedule|hours.*(work|available)|which shifts/i, "availability"],
    [/desired.?(pay|salary|wage|rate)|salary|pay.?expect|compensation|wage/i, "desiredPay"],
    [/start.?date|when can you start|able to start/i, "startDate"],
    [/authori[sz]ed|legally|eligible to work|right to work/i, "authorized"],
    [/18|eighteen/i, "over18"],
    [/reference/i, "references"],
    [/school|college|university|education/i, "education"],
    [/skill/i, "skills"],
    [/work.?history|employment.?history|previous.?employ|experience/i, "workHistory"],
  ];
  const STATES = { MS: "Mississippi", AL: "Alabama", LA: "Louisiana", FL: "Florida", TX: "Texas", TN: "Tennessee", GA: "Georgia" };

  function describe(el) {
    const bits = [el.name, el.id, el.placeholder, el.getAttribute("aria-label"), el.title];
    if (el.id) document.querySelectorAll(`label[for="${CSS.escape(el.id)}"]`).forEach((l) => bits.push(l.textContent));
    const wrap = el.closest("label"); if (wrap) bits.push(wrap.textContent);
    const by = el.getAttribute("aria-labelledby");
    if (by) by.split(/\s+/).forEach((id) => { const n = document.getElementById(id); if (n) bits.push(n.textContent); });
    if (bits.filter(Boolean).join("").length < 3) { // look at the text just before the field
      let p = el.previousElementSibling || (el.parentElement && el.parentElement.previousElementSibling);
      if (p) bits.push(p.textContent.slice(0, 120));
    }
    return bits.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }

  function setValue(el, v) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v); // works with React-style forms too
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function pickOption(sel, v) {
    const want = [v, STATES[v] || ""].filter(Boolean).map((s) => s.toLowerCase());
    const opt = [...sel.options].find((o) => want.includes(o.text.trim().toLowerCase()) || want.includes(o.value.trim().toLowerCase()))
      || [...sel.options].find((o) => want[0].length > 2 && o.text.toLowerCase().startsWith(want[0]));
    return opt ? opt.value : null;
  }

  globalThis.jobFinderFill = function (p) {
    const vals = { ...p, fullName: [p.firstName, p.lastName].filter(Boolean).join(" ") };
    let filled = 0;
    const fields = document.querySelectorAll("input, textarea, select");
    for (const el of fields) {
      const type = (el.type || "").toLowerCase();
      if (SKIP_TYPES.has(type) || el.disabled || el.readOnly) continue;
      if (el.offsetParent === null && getComputedStyle(el).position !== "fixed") continue; // invisible
      if (el.tagName !== "SELECT" && el.value) continue; // never overwrite what's already there
      const desc = describe(el);
      if (NEVER.test(desc) || NEVER.test(el.getAttribute("autocomplete") || "")) continue;
      let key = AUTOCOMPLETE[(el.getAttribute("autocomplete") || "").toLowerCase()];
      if (!key) for (const [re, k] of RULES) if (re.test(desc)) { key = k; break; }
      if (!key) continue;
      if (key === "workHistory" && el.tagName !== "TEXTAREA") continue;
      if (key === "street" && type === "email") continue;
      let v = vals[key];
      if (!v) continue;
      if (type === "email" && key !== "email") continue;
      if (type === "tel" && key !== "phone") continue;
      if (el.tagName === "SELECT") {
        if (el.selectedIndex > 0) continue;
        v = pickOption(el, v); if (v == null) continue;
      }
      setValue(el, v);
      el.style.outline = "3px solid #f59e0b"; el.style.backgroundColor = "#fffbeb";
      filled++;
    }
    if (window === window.top) showBanner(filled);
    return filled;
  };

  function showBanner(n) {
    document.getElementById("jobfinder-banner")?.remove();
    const b = document.createElement("div");
    b.id = "jobfinder-banner";
    b.setAttribute("role", "alert");
    b.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#1d4ed8;color:#fff;font:600 16px system-ui,sans-serif;padding:14px 18px;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.3);max-width:92vw;display:flex;gap:14px;align-items:center";
    const t = document.createElement("span");
    t.textContent = n
      ? `Job Finder filled ${n} field${n === 1 ? "" : "s"} (yellow). Check every answer, then click Submit yourself.`
      : "Job Finder didn't find fields it knows on this page. Use the Apply kit to copy and paste.";
    const x = document.createElement("button");
    x.textContent = "OK";
    x.type = "button";
    x.style.cssText = "background:#fff;color:#1d4ed8;border:0;border-radius:8px;padding:6px 14px;font:700 15px system-ui;cursor:pointer";
    x.addEventListener("click", () => b.remove());
    b.append(t, x);
    document.body.append(b);
  }
})();
