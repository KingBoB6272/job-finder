"""Reads and updates the Claude apply queue stored in the owner's secret sync gist.
Uses the GitHub CLI (gh) that is already signed in on this PC. No API keys.

  python scripts/apply_queue.py list                      -> queue, profile, and saved answers (JSON)
  python scripts/apply_queue.py set JOB_ID STATUS "note"  -> STATUS: working, needs-you, filled, submitted, skipped, waiting
  python scripts/apply_queue.py ask JOB_ID "question" [choice1|choice2]  -> puts a question on the app's Questions page
  python scripts/apply_queue.py applied             -> jobs marked Applied + email ids already saved as replies
  python scripts/apply_queue.py reply EMAIL_ID JOB_ID|- KIND "summary" [from] [date] [url] [company] [title]
        KIND: interview, offer, next-step, received, rejected, other   -> shows in the app under My jobs > Replies
  python scripts/apply_queue.py clear               -> empties the queue
"""
import json
import subprocess
import sys
import tempfile
import time
import hashlib

DESC = "Job Finder sync data (secret - do not share)"
FILE = "jobfinder-sync.json"


def gh(*args, body=None):
    cmd = ["gh", "api", *args]
    tmp = None
    if body is not None:
        tmp = tempfile.NamedTemporaryFile("w", delete=False, suffix=".json", encoding="utf-8")
        json.dump(body, tmp)
        tmp.close()
        cmd += ["--input", tmp.name]
    out = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
    if out.returncode != 0:
        sys.exit("GitHub error: " + out.stderr.strip())
    return json.loads(out.stdout) if out.stdout.strip() else {}


def find_gist():
    for g in gh("gists?per_page=100"):
        if g.get("description") == DESC:
            return g["id"]
    sys.exit("No sync note found. In the app, open Settings and turn on sync first.")


def load():
    gid = find_gist()
    f = gh(f"gists/{gid}")["files"].get(FILE)
    if not f:
        sys.exit("The sync note is empty.")
    content = f["content"]
    if f.get("truncated"):
        content = subprocess.run(["gh", "api", f["raw_url"]], capture_output=True, text=True, encoding="utf-8").stdout
    return gid, json.loads(content)


def save(gid, state):
    gh(f"gists/{gid}", "-X", "PATCH", body={"files": {FILE: {"content": json.dumps(state)}}})


def now():
    return int(time.time() * 1000)


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    cmd = sys.argv[1]
    gid, state = load()
    jobs = state.setdefault("jobs", {})

    if cmd == "list":
        queue = [{"id": jid, "title": v["job"].get("title"), "company": v["job"].get("company"), "url": v["job"].get("url"),
                  "status": (v.get("claude") or {}).get("status", "waiting"), "note": (v.get("claude") or {}).get("note", ""),
                  "coverNote": v.get("coverNote", "")}
                 for jid, v in jobs.items() if v.get("s") == "queued"]
        answers = [{"q": q["q"], "a": q["a"]} for q in state.get("questions", {}).values() if q.get("a")]
        waiting = [{"q": q["q"], "job": (q.get("job") or {}).get("title")} for q in state.get("questions", {}).values() if not q.get("a")]
        print(json.dumps({"queue": queue, "profile": (state.get("profile") or {}).get("data", {}),
                          "savedAnswers": answers, "unansweredQuestions": waiting}, indent=1, ensure_ascii=False))
        return

    if cmd == "applied":
        out = [{"id": jid, "title": v["job"].get("title"), "company": v["job"].get("company"),
                "appliedOn": time.strftime("%Y-%m-%d", time.localtime(v.get("t", 0) / 1000))}
               for jid, v in jobs.items() if v.get("s") == "applied" and v.get("job")]
        known = list(state.get("replies", {}).keys())
        print(json.dumps({"applied": out, "alreadySavedEmailIds": known}, indent=1, ensure_ascii=False))
        return

    if cmd == "reply" and len(sys.argv) >= 6:
        # reply EMAIL_ID JOB_ID|- KIND "summary" [from] [date] [url] [company] [title]
        rid, jid, kind, summary = sys.argv[2:6]
        extra = sys.argv[6:] + [""] * 5
        sender, date, url, company, title = extra[:5]
        job = (jobs.get(jid) or {}).get("job", {}) if jid != "-" else {}
        state.setdefault("replies", {})[rid] = {
            "jobId": jid if jid != "-" else None, "kind": kind, "summary": summary, "from": sender, "date": date,
            "url": url, "company": company or job.get("company"), "title": title or job.get("title"),
            "seen": False, "t": now()}
        save(gid, state)
        print(f"Saved reply {rid} ({kind}).")
        return

    if cmd == "clear":
        n = 0
        for v in jobs.values():
            if v.get("s") == "queued":
                v.update({"s": "", "claude": None, "t": now()})
                n += 1
        state["questions"] = {k: q for k, q in state.get("questions", {}).items() if q.get("a")}
        save(gid, state)
        print(f"Cleared {n} job(s) from the queue.")
        return

    if cmd == "set" and len(sys.argv) >= 4:
        jid, status = sys.argv[2], sys.argv[3]
        note = sys.argv[4] if len(sys.argv) > 4 else ""
        if jid not in jobs:
            sys.exit("No job with that id in the queue.")
        e = jobs[jid]
        e["claude"] = {"status": status, "note": note, "t": now()}
        if status == "submitted":
            e["s"] = "applied"
        e["t"] = now()
        save(gid, state)
        print(f"Set {jid} to {status}.")
        return

    if cmd == "ask" and len(sys.argv) >= 4:
        jid, question = sys.argv[2], sys.argv[3]
        choices = sys.argv[4].split("|") if len(sys.argv) > 4 and sys.argv[4] else []
        job = (jobs.get(jid) or {}).get("job", {})
        qid = hashlib.sha1(question.lower().encode()).hexdigest()[:10]
        state.setdefault("questions", {})[qid] = {"q": question, "a": "", "choices": choices, "t": now(),
                                                  "job": {"id": jid, "title": job.get("title"), "company": job.get("company")}}
        if jid in jobs:
            jobs[jid]["claude"] = {"status": "needs-info", "note": question, "t": now()}
            jobs[jid]["t"] = now()
        save(gid, state)
        print(f"Asked: {question}")
        return

    sys.exit(__doc__)


if __name__ == "__main__":
    main()
