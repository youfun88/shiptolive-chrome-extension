# Ship to Live: Bing, Google AI and HubSpot pull

Adds three one-click buttons to the Marketing tab. None of these has a public API. Google AI: opens Search Console's Generative AI report in a background tab with your signed-in Google session and reads its tables, the same numbers as its Export button. Google links: reads Search Console's Links report, the links Google itself counts. Bing: asks with your own signed-in session and hands the CSVs to the dashboard's existing upload. Request indexing: presses Search Console's "Request indexing" for each page Google hasn't indexed, one after another in background tabs (Google allows about 10 a day per property). HubSpot: runs the AI Search Grader in a background tab with the site's fixed inputs and saves the three scores.

Install once, in the Chrome profile signed in to Bing Webmaster Tools, Search Console and admin.shiptolive.com:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.

After this folder changes, click the reload arrow on the extension's card in `chrome://extensions`.

## Where it lives

This repo (github.com/youfun88/shiptolive-chrome-extension) is the extension's only home. Since 2026-12-08 it is no longer part of shiptolive-admin.

- **Installed copy:** a clone of this repo's `main`. Chrome loads that folder directly (Load unpacked). It stands on its own, so work in other projects never changes what Chrome runs.
- **Change it:** edit, commit and push here, on `main`.
- **Update the installed copy:** `git pull` in the installed folder, then click the reload arrow on the extension's card in `chrome://extensions`.
- The admin finds the helper through page flags (`data-stl-*` set by content.js), not the extension ID, so reinstalling needs nothing else.
