# Job Finder

A job app for your phone and PC. Every morning it finds new jobs, ranks them by how well they fit you, and keeps your saved, hidden, and applied jobs in sync.

**Nothing personal is stored in this folder.** Your name, phone, email, and answers live in
`C:\Users\YOU\JobFinder-private\my-info.json` (never uploaded) and inside the app on your own devices.

---

## (a) Open it on your PC
1. Open Opera GX and go to your app address: **https://YOUR-GITHUB-NAME.github.io/job-finder/**
2. Bookmark it (Ctrl+D).
3. First time only: tap **Apply kit**, then **Load my info file**, and pick
   `C:\Users\YOU\JobFinder-private\my-info.json`. Fill in the blank answers (street, pay, and so on) with **Edit my answers**.

## (b) Put it on your phone's home screen
- **iPhone:** open the address in **Safari**, tap the **Share** button (square with an arrow), then **Add to Home Screen**, then **Add**.
- **Android:** open the address in **Chrome**, tap the **⋮** menu, then **Add to Home screen** (or **Install app**).
- Open it from the new icon. Go to **Settings** and turn on sync (below) so your phone gets your apply kit and saved jobs.

## Turn on sync (once per device)
1. On GitHub, open **Settings → Developer settings → Personal access tokens → Tokens (classic)**, then **Generate new token (classic)**.
2. Name it `Job Finder sync`, set **Expiration** to *No expiration* (or 1 year), and tick **only** the box called **gist**.
3. Click **Generate token** and copy the key (it starts with `ghp_`).
4. In the app: **Settings**, paste the key, then tap **Turn on sync**. Do the same on your phone.

The key can only read and write your own secret notes ("gists"). It can't change your account or your code.
A secret gist is hidden from search, but anyone who has its exact web address could open it, so never share that address.
If you ever lose your phone, delete that key on GitHub and make a new one.

## (c) Check that the daily job search is running
- In the app, the top bar says **"updated"** with today's date. If the list is more than a day old it shows **⚠ list is old**.
- **Settings → Daily job search** shows a green **✓ Running** and how many jobs each source found today.
- Tap **See the daily search robot on GitHub**. A green check ✓ next to today's run means it worked. A red ✗ means it failed;
  click it and press **Re-run jobs**. You can also press **Run workflow** to search right now.

## PC auto-fill helper (Opera GX)
1. Open `opera://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick the folder `C:\Users\YOU\JobFinder\extension`.
3. Click the puzzle-piece icon in the toolbar and pin **Job Finder Auto-Fill**.
4. In the app's **Apply kit**, tap **Copy my info for the PC helper**. Open the helper, then **Paste my info**, then **Save my info**.
5. On a job application page, click the helper, then **Fill this page**. Filled boxes turn yellow.
   **It never clicks Submit and never types passwords.** Check every answer, then click Submit yourself.

## Add more local employers
Open `config.json` and copy a line in the `"employers"` list. Supported: `greenhouse`, `lever`, `smartrecruiters`, `rss`.
Employers whose job sites can't be read automatically go in `"careerPages"` as a button.

## Where the jobs come from
Remotive, Remote OK, Jobicy, Himalayas, and Arbeitnow (free public job APIs, credited in the app with links back),
plus Boyd Gaming's public job board for IP Casino Biloxi. Indeed, ZipRecruiter, Google Jobs, LinkedIn, and state job sites
are **never** copied. The Quick Search buttons just open them for you.
