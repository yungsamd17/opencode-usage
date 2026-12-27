# OpenCode Usage documentation

Track free [OpenCode](https://opencode.ai) requests against your estimated
daily limit, calibrated from your own limit marks (recency-weighted, 7-day
half-life). Paid usage shows as a smaller secondary counter below the free
hero and is hidden at zero.

Fan-made project. Not affiliated with OpenCode or Anomaly Innovations, Inc.

Live: https://oc-usage.vercel.app

## Contents

- [Architecture](#architecture)
- [Space UI base and PWA additions](#space-ui-base-and-pwa-additions)
- [API key setup](#api-key-setup)
- [Privacy and API key handling](#privacy-and-api-key-handling)
- [Data notes](#data-notes)
- [Calibration and limit-reached logic](#calibration-and-limit-reached-logic)
- [Refresh behaviour](#refresh-behaviour)
- [Icons and build step](#icons-and-build-step)
- [Self-host / deploy](#self-host--deploy)
- [Development](#development)
- [Design notes](#design-notes)
- [License](#license)

## Architecture

- Static PWA: `index.html`, `styles.css`, `app.js`, `manifest.webmanifest`,
  `sw.js`, `icons/`. Vanilla JS/CSS, no framework, no dependencies.
- One Vercel serverless function: [`../api/usage.js`](../api/usage.js).
  OpenCode's usage export blocks direct browser calls (CORS allows only
  `https://opencode.ai`), so the function forwards the request.
- No accounts, no database, no analytics, no paid wall.
- All state lives in the browser: API key, calibration marks, and the last
  usage snapshot are in `localStorage`. Nothing is stored server-side.
- Installable PWA: manifest plus generated icons, standalone display,
  offline app shell showing the last snapshot.

## Space UI base and PWA additions

The home/data screen mirrors the Muse OpenCode Usage Space
(React/TypeScript) layout, copy, and states. That Space UI is the base;
PWA-only additions are layered on top and marked `PWA addition` in
`app.js`:

- API key setup screen
- Orange API/proxy warning notice (setup screen and home footer)
- GitHub source links/icon
- Fan-made non-affiliation note
- The localStorage/proxy data layer

Copy-in procedure when the Space UI changes:

1. Copy the Space's layout values, copy, and states into `render()`,
   `dayPanel()`, `modelRow()`, and `styles.css`.
2. Re-check every block marked `PWA addition` in `app.js` still sits
   cleanly on top (setup, warning, GitHub links, non-affiliation,
   localStorage/proxy).
3. The core meter/graph/models/cap UI is not redesigned away from the
   Space.

## API key setup

1. Sign in to OpenCode Console with the account your OpenCode runs use.
   Usage is counted per workspace account, across machines, so every
   environment must be signed in to the same account for its usage to
   appear.
2. Create a **Custom** API key with only **Usage: Read**. The key must be
   created by a workspace owner/admin; members cannot read workspace
   usage.
3. Paste the key into the site's setup screen. It is validated through
   the proxy first and only saved to your browser's `localStorage` after
   a successful response, so a rejected replacement key never overwrites
   a working one.
4. Replace or remove the key any time from the footer. Removing it also
   clears the cached snapshot. Calibration marks are kept until cleared
   separately.

A read-only key can do nothing else, so even in the worst case it only
exposes usage counts.

## Privacy and API key handling

> [!WARNING]
> Your API key is stored only in your browser's `localStorage`. On refresh
> it is sent through this site's stateless Vercel proxy function to
> OpenCode. The proxy stores nothing and logs nothing.

- The key, calibration marks, and the last usage snapshot live only in
  your browser (`localStorage`).
- The key is sent per refresh to `/api/usage`, which forwards it to
  `https://opencode.ai/console/api/v2/usage/export?range=7d` and returns
  the CSV. Read [`../api/usage.js`](../api/usage.js) to audit exactly
  what the server does: it stores nothing, logs nothing, and never logs
  the key or the Authorization header. Responses carry
  `Cache-Control: no-store`.
- The proxy only accepts POST, returns a clean error for a missing key,
  and maps OpenCode 401/403 to a plain "key rejected" message.
- The service worker caches only the app shell, never `/api/` responses.
- Use a Custom Console key with only **Usage: Read** (workspace
  owner/admin) so the key can do nothing else.
- No analytics, no tracking, no third-party requests besides the proxy
  call to OpenCode.

## Data notes

- Export rows are per UTC day, member, provider, and model. The app
  aggregates them per UTC day and model.
- Free usage = zero-cost rows. Paid rows never count toward the free
  meter or calibration; they show in the paid counter, day detail, and
  model breakdown with their cost.
- Requests are the headline number. Tokens (input, output, cache read)
  are secondary detail.
- OpenCode does not publish the free cap; the estimate comes from your
  own "Mark limit reached" marks.
- Free limit reset is reported as 00:00 UTC, shown in viewer-local time
  with a countdown.
- Export totals can trail new requests by about a minute.

## Calibration and limit-reached logic

- No cap is invented before the first mark. The meter shows usage only,
  with a prompt to mark the limit when OpenCode cuts you off.
- **Mark limit reached** refreshes first, then records today's fresh free
  request count as a mark (two-tap confirm, so it is not set by
  accident). Marking again on the same UTC day replaces that day's mark
  instead of stacking another. Mark only on a day
  where usage was counted for the whole day; a partial day teaches the
  estimate a cap that is too low.
- Estimated cap is a recency-weighted average of all marks:
  weight = `0.5^(ageDays / 7)`, a 7-day half-life. Recent marks dominate,
  old marks fade to near-zero after about a month, so the estimate
  follows OpenCode's moving limit without one odd day erasing history.
- The estimate is always labelled estimated (`~269`, "Estimated cap").
  Percent used is the honest percent of the estimate.
- On a day you marked the limit, the meter also shows **Limit reached
  today** beside the honest percent, even when the estimate reads below
  100%. The label clears itself the next UTC day and "~X left" returns.
- **Clear marks** deletes the whole mark history and returns to the
  uncalibrated state.
- Marks are per browser, like the key. A new browser starts
  uncalibrated. Stored marks are validated on read: invalid dates,
  non-positive counts, and future-dated marks are dropped, future
  timestamps are clamped, and duplicate same-day marks collapse to the
  latest.

## Refresh behaviour

- Refresh on open and on returning to the tab when the last fetch is
  over three minutes old, plus a manual Refresh button that always
  refreshes. The updated time sits under the button.
- Refresh goes browser → `/api/usage` proxy → OpenCode export, so it
  normally lands in about a second.
- The last snapshot renders instantly from `localStorage` while a
  refresh runs; the reset countdown text updates every minute without
  re-rendering the page, so focus is never stolen.
- Errors show plainly (missing/rejected key, OpenCode unreachable)
  instead of spinning.

## Icons and build step

PNG icons are generated at build time, not committed. The only build
step runs `scripts/generate-icons.mjs`, a zero-dependency Node script
that draws the same terminal-prompt shapes as `icons/icon.svg` and
writes:

- `icons/icon-192.png`, `icons/icon-512.png` (purpose any)
- `icons/icon-maskable-512.png` (purpose maskable)
- `icons/apple-touch-icon.png` (180)
- `icons/favicon-32.png` and `favicon.ico`

Generated files are gitignored; `vercel.json` runs the generator as the
build command so every Git deployment includes them. A Python version
(`scripts/generate-icons.py`) produces the same set locally.

## Self-host / deploy

Deploy the folder to Vercel (or any host that runs the `api/usage.js`
serverless function). No environment variables.

```sh
vercel deploy --prod
# or locally, no dependencies:
node scripts/generate-icons.mjs
```

Notes for a fork:

- `vercel.json` sets the icon build command, output directory, and
  cache headers (`no-store` for `/api/*`, `no-cache` for `sw.js`).
- Bump the service worker cache version in `sw.js` when shell files
  change, so installed copies pick up the new version.
- The proxy forwards whatever key the visitor pastes; a self-hosted
  copy never needs your own key or any secret in the repo.

## Development

- No dependencies and no bundler. Edit `index.html`, `styles.css`,
  `app.js`, `api/usage.js` directly.
- Syntax-check with `node --check app.js`, `node --check api/usage.js`,
  `node --check sw.js`.
- Before pushing UI changes, run `npm test`. It syntax-checks, then runs
  `scripts/check-overflow.mjs`: headless Chrome renders the app at
  320/360/390/412/430px in dark and light with worst-case fixtures
  (calibrated limit-reached, uncalibrated, long model names with all
  7 days high, setup screen) and fails on any horizontal overflow.
  It asserts against the requested width because mobile Chrome expands
  the layout viewport to fit too-wide content, which hides clipping
  from a plain scrollWidth check. Needs a Chrome/Chromium binary
  (found via `$CHROME_BIN`, the Playwright cache, or PATH); no npm
  dependencies. Fixture screenshot:
  `node scripts/check-overflow.mjs --screenshot=out.png --width=412 --theme=dark --scenario=limit`.
- Keep PWA-only code marked `PWA addition` in `app.js` (see
  [Space UI base and PWA additions](#space-ui-base-and-pwa-additions)).
- Never commit secrets: no API keys, tokens, or `.env` files. The app
  needs none.

## Design notes

- OpenCode design language: warm cream / near-black palette, monospace,
  bracketed `[0]`–`[3]` section markers, small radii, divider-light.
- Less word-heavy by design: meter, graph, and share bars carry the
  meaning; labels stay short and literal. Bars are labelled once per
  group ("share of day" in the day panel, "weight in estimate" above
  calibration marks). Essential honesty labels (estimated cap, limit
  reached, free vs paid) always stay.
- Accessibility: WCAG AA text contrast in dark and light themes, visible
  focus rings, tap targets at least 40px, meter as a labelled
  progressbar, graph days as pressed-state buttons with full date
  labels, colour never the only signal, reduced-motion respected.
- Graph cap line is labelled in the section header legend (`cap ~269`)
  so it can never overlap day numbers or bars.

## License

MIT
