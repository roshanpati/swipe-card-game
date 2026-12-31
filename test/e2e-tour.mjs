// Guided practice round through the real screen (headless phones). Server must be running.
// node test/e2e-tour.mjs   (screenshots: test/shots/tour-*.png)
import { chromium, webkit, devices } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:8765/index.html';
const SHOTS = new URL('./shots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };

const browser = await (process.env.BROWSER === 'webkit' ? webkit : chromium).launch();
const errors = {};
async function phone(label, dev, vp, name, extra = {}) {
  const c = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices[dev].userAgent,
    reducedMotion: process.env.REDUCED ? 'reduce' : 'no-preference', ...extra });
  await c.addInitScript(n => localStorage.setItem('swipe:name', n), name);
  const p = await c.newPage();
  errors[label] = [];
  p.on('console', m => m.type() === 'error' && errors[label].push(m.text()));
  p.on('pageerror', e => errors[label].push(e.message));
  return p;
}
const tourState = p => p.evaluate(() => {
  const t = document.getElementById('tour');
  return { on: !t.hidden, step: t.dataset.step, mode: t.dataset.mode, outcome: t.dataset.outcome || '', text: document.querySelector('.tour-text').textContent,
    capHidden: document.querySelector('.tour-cap').hidden, end: !document.getElementById('tourEnd').hidden, canPick: document.getElementById('app').dataset.canPick,
    busy: !!document.getElementById('app').dataset.busy, screen: document.getElementById('app').dataset.screen };
});
async function tapCard(p, id) {
  const b = await p.locator(`#hand .hand-card[data-card="${id}"]`).boundingBox();
  const x = b.x + b.width / 2, y = b.y + Math.min(22, b.height / 3);
  await p.touchscreen.tap(x, y);
  try { await p.waitForSelector('#inspect:not([hidden])', { timeout: 5000 }); }
  catch (e) {
    await p.screenshot({ path: SHOTS + 'tour-fail.png' });
    console.log('tap failed on', id, await p.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return { at: el && (el.id || el.className), canPick: document.getElementById('app').dataset.canPick, mode: document.getElementById('tour').dataset.mode }; }, [x, y]));
    throw e;
  }
  await sleep(200);
  await p.locator('#lockBtn').tap();
}
const handOf = p => p.$$eval('#hand .hand-card', els => els.map(e => e.dataset.card));

// ---------- 1. full tour from the landing page, every step by real taps ----------
const A = await phone('A', 'iPhone 13', { width: 390, height: 844 }, 'Ana');
await A.goto(BASE);
await A.locator('#howBtn').tap();
await A.waitForFunction(() => !document.getElementById('tour').hidden && document.getElementById('tour').dataset.step === '1', null, { timeout: 10000 });
const PREF = [['5'], ['6'], ['3'], ['8'], ['4'], ['dagger']];      // turn 2 plays low, so the player takes the alarm
const outcomes = [], seen = new Set();
let shot = 0, turn = 0, potCards = 0, setScore = null, wideShots = 0;
const t0 = Date.now();
for (let guard = 0; guard < 600; guard++) {
  const s = await tourState(A);
  if (s.end) break;
  if (s.outcome && outcomes[outcomes.length - 1] !== s.outcome) outcomes.push(s.outcome);
  const key = s.step + '|' + s.text + '|' + s.mode;
  if (s.busy || s.capHidden || seen.has(key) || (s.mode === 'act' && s.canPick !== '1')) { await sleep(120); continue; }
  seen.add(key);
  await sleep(450);                                                   // let the caption settle before the shot
  const name = `tour-${String(++shot).padStart(2, '0')}`;
  await A.screenshot({ path: SHOTS + name + '.png' });
  console.log(`  ${name}: step ${s.step} [${s.mode}] "${s.text}"`);
  if (!process.env.NOWIDE && /what they have left|Read the card/.test(s.text)) {
    await A.setViewportSize({ width: 1440, height: 900 }); await sleep(500);
    await A.screenshot({ path: SHOTS + `tour-wide-${++wideShots}.png` });
    await A.setViewportSize({ width: 390, height: 844 }); await sleep(400);
  }
  if (/bigger pot/.test(s.text)) potCards = await A.$$eval('#pot .loot', els => els.length);
  if (/3 of a colour/.test(s.text)) { await sleep(700); setScore = { score: await A.$eval('#you .score', e => e.textContent), sets: await A.$eval('#you .sets', e => e.textContent) }; }
  if (s.mode === 'tap') await A.locator('.tour-cap').tap();
  else if (s.mode === 'act') {
    const hand = await handOf(A);
    const id = PREF[turn].find(c => hand.includes(c)) || hand[0];
    await tapCard(A, id); turn++;
  }
}
const fin = await tourState(A);
await sleep(900);
await A.screenshot({ path: SHOTS + `tour-${String(++shot).padStart(2, '0')}-end.png` });
const endText = await A.$eval('#tourScore', e => e.textContent);
const secs = ((Date.now() - t0) / 1000).toFixed(0);
check('tour runs every step to the end by taps', fin.end && shot >= 15, `${shot} screens, 6 turns played, ${secs}s with the test's pauses`);
check('lesson 2: higher card wins', outcomes.includes('win'));
check('lesson 3: loss when their card is higher', outcomes.includes('loss'));
check('lesson 4: low card takes the alarm', outcomes.includes('alarm-me'), outcomes.join(' > '));
check('lesson 5: standoff, then the pot grows', outcomes.includes('standoff') && potCards === 2, `pot cards at next turn: ${potCards}`);
check('lesson 6: set of 3 adds +5', !!setScore && setScore.score === '11', `score ${setScore && setScore.score} (2+3+4+5 bonus, -3 alarm)`);
check('lesson 7: Dagger beats their 8 and up', outcomes.includes('trick') && /Practice score 17/.test(endText), endText);
await A.locator('#tourDone').tap();
await A.waitForFunction(() => document.getElementById('app').dataset.screen === 'invite', null, { timeout: 10000 });
check('end button from landing starts a game', true, await A.evaluate(() => location.hash));

// ---------- 2. seat-2 first visit: offer, tour, seat 1 sees it, skip mid-tour, real match ----------
const link = await A.$eval('#inviteLink', e => e.value);
const B = await phone('B', 'Pixel 7', { width: 412, height: 915 }, 'Ben');
await B.goto(link);
await B.waitForFunction(() => document.getElementById('app').dataset.screen === 'offer', null, { timeout: 10000 });
await B.screenshot({ path: SHOTS + 'tour-offer.png' });
check('seat-2 first visit shows the offer', true);
await B.locator('#offerTour').tap();
await B.waitForFunction(() => document.getElementById('tour').dataset.step === '1', null, { timeout: 10000 });
let ropes = '';
try { await A.waitForFunction(() => document.querySelector('#rival .state').textContent === 'Learning the ropes', null, { timeout: 15000 }); ropes = 'Learning the ropes'; } catch { ropes = await A.$eval('#rival .state', e => e.textContent); }
await A.screenshot({ path: SHOTS + 'tour-seat1-learning.png' });
check('seat 1 sees "Learning the ropes"', ropes === 'Learning the ropes', ropes);
// seat 1 locks a real card while seat 2 is in the tour
await A.waitForFunction(() => document.getElementById('app').dataset.canPick === '1', null, { timeout: 15000 });
const aHand0 = await handOf(A);
await tapCard(A, aHand0[0]);
await B.locator('.tour-cap').tap();                                 // one tour step, then skip mid-tour
await sleep(400);
await B.locator('#tourSkip').tap();
await B.waitForFunction(() => document.getElementById('app').dataset.screen === 'table' && document.getElementById('tour').hidden, null, { timeout: 15000 });
const bLockedIn = await B.$eval('#slotThem', e => !e.classList.contains('empty'));
check('skip mid-tour returns to the real table; their locked card waits', bLockedIn);
await A.waitForFunction(() => document.querySelector('#rival .state').textContent !== 'Learning the ropes', null, { timeout: 15000 });
// play 2 real turns
for (let k = 0; k < 2; k++) {
  if (k > 0) { await A.waitForFunction(() => document.getElementById('app').dataset.canPick === '1', null, { timeout: 20000 }); await tapCard(A, (await handOf(A))[0]); }
  await B.waitForFunction(() => document.getElementById('app').dataset.canPick === '1', null, { timeout: 20000 });
  await tapCard(B, (await handOf(B)).slice(-1)[0]);
  await Promise.all([A, B].map(p => p.waitForFunction(g => { const a = document.getElementById('app'); return !a.dataset.busy && Number(a.dataset.g) >= g; }, k + 1, { timeout: 20000 })));
}
const sc = await Promise.all([A, B].map(p => p.evaluate(() => [document.querySelector('[data-my-score]').textContent, document.querySelector('[data-their-score]').textContent, document.getElementById('app').dataset.g])));
check('real match plays normally after the tour', sc[0][0] === sc[1][1] && sc[0][1] === sc[1][0] && sc[0][2] === '2' && sc[1][2] === '2', JSON.stringify(sc));
// reload: no offer again
await B.reload();
await B.waitForFunction(() => ['table', 'invite'].includes(document.getElementById('app').dataset.screen), null, { timeout: 15000 });
await sleep(800);
check('offer does not come back after reload', await B.evaluate(() => document.getElementById('app').dataset.screen !== 'offer'));

// ---------- 3. replay from "?" mid-match, skip, same hand ----------
await B.waitForFunction(() => document.getElementById('app').dataset.screen === 'table' && !document.getElementById('app').dataset.busy, null, { timeout: 15000 });
await sleep(1500);
const before = await handOf(B);
await B.locator('#helpBtn').tap();
await B.waitForSelector('#helpTour', { state: 'visible' });
await B.screenshot({ path: SHOTS + 'tour-help-entry.png' });
await B.locator('#helpTour').tap();
await B.waitForFunction(() => document.getElementById('tour').dataset.step === '1' && !document.getElementById('tour').hidden, null, { timeout: 10000 });
const replayHand = await handOf(B);
check('replay from "?" starts the tour', replayHand.length === 8 && replayHand[0] === '3', `practice hand ${replayHand.join(',')}`);
await B.locator('#tourSkip').tap();
await B.waitForFunction(() => document.getElementById('tour').hidden && document.getElementById('app').dataset.screen === 'table', null, { timeout: 10000 });
await sleep(1500);
const after = await handOf(B);
check('back to the same real hand after replay', before.join() === after.join(), `${before.join(',')} / ${after.join(',')}`);

// ---------- 4. "Skip to the table" on the offer: never offered again ----------
const C = await phone('C', 'iPhone 13', { width: 390, height: 844 }, 'Cy');
await C.goto(`${BASE}#r=TOURSKIP${Date.now() % 100000}&s=2`);
await C.waitForFunction(() => document.getElementById('app').dataset.screen === 'offer', null, { timeout: 10000 });
await C.locator('#offerSkip').tap();
await C.waitForFunction(() => document.getElementById('app').dataset.screen === 'invite', null, { timeout: 10000 });
const C2 = await C.context().newPage();
C2.on('pageerror', e => errors.C.push(e.message)); C2.on('console', m => m.type() === 'error' && errors.C.push(m.text()));
await C2.goto(`${BASE}#r=TOURSKIP2${Date.now() % 100000}&s=2`);
await sleep(1500);
check('offer appears once and not after skip', await C2.evaluate(() => document.getElementById('app').dataset.screen !== 'offer'), await C2.evaluate(() => document.getElementById('app').dataset.screen));
await C.close();
// skip from mid-tour on the landing page
const C3 = await C2.context().newPage();
C3.on('pageerror', e => errors.C.push(e.message)); C3.on('console', m => m.type() === 'error' && errors.C.push(m.text()));
await C3.goto(BASE);
await C3.locator('#howBtn').tap();
await C3.waitForFunction(() => document.getElementById('tour').dataset.step === '1', null, { timeout: 10000 });
await sleep(1600);
await C3.locator('.tour-cap').tap();
await sleep(300);
await C3.locator('#tourSkip').tap();
await C3.waitForFunction(() => document.getElementById('app').dataset.screen === 'landing' && document.getElementById('tour').hidden, null, { timeout: 10000 });
check('skip mid-tour from landing goes back to landing', true);

const all = Object.values(errors).flat();
check('no console errors', all.length === 0, JSON.stringify(errors).slice(0, 400));
await browser.close();
console.log(results.every(Boolean) ? 'ALL TOUR CHECKS PASSED' : 'SOME TOUR CHECKS FAILED');
process.exit(results.every(Boolean) ? 0 : 1);
