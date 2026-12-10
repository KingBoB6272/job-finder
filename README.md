# Job Finder

A free job app for phones and computers. Upload your resume, pick the jobs you want, and it finds matching jobs every day.
Anyone can use it: just share the link. **Each person's resume stays on their own device.** It is never uploaded.

## Using it
1. Open the app link. On your phone you can add it to your home screen:
   - **iPhone:** in Safari tap **Share**, then **Add to Home Screen**.
   - **Android:** in Chrome tap **⋮**, then **Add to Home screen** (or **Install app**).
2. Upload your resume (PDF, Word .docx, or text), or paste it, or type your info.
3. Check your details: ZIP code, the jobs you want, your skills, hours (part-time, full-time, or either), how far you'll travel,
   and whether to hide jobs that ask for experience.
4. Tap **Show my jobs**. Each job gets a fit score. **⚡ Quick Apply** copies a cover note, opens the real application,
   and marks the job Applied. You always click Submit yourself.

## Share it
Tap **↗ Share** at the top (or Settings → Share the link). Nobody can see anyone else's info.

## Finding better matches
- **🔄 Search now** (top of the Jobs page) checks every source right away, shows a progress bar, and puts new jobs first.
- Each job card says **why** it matched, for example "Matches: IT support (title) · 8 mi away · part-time".
- **Settings → 🎯 Match settings**: lowest match score, "never show" words, "must have" words, manager jobs on/off,
  college degree, licenses you have, and extra employer job boards (Greenhouse, Lever, Ashby, SmartRecruiters, Paylocity links).
- **Search more job sites** has a row for each of your job titles with Indeed, ZipRecruiter, Google Jobs and LinkedIn
  already searched for your area, distance, and jobs posted in the last day.

## Check that the daily job search is running
- The robot runs 3 times a day (5 AM, 11 AM, 5 PM Mississippi time).
- The top bar shows when the list was last updated, and warns you if it's more than a day old.
- **Settings → Daily job search** shows a green **✓ Running** and how many jobs each source found.
- **See the daily search robot** opens GitHub. A green check ✓ means today's search worked. A red ✗ means it failed:
  open it and press **Re-run jobs**.

## Sync your phone and computer (optional)
1. On GitHub: **Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic)**.
2. Tick **only** the **gist** box, generate it, and copy the key (starts with `ghp_`).
3. In the app: **Settings**, paste the key, then tap **Turn on sync**. Do the same on your other device.

A secret gist is hidden from search, but anyone with its exact web address could open it, so never share that address.

## PC auto-fill helper
In the app: **Apply kit → Download the helper**, unzip it, open `chrome://extensions` (or `edge://extensions`, `opera://extensions`),
turn on **Developer mode**, click **Load unpacked**, and pick the **extension** folder.
It fills in application forms with your answers. **It never clicks Submit and never types passwords.**

## For the app owner
- `config.json` controls which jobs are collected each day and which local employer buttons appear in which area.
- `scripts\publish.ps1` uploads changes to GitHub. It never uploads resumes, PDFs, Word files, or the private folder.

## Where the jobs come from
Remotive, Remote OK, Jobicy, Himalayas, and Arbeitnow (free public job APIs, credited in the app with links back),
plus employers' own public job lists: Oracle career sites (Memorial Hospital, Dollar General, AutoZone, Sherwin-Williams,
Quest, Securitas), school districts on Frontline AppliTrack, SmartRecruiters, Greenhouse, Lever, Ashby and Paylocity.
Each was checked: public, no key, and its robots.txt allows it. Sites that block robots stay as plain buttons. Indeed, ZipRecruiter, Google Jobs, LinkedIn, Snagajob, and state job sites are **never** copied.
The search buttons just open them for you.
