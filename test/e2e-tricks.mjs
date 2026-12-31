// Scripted trick scenario through the real UI (two headless phones, real brokers):
// Echo returns to the hand, Shield blocks an alarm, Thief steals across the table.
// Run with the local server up: node test/e2e-tricks.mjs   (screenshots: test/shots/2x-*.png)
import { chromium, devices } from 'playwright';
import { trickPlan, nightLoot } from '../engine.js';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:8765/index.html';
const SHOTS = new URL('./shots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };

// a room whose night 1 deals Shield + Echo with an alarm at turn 2..6, and whose night 2 deals Thief after two positive loot cards
let code = null, ai = -1;
const start = Math.floor(Math.random() * 1e7);         // fresh room each run: one broker keeps old seat docs
for (let i = start; i < start + 200000 && !code; i++) {
  const c = 'TRK' + i.toString(36).toUpperCase();
  const seed = c + ':0';
  const plan = trickPlan(seed);
  if (!(plan[0].includes('shield') && plan[0].includes('echo') && plan[1].includes('thief'))) continue;
  const l0 = nightLoot(seed, 0), l1 = nightLoot(seed, 1);
  const a = l0.findIndex(x => x.value < 0);
  if (a < 2 || a > 6 || l0[0].value < 0 || l1[0].value < 0 || l1[1].value < 0) continue;
  code = c; ai = a;
}
console.log(`room ${code}, first alarm at night 1 turn ${ai}`);

const browser = await chromium.launch();
const mk = async (vp, dev, name) => {
  const c = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices[dev].userAgent });
  await c.addInitScript(n => { localStorage.setItem('swipe:name', n); localStorage.setItem('swipe:tourDone', '1'); }, name);
  return c;
};
const A = await (await mk({ width: 390, height: 844 }, 'iPhone 13', 'Ana')).newPage();
const B = await (await mk({ width: 412, height: 915 }, 'Pixel 7', 'Ben')).newPage();
const errors = [];
for (const p of [A, B]) { p.on('console', m => m.type() === 'error' && errors.push(m.text())); p.on('pageerror', e => errors.push(e.message)); }

const handOf = p => p.$$eval('#hand .hand-card', els => els.map(e => e.dataset.card));
const waitCanPick = p => p.waitForFunction(() => document.getElementById('app').dataset.canPick === '1', null, { timeout: 30000 });
async function lockCard(p, id) {
  const b = await p.locator(`#hand .hand-card[data-card="${id}"]`).boundingBox();
  await p.touchscreen.tap(b.x + b.width / 2, b.y + Math.min(22, b.height / 3));
  await p.waitForSelector('#inspect:not([hidden])');
  await sleep(200); await p.locator('#lockBtn').tap();
  await p.waitForSelector('#slotMe .card', { timeout: 8000 });
}
async function turn(ca, cb, shotsAt = []) {
  await Promise.all([waitCanPick(A), waitCanPick(B)]);
  const g = Number(await A.$eval('#app', e => e.dataset.g));
  await lockCard(B, cb);
  await A.waitForSelector('#slotThem .card');
  await lockCard(A, ca);
  if (shotsAt.length) {
    await A.waitForFunction(() => document.getElementById('app').dataset.busy === '1', null, { timeout: 15000 });
    const t0 = Date.now();
    for (const [ms, name] of shotsAt) { await sleep(Math.max(0, ms - (Date.now() - t0))); await A.screenshot({ path: SHOTS + name + '.png' }); }
  }
  await Promise.all([A, B].map(p => p.waitForFunction(g => { const a = document.getElementById('app'); return !a.dataset.busy && Number(a.dataset.g) > g; }, g, { timeout: 30000 })));
  return A.$eval('#live', e => e.textContent);
}
const lowCrew = h => h.filter(c => /^\d+$/.test(c)).map(Number).sort((a, b) => a - b).map(String);

await A.goto(`${BASE}#r=${code}&s=1`);
await B.goto(`${BASE}#r=${code}&s=2`);
await Promise.all([A, B].map(p => p.waitForFunction(() => document.getElementById('app').dataset.screen === 'table', null, { timeout: 30000 })));

// night 1, turn 0: Echo loses to 9 and comes back
let live = await turn('echo', '9', [[1250, '20-echo-returns'], [1500, '20b-echo-returns']]);
check('Echo comes back to the hand after losing', (await handOf(A)).includes('echo'), live);
// turns up to the alarm: A low, B high (but keep B's 10 for the alarm)
for (let t = 1; t < ai; t++) {
  const ha = lowCrew(await handOf(A)), hb = lowCrew(await handOf(B)).filter(c => c !== '10');
  await turn(ha[0], hb[hb.length - 1]);
}
const pv = Number(await A.$eval('#pot', e => e.dataset.value));
await A.screenshot({ path: SHOTS + '21-alarm-before-shield.png' });
live = await turn('shield', '10', [[950, '22-shield-blocks'], [1150, '22b-shield-blocks']]);
check('Shield blocks the alarm', pv < 0 && /Shield blocks/.test(live), `pot ${pv}; ${live}`);
// finish night 1 with plain cards
for (let t = ai + 1; t < 11; t++) {
  const ha = lowCrew(await handOf(A)), hb = lowCrew(await handOf(B));
  await turn(ha[0] || (await handOf(A))[0], hb[hb.length - 1] || (await handOf(B))[0]);
}
for (const p of [A, B]) { await p.waitForSelector('#nightSheet:not([hidden])', { timeout: 15000 }); await p.locator('#nextNight').tap(); }
// night 2: Ben takes two positive pots, then Ana's Thief loses and steals Ben's best loot
await turn('1', '10');
const before = await B.$eval('#you .stash', e => e.querySelectorAll('.tok').length);
live = await turn('thief', '9', [[1350, '23-thief-steals'], [1550, '23b-thief-steals']]);
const after = await B.$eval('#you .stash', e => e.querySelectorAll('.tok').length);
check('Thief steals the best loot across the table', /stole/.test(live) && after === before, `${live} (Ben's tokens ${before} -> ${after})`);
check('no console errors', errors.length === 0, errors.join(' | ').slice(0, 300));
await browser.close();
process.exit(results.every(Boolean) ? 0 : 1);
