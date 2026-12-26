#!/usr/bin/env node
// Generate the PWA PNG icons from the same shapes as icons/icon.svg.
// No dependencies: PNG encoding via node:zlib. Runs as the Vercel build
// command so Git deployments include the icons (binary files are not in
// the repository).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BG = [32, 29, 29]; // #201d1d
const FG = [253, 252, 252]; // #fdfcfc

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  const ex = ax + t * dx - px;
  const ey = ay + t * dy - py;
  return Math.hypot(ex, ey);
}

// Draw in the 512-unit space of icons/icon.svg, supersampled for edges.
function render(size, padRatio = 0) {
  const SS = 4;
  const pad = 512 * padRatio;
  const scale = (512 - 2 * pad) / 512;
  const map = (v) => pad + v * scale;
  const halfStroke = (44 * scale) / 2;
  const chevron = [
    [map(150), map(176)],
    [map(246), map(256)],
    [map(150), map(336)],
  ];
  const bar = [map(282), map(322), map(386), map(362)];
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let covered = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = ((x + (sx + 0.5) / SS) / size) * 512;
          const py = ((y + (sy + 0.5) / SS) / size) * 512;
          const inChevron =
            distToSegment(px, py, ...chevron[0], ...chevron[1]) <= halfStroke ||
            distToSegment(px, py, ...chevron[1], ...chevron[2]) <= halfStroke;
          const inBar = px >= bar[0] && px <= bar[2] && py >= bar[1] && py <= bar[3];
          if (inChevron || inBar) covered++;
        }
      }
      const a = covered / (SS * SS);
      const i = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(BG[c] + (FG[c] - BG[c]) * a);
      rgba[i + 3] = 255;
    }
  }
  return encodePng(size, rgba);
}

function ico(png, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(1, 4); // one image
  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(22, 12); // offset
  return Buffer.concat([header, entry, png]);
}

mkdirSync(join(root, 'icons'), { recursive: true });
const outputs = [
  ['icons/icon-192.png', render(192)],
  ['icons/icon-512.png', render(512)],
  ['icons/icon-maskable-512.png', render(512, 0.12)],
  ['icons/apple-touch-icon.png', render(180)],
  ['icons/favicon-32.png', render(32)],
];
for (const [path, data] of outputs) writeFileSync(join(root, path), data);
writeFileSync(join(root, 'favicon.ico'), ico(render(32), 32));
console.log('icons written:', [...outputs.map(([p]) => p), 'favicon.ico'].join(', '));
