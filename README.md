# Ship to Live: Bing, Google AI and HubSpot pull

Adds three one-click buttons to the Marketing tab. None of these has a public API. Google AI: opens Search Console's Generative AI report in a background tab with your signed-in Google session and reads its tables, the same numbers as its Export button. Google links: reads Search Console's Links report, the links Google itself counts. Bing: asks with your own signed-in session and hands the CSVs to the dashboard's existing upload. Request indexing: presses Search Console's "Request indexing" for each page Google hasn't indexed, one after another in background tabs (Google allows about 10 a day per property). HubSpot: runs the AI Search Grader in a background tab with the site's fixed inputs and saves the three scores.

Install once, in the Chrome profile signed in to Bing Webmaster Tools, Search Console and admin.shiptolive.com:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.

After this folder changes, click the reload arrow on the extension's card in `chrome://extensions`.

## Automatic run (1.5.0)

About every 3 days the helper runs Copilot, Google links, Request indexing and Google AI on its own. Every 10 minutes it checks: Chrome is open, nobody has touched the computer for 10 minutes, and the last full run was 3 or more days ago. Then it opens `admin.shiptolive.com/marketing/helper-auto?helper=auto` in a small window. That page gets the site list from the admin, runs each site's due steps through the jobs above (marked `auto`), saves the results the same way a click does, and says done; the helper then closes the window.

- As soon as someone uses the computer again, the next automatic step is refused ("paused") and the rest waits for the next idle stretch (retried after an hour at the earliest).
- If the page never says it started (for example the dashboard is signed out), the window is closed and it tries again later. A run is closed after 90 minutes at most.
- A Google robot check stops the Google steps and leaves that Search Console window open for a person. The helper never tries to answer it.
- The page shows each site's last run; the dashboard tiles show 「自動執行」 with the date and outcome.

## Where it lives

This repo (github.com/youfun88/shiptolive-chrome-extension) is the extension's only home. Since 2026-12-08 it is no longer part of shiptolive-admin.

- **Installed copy:** a clone of this repo's `main`. Chrome loads that folder directly (Load unpacked). It stands on its own, so work in other projects never changes what Chrome runs.
- **Change it:** edit, commit and push here, on `main`.
- **Update the installed copy:** `git pull` in the installed folder, then click the reload arrow on the extension's card in `chrome://extensions`.
- The admin finds the helper through page flags (`data-stl-*` set by content.js), not the extension ID, so reinstalling needs nothing else.
