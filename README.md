# OpenCode Usage

Track free [OpenCode](https://opencode.ai) requests against your estimated
daily limit, calibrated from your own limit marks (recency-weighted, 7-day
half-life). Paid usage shows as a smaller secondary counter below the free
hero and is hidden at zero.

Fan-made project. Not affiliated with OpenCode or Anomaly Innovations, Inc.

Live: https://opencode-meter.vercel.app

## Architecture

- Static PWA: `index.html`, `styles.css`, `app.js`, `manifest.webmanifest`,
  `sw.js`, `icons/`.
- One Vercel serverless function: [`api/usage.js`](api/usage.js).
  OpenCode's usage export blocks direct browser calls (CORS allows only
  `https://opencode.ai`), so the function forwards the request.
- No accounts, no database, no analytics, no paid wall.
- UI base: the home/data screen mirrors the Muse OpenCode Usage Space
  (React/TypeScript) layout, copy, and states. PWA-only additions are
  layered on top and marked `PWA addition` in `app.js`: API key setup
  screen, orange API/proxy warning notice, GitHub source links/icon,
  fan-made non-affiliation note, and the localStorage/proxy data layer.
  When the Space UI changes, copy its values into `render()`,
  `dayPanel()`, `modelRow()`, and `styles.css`, then re-check the
  marked additions. The core meter/graph/models/cap UI is not
  redesigned away from the Space.

## Privacy and API key handling

> [!WARNING]
> Your API key is stored only in your browser's `localStorage`. On refresh
> it is sent through this site's stateless Vercel proxy function to
> OpenCode. The proxy stores nothing and logs nothing.

- The key, calibration marks, and the last usage snapshot live only in
  your browser (`localStorage`).
- The key is sent per refresh to `/api/usage`, which forwards it to
  `https://opencode.ai/console/api/v2/usage/export?range=7d` and returns
  the CSV. Read [`api/usage.js`](api/usage.js) to audit exactly what the
  server does: it stores nothing, logs nothing, and never logs the key or
  the Authorization header. Responses carry `Cache-Control: no-store`.
- The service worker caches only the app shell, never `/api/` responses.
- Use a Custom Console key with only **Usage: Read** (workspace
  owner/admin) so the key can do nothing else.

## Data notes

- Export rows are per UTC day, member, provider, and model.
- Free usage = zero-cost rows. Paid rows never count toward the free
  meter or calibration.
- OpenCode does not publish the free cap; the estimate comes from your
  own "Mark limit reached" marks.
- Free limit reset is reported as 00:00 UTC, shown in viewer-local time.

## Self-host / deploy

Deploy the folder to Vercel (or any host that runs the `api/usage.js`
serverless function). No environment variables. The only build step
generates the PNG icons (192, 512, maskable 512, apple-touch 180,
favicon) from the `icons/icon.svg` shapes, so Git deployments include
them even though the binary files are not committed:

```sh
vercel deploy --prod
# or locally, no dependencies:
node scripts/generate-icons.mjs
```

## License

MIT
