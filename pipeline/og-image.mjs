// Draws the link preview images (Open Graph, 1200 × 630) in English and German.
// Run by hand after changing the design: node pipeline/og-image.mjs
// Needs Playwright with Chromium and the Inter font on the machine. The PNGs are committed in public/,
// so the GitHub Actions build needs no browser.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const icon = fs.readFileSync(path.resolve('public/icons/icon.svg'), 'utf8');

const text = {
  en: {
    title: 'The fairest place<br>to meet in Munich',
    sub: 'Add where everyone starts. Treffly finds the station where nobody travels much longer than the others.',
    chips: ['Public transport', 'Free', 'No sign-up'],
    min: 'min',
    meet: 'Meet here',
  },
  de: {
    title: 'Der fairste Treffpunkt<br>in München',
    sub: 'Gib ein, wo alle starten. Treffly findet die Station, zu der niemand viel länger fährt als die anderen.',
    chips: ['Mit Öffis', 'Kostenlos', 'Ohne Anmeldung'],
    min: 'Min.',
    meet: 'Hier treffen',
  },
};

// Three people (icon colours) travel along stylised lines to one white meeting point.
const people = [
  { x: 150, y: 120, c: '#ff6b5b', mins: 19, path: 'M150 120 C 210 150, 250 230, 300 300' },
  { x: 460, y: 150, c: '#3b82f6', mins: 21, path: 'M460 150 C 420 210, 360 250, 300 300' },
  { x: 250, y: 500, c: '#f5b83d', mins: 18, path: 'M250 500 C 280 430, 280 360, 300 300' },
];

function page(L) {
  const T = text[L];
  const art = `
  <svg width="560" height="630" viewBox="0 0 560 630" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="fade" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.45" stop-color="#fff"/></linearGradient>
      <mask id="m"><rect width="560" height="630" fill="url(#fade)"/></mask>
    </defs>
    <g stroke="#ffffff" stroke-opacity="0.08" stroke-width="2" fill="none" mask="url(#m)">
      ${Array.from({ length: 7 }, (_, i) => `<line x1="${i * 90 + 10}" y1="0" x2="${i * 90 - 120}" y2="630"/>`).join('')}
      ${Array.from({ length: 6 }, (_, i) => `<line x1="0" y1="${i * 110 + 40}" x2="560" y2="${i * 110 + 90}"/>`).join('')}
    </g>
    ${people.map((p) => `<path d="${p.path}" stroke="${p.c}" stroke-width="10" stroke-linecap="round" fill="none" opacity="0.9"/>`).join('')}
    ${people.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="26" fill="${p.c}" stroke="#1f2a44" stroke-width="6"/>`).join('')}
    <circle cx="300" cy="300" r="46" fill="#ffffff"/>
    <circle cx="300" cy="300" r="19" fill="#1f2a44"/>
  </svg>`;
  const chip = (p, dx, dy) => `<div class="mins" style="left:${p.x + dx}px;top:${p.y + dy}px"><i style="background:${p.c}"></i>${p.mins} ${T.min}</div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 1200px; height: 630px; background: #1f2a44; font-family: 'Inter', sans-serif; color: #fff; overflow: hidden; position: relative; -webkit-font-smoothing: antialiased; }
    .left { position: absolute; left: 80px; top: 0; bottom: 0; width: 600px; display: flex; flex-direction: column; justify-content: center; }
    .brand { display: flex; align-items: center; gap: 18px; }
    .brand svg { width: 68px; height: 68px; border-radius: 18px; box-shadow: 0 0 0 2px rgba(255,255,255,.12); }
    .brand b { font-size: 40px; font-weight: 800; letter-spacing: -0.02em; }
    h1 { margin-top: 44px; font-size: 60px; line-height: 1.08; font-weight: 800; letter-spacing: -0.03em; }
    p { margin-top: 22px; font-size: 24px; line-height: 1.45; color: #c9cfdd; max-width: 560px; }
    .chips { margin-top: 34px; display: flex; gap: 12px; }
    .chips span { font-size: 21px; font-weight: 600; padding: 10px 18px; border-radius: 999px; background: rgba(255,255,255,.09); color: #e6e9f1; }
    .art { position: absolute; right: 0; top: 0; width: 560px; height: 630px; }
    .mins { position: absolute; display: flex; align-items: center; gap: 9px; background: #fff; color: #1f2a44; font-size: 21px; font-weight: 700; padding: 8px 15px 8px 12px; border-radius: 12px; box-shadow: 0 6px 18px rgba(0,0,0,.25); white-space: nowrap; }
    .mins i { width: 13px; height: 13px; border-radius: 50%; }
  </style></head><body>
    <div class="left">
      <div class="brand">${icon.replace('<svg ', '<svg ')}<b>Treffly</b></div>
      <h1>${T.title}</h1>
      <p>${T.sub}</p>
      <div class="chips">${T.chips.map((c) => `<span>${c}</span>`).join('')}</div>
    </div>
    <div class="art">${art}
      ${chip(people[0], -60, -82)}${chip(people[1], -40, -82)}${chip(people[2], 40, -20)}
      <div class="mins" style="left:360px;top:282px">${T.meet}</div>
    </div>
  </body></html>`;
}

// createRequire also finds a globally installed Playwright
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const pg = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
for (const L of ['en', 'de']) {
  await pg.setContent(page(L));
  await pg.evaluate(() => document.fonts.ready);
  const out = path.resolve(`public/og-${L}.png`);
  await pg.screenshot({ path: out });
  console.log('wrote', out);
}
await browser.close();
