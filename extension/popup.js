const msg = (t) => (document.getElementById("msg").textContent = t);

async function showWho() {
  const { profile } = await chrome.storage.local.get("profile");
  document.getElementById("who").textContent = profile && profile.firstName
    ? `Ready to fill as ${profile.firstName} ${profile.lastName || ""}`
    : "No info saved yet. Open \"Paste my info\" below.";
  return profile;
}

document.getElementById("save").onclick = async () => {
  try {
    const data = JSON.parse(document.getElementById("paste").value);
    if (!data.jobFinderProfile) throw new Error();
    delete data.jobFinderProfile;
    await chrome.storage.local.set({ profile: data });
    document.getElementById("paste").value = "";
    msg("Saved ✓");
    showWho();
  } catch {
    msg("That didn't look right. Copy it again from the Apply kit.");
  }
};

document.getElementById("fill").onclick = async () => {
  const profile = await showWho();
  if (!profile) return msg("Paste your info first.");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["fill.js"] });
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: (p) => globalThis.jobFinderFill(p),
      args: [profile],
    });
    const n = results.reduce((s, r) => s + (r.result || 0), 0);
    msg(n ? `Filled ${n} fields. Check them, then click Submit yourself.` : "No fields I know on this page.");
  } catch (e) {
    msg("Can't fill this page (browser settings pages can't be filled).");
  }
};

showWho();
