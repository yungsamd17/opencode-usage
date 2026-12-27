# OpenCode Meter

Track free [OpenCode](https://opencode.ai) usage against your estimated daily limit.

**Live: https://opencode-meter.vercel.app**

Fan-made project. Not affiliated with OpenCode or Anomaly Innovations, Inc.

## What it shows

- Free requests today, with a meter against your estimated daily cap
- Cap calibrated from your own limit marks, recent marks weighted heavier
- Paid overflow as a small secondary counter, hidden at zero
- Last 7 days graph, per-day detail, and per-model breakdown

Your API key stays in your browser. No accounts, no database, no analytics, no paid wall.

## Quick start

1. Open the [live site](https://opencode-meter.vercel.app).
2. In OpenCode Console, create a Custom key with only **Usage: Read** (workspace owner/admin).
3. Paste the key into the site. It is stored only in your browser.

When OpenCode cuts you off, tap **Mark limit reached** to calibrate the cap estimate.

> [!WARNING]
> **Fan-made project, not affiliated with OpenCode or Anomaly Innovations, Inc.**
> The daily cap is an estimate calibrated from your own limit marks, not an
> official OpenCode limit. **Your API key stays in your browser storage and is
> sent on refresh through a stateless proxy that stores and logs nothing.**
> Full details in [docs/DOCUMENTATION.md](docs/DOCUMENTATION.md).

## Docs

Full details: [docs/DOCUMENTATION.md](docs/DOCUMENTATION.md)

## License

MIT
