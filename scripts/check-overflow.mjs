#!/usr/bin/env node
/*
 * Pre-push overflow gate: renders the PWA in headless Chrome at phone
 * widths (320-430px), dark and light, with worst-case fixture data, and
 * fails if anything sticks out horizontally (document scrollWidth wider
 * than the viewport, or any element's box crossing either edge).
 *
 * Usage:
 *   node scripts/check-overflow.mjs            # full gate
 *   node scripts/check-overflow.mjs --screenshot=out.png --width=412 \
 *        --theme=dark --scenario=limit         # one fixture screenshot
 *
 * Zero dependencies: Node built-ins + a Chrome/Chromium binary found via
 * $CHROME_BIN, the Playwright cache, or PATH. Exits 2 if none is found.
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map(a => {
  const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true];
}));

/* ---------- fixtures (dates relative to today, UTC, like the app) ---------- */
const dayStr = off => {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + off))
    .toISOString().slice(0, 10);
};
const day = (off, free, extra = {}) => ({
  day: dayStr(off), requests: free + (extra.paid || 0),
  input: extra.freeInput ?? free * 3300, output: extra.freeOutput ?? free * 1070,
  cache: extra.freeCache ?? free * 91000, cost: extra.paidCost || 0,
  freeRequests: free, freeInput: extra.freeInput ?? free * 3300,
  freeOutput: extra.freeOutput ?? free * 1070, freeCache: extra.freeCache ?? free * 91000,
  paidRequests: extra.paid || 0, paidCost: extra.paidCost || 0,
  models: extra.models || [{ model: 'deepseek-v4.1-flash-free', provider: 'opencode',
    requests: free, input: extra.freeInput ?? free * 3300,
    output: extra.freeOutput ?? free * 1070, cache: 0, cost: 0 }],
});
const snap = days => JSON.stringify({ days, fetchedAt: new Date().toISOString() });
const mark = (off, free) => ({ at: new Date(Date.now() + off * 86400000).toISOString(),
  day: dayStr(off), freeRequests: free, models: [] });

const SCENARIOS = {
  // Calibrated, limit reached today, paid overflow (the reported screenshot).
  limit: {
    'oc.key': 'fixture',
    'oc.marks': JSON.stringify([mark(0, 264)]),
    'oc.snapshot': snap([
      day(-2, 157), day(-1, 275),
      day(0, 264, { paid: 12, paidCost: 0.0249, freeInput: 873258,
        freeOutput: 284041, freeCache: 24234752,
        models: [
          { model: 'deepseek-v4.1-flash-free', provider: 'opencode', requests: 264,
            input: 873258, output: 284041, cache: 24234752, cost: 0 },
          { model: 'deepseek-v4.1-flash', provider: 'opencode', requests: 12,
            input: 120000, output: 56800, cache: 0, cost: 0.0249 },
        ] }),
    ]),
  },
  // Uncalibrated, zero paid.
  uncalibrated: {
    'oc.key': 'fixture', 'oc.marks': '[]',
    'oc.snapshot': snap([day(-1, 98), day(0, 42)]),
  },
  // Worst case: all 7 days high, long model names, big numbers, two marks.
  worst: {
    'oc.key': 'fixture',
    'oc.marks': JSON.stringify([mark(-1, 275), mark(0, 290)]),
    'oc.snapshot': snap([260, 272, 285, 290, 268, 275, 290].map((v, i) =>
      day(i - 6, v, i === 6 ? { paid: 1234, paidCost: 12.3456,
        freeInput: 12345678, freeOutput: 3456789, freeCache: 98765432,
        models: [
          { model: 'some-very-long-model-name-v9.9-turbo-preview-free', provider: 'opencode',
            requests: 290, input: 12345678, output: 3456789, cache: 0, cost: 0 },
          { model: 'another-extremely-long-paid-model-name-2026-edition', provider: 'opencode',
            requests: 1234, input: 2345678, output: 765432, cache: 0, cost: 12.3456 },
        ] } : {}))),
  },
  // Setup screen (no key).
  setup: {},
};

/* ---------- static server ---------- */
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = join(ROOT, path === '/' ? 'index.html' : path);
  if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-store' });
  res.end(readFileSync(file));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;

/* ---------- find Chrome ---------- */
function findChrome() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(cache)) for (const d of readdirSync(cache)) {
    for (const rel of ['chrome-headless-shell-linux64/chrome-headless-shell',
                       'chrome-linux/chrome', 'chrome-linux64/chrome']) {
      const p = join(cache, d, rel); if (existsSync(p)) return p;
    }
  }
  for (const p of ['/opt/meta-chromium/chrome', '/usr/bin/chromium',
    '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable']) if (existsSync(p)) return p;
  return null;
}
const chromeBin = findChrome();
if (!chromeBin) {
  console.error('check-overflow: no Chrome/Chromium found (set CHROME_BIN). Gate not run.');
  server.close(); process.exit(2);
}

/* ---------- CDP plumbing ---------- */
const profile = mkdtempSync(join(tmpdir(), 'oc-overflow-'));
const chrome = spawn(chromeBin, ['--headless', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  chrome.stderr.on('data', d => {
    buf += d;
    const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) resolve(m[1]);
  });
  chrome.on('exit', () => reject(new Error('Chrome exited early: ' + buf.slice(-400))));
  setTimeout(() => reject(new Error('Chrome DevTools timeout')), 15000);
});
const ws = new WebSocket(wsUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0; const pending = new Map();
ws.onmessage = e => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
};
const send = (method, params = {}, sessionId) => new Promise(resolve => {
  const id = ++seq; pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
const cdp = (method, params) => send(method, params, sessionId);
await cdp('Page.enable'); await cdp('Runtime.enable');

async function evaluate(expression) {
  const { result, exceptionDetails } = (await cdp('Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true })).result;
  if (exceptionDetails) throw new Error(exceptionDetails.text || 'evaluate failed');
  return result.value;
}

async function load(scenario, width, theme, height = 900, dsf = 1) {
  await cdp('Emulation.setDeviceMetricsOverride',
    { width, height, deviceScaleFactor: dsf, mobile: true });
  await cdp('Emulation.setEmulatedMedia',
    { features: [{ name: 'prefers-color-scheme', value: theme }] });
  const seed = `localStorage.clear();` + Object.entries(SCENARIOS[scenario])
    .map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)},${JSON.stringify(v)});`).join('');
  const { result: { identifier } } =
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: seed });
  await cdp('Page.navigate', { url: `${BASE}/?gate=${Date.now()}` });
  for (let i = 0; i < 50; i++) {
    if (await evaluate(`document.readyState==='complete' && document.getElementById('app').children.length>0`)) break;
    await new Promise(r => setTimeout(r, 100));
  }
  await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
}

// Probe against the *requested* width, not innerWidth: when content is
// too wide, mobile Chrome expands the layout viewport to fit it, so
// innerWidth grows and a naive scrollWidth check passes while the user
// sees clipping. innerWidth !== requested width is itself a failure.
const probe = width => `(() => {
  const iw = ${width}, out = [];
  for (const el of document.querySelectorAll('body *')) {
    if (el.classList && el.classList.contains('sr-only')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.right > iw + 0.5 || r.left < -0.5) {
      out.push(el.tagName.toLowerCase() + (el.className && typeof el.className === 'string'
        ? '.' + el.className.trim().replace(/\\s+/g, '.') : '')
        + ' [' + Math.round(r.left) + '..' + Math.round(r.right) + '] "'
        + (el.textContent || '').trim().slice(0, 40) + '"');
      if (out.length >= 6) break;
    }
  }
  const hero = document.querySelector('.hero')?.getBoundingClientRect();
  const reset = document.querySelector('.reset-block')?.getBoundingClientRect();
  // At 360px and up the Resets block must sit beside the hero, not wrap
  // below it (the hero "free" suffix spacing once pushed it down).
  const resetWrapped = iw >= 360 && hero && reset
    ? !(reset.left >= hero.right - 0.5 && reset.top < hero.bottom && reset.bottom > hero.top)
    : false;
  return { iw: window.innerWidth, docW: document.documentElement.scrollWidth,
           bodyW: document.body.scrollWidth, offenders: out, resetWrapped };
})()`;

/* ---------- run ---------- */
let failures = 0;
try {
  if (args.screenshot) {
    const width = +(args.width || 412), theme = args.theme || 'dark';
    const scenario = args.scenario || 'limit';
    await load(scenario, width, theme, 915, 2);
    const { result: { data } } = await cdp('Page.captureScreenshot', { format: 'png' });
    writeFileSync(args.screenshot, Buffer.from(data, 'base64'));
    console.log(`screenshot: ${args.screenshot} (${width}px ${theme} ${scenario})`);
  } else {
    const widths = [320, 360, 390, 412, 430];
    for (const scenario of Object.keys(SCENARIOS))
      for (const theme of ['dark', 'light'])
        for (const width of widths) {
          await load(scenario, width, theme);
          const r = await evaluate(probe(width));
          const bad = r.iw !== width || r.docW > width || r.bodyW > width || r.offenders.length || r.resetWrapped;
          if (bad) {
            failures++;
            console.log(`FAIL ${scenario} ${theme} ${width}px: layout viewport ${r.iw}, ` +
              `doc ${r.docW}, body ${r.bodyW}` + (r.resetWrapped ? ', Resets block wrapped below hero' : ''));
            r.offenders.forEach(o => console.log('     ' + o));
          }
        }
    const total = Object.keys(SCENARIOS).length * 2 * widths.length;
    console.log(failures
      ? `check-overflow: ${failures}/${total} combos overflow`
      : `check-overflow: OK, ${total} combos (4 scenarios x dark/light x 320/360/390/412/430), no horizontal overflow`);
  }
} finally {
  ws.close(); chrome.kill(); server.close();
}
process.exit(failures ? 1 : 0);
