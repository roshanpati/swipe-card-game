// End-to-end: two phones (one headless Chromium, two contexts) play a full match through the real UI,
// over the real public MQTT brokers. Run: python3 -m http.server 8765 (in the project folder), then
//   node test/e2e.mjs            full match + rematch + screenshots in test/shots/
//   TURNS=4 node test/e2e.mjs    quick smoke (stops after 4 turns)
import { chromium, webkit, devices } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:8765/index.html';
const MAX_TURNS = Number(process.env.TURNS || 999);
const SHOTS = new URL('./shots/', import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await (process.env.BROWSER === 'webkit' ? webkit : chromium).launch();
const mk = (vp, dev, name) => browser.newContext({ viewport: vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: process.env.REDUCED ? 'reduce' : 'no-preference', userAgent: devices[dev].userAgent })
  .then(async c => { await c.addInitScript(n => { localStorage.setItem('swipe:name', n); localStorage.setItem('swipe:tourDone', '1'); }, name); return c; });
const ctxA = await mk({ width: 390, height: 844 }, 'iPhone 13', 'Ana');
const ctxB = await mk({ width: 412, height: 915 }, 'Pixel 7', 'Ben');
const A = await ctxA.newPage(), B = await ctxB.newPage();
const errors = { A: [], B: [] };
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('console', m => { if (m.type() === 'error') errors[n].push(m.text()); });
  p.on('pageerror', e => errors[n].push('pageerror: ' + e.message));
  // record when each phone starts a reveal (same machine clock) to measure how close the two reveals are
  await p.addInitScript(() => {
    window.__reveals = [];
    addEventListener('DOMContentLoaded', () => {
      const app = document.getElementById('app');
      new MutationObserver(() => { if (app.dataset.busy) window.__reveals.push({ g: Number(app.dataset.g), t: Date.now() }); })
        .observe(app, { attributes: true, attributeFilter: ['data-busy'] });
    });
  });
}
const shot = (p, name) => p.screenshot({ path: SHOTS + name + '.png' });
const ds = (p, sel = '#app') => p.$eval(sel, el => ({ ...el.dataset }));
const handOf = p => p.$$eval('#hand .hand-card', els => els.map(e => e.dataset.card));
const scoresOf = p => p.evaluate(() => ({ my: Number(document.querySelector('[data-my-score]').textContent), their: Number(document.querySelector('[data-their-score]').textContent) }));
const visible = (p, sel) => p.$eval(sel, el => !el.hidden).catch(() => false);

async function tapCard(p, id) {
  const loc = p.locator(`#hand .hand-card[data-card="${id}"]`);
  const b = await loc.boundingBox();
  await p.touchscreen.tap(b.x + b.width / 2, b.y + Math.min(22, b.height / 3));
}
async function lockCard(p, id, { viaInspectTap = false } = {}) {
  await tapCard(p, id);
  await p.waitForSelector('#inspect:not([hidden])');
  if (viaInspectTap) await p.locator('#inspectCard').tap();
  else { await sleep(200); await p.locator('#lockBtn').tap(); }
  await p.waitForFunction(id => !document.querySelector(`#hand .hand-card[data-card="${id}"]`) || document.querySelector('#slotMe .card'), id, { timeout: 8000 });
}
const waitCanPick = (p, ms = 30000) => p.waitForFunction(() => document.getElementById('app').dataset.canPick === '1', null, { timeout: ms });

const KINDS = { take: /takes? [0-9]/, alarm: /the alarm/, standoff: /Standoff/, shield: /Shield blocks/, steal: /stole/, mirror: /played Mirror|You played Mirror/, double: /Double/, echo: /Echo/, dagger: /Dagger/, spy: /Spy/, boss: /Boss/, thief: /Thief/ };
const tally = {};
let seedN = Number(process.env.SEED || 7);
const rnd = () => (seedN = (seedN * 16807) % 2147483647) / 2147483647;
function choose(hand, pv) {
  const crew = hand.filter(c => /^\d+$/.test(c)).map(Number).sort((a, b) => a - b);
  const tricks = hand.filter(c => !/^\d+$/.test(c));
  if (tricks.length && (rnd() < 0.28 || !crew.length)) return tricks[Math.floor(rnd() * tricks.length)];
  if (!crew.length) return hand[0];
  if (pv < 0) return String(crew[0]);
  const frac = Math.min(1, pv / 9);
  return String(crew[Math.min(crew.length - 1, Math.floor(frac * crew.length * 0.8 + rnd() * 2))]);
}

const t0 = Date.now();
// 1. landing -> create -> invite
await A.goto(BASE);
await A.waitForSelector('#createBtn');
await sleep(1200);
await shot(A, '01-landing');
await A.setViewportSize({ width: 1440, height: 900 }); await sleep(300); await shot(A, '01b-landing-desktop'); await A.setViewportSize({ width: 390, height: 844 });
await A.fill('#nameInput', 'Ana');
await A.locator('#createBtn').tap();
await A.waitForFunction(() => document.getElementById('app').dataset.screen === 'invite' && document.getElementById('inviteLink').value.includes('s=2'));
await sleep(600);
await shot(A, '02-invite');
await A.setViewportSize({ width: 1440, height: 900 }); await sleep(300); await shot(A, '02b-invite-desktop'); await A.setViewportSize({ width: 390, height: 844 });
const link = await A.inputValue('#inviteLink');
check('invite link has seat 2', /#r=[A-Z0-9]+&s=2$/.test(link), link);

// 2. second phone opens the invite; both see the table
await B.goto(link);
await Promise.all([A, B].map(p => p.waitForFunction(() => document.getElementById('app').dataset.screen === 'table', null, { timeout: 30000 })));
check('table appears on both phones', true, `${((Date.now() - t0) / 1000).toFixed(1)}s after start`);
await Promise.all([waitCanPick(A), waitCanPick(B)]);
await Promise.all([A, B].map(p => p.waitForFunction(() => document.querySelector('#rival .name').textContent !== 'Rival', null, { timeout: 15000 }).catch(() => {})));
const names = await Promise.all([A, B].map(p => p.$eval('#rival .name', e => e.textContent)));
check('names cross over', names[0] === 'Ben' && names[1] === 'Ana', names.join(' / '));

// 3. play the match
let turns = 0, nightChecks = 0, nightMismatch = 0, scoreMismatch = 0, reloaded = false, wideShots = false;
const shotsTaken = new Set();
const once = async (p, name) => { if (shotsTaken.has(name)) return; shotsTaken.add(name); await shot(p, name); };
let matchEndSeen = false;

while (turns < MAX_TURNS) {
  // night sheets
  const [sa, sb] = await Promise.all([visible(A, '#nightSheet'), visible(B, '#nightSheet')]);
  if (sa || sb) {
    await Promise.all([A, B].map(p => p.waitForSelector('#nightSheet:not([hidden])', { timeout: 15000 })));
    const [na, nb] = await Promise.all([ds(A, '#nightSheet'), ds(B, '#nightSheet')]);
    const mirror = { me: 'them', them: 'me', none: 'none' };
    const ok = na.me === nb.them && na.them === nb.me && mirror[na.winner] === nb.winner && na.night === nb.night;
    nightChecks++; if (!ok) nightMismatch++;
    check(`night ${na.night} result same on both`, ok, `A ${na.me}-${na.them} (${na.winner}), B ${nb.me}-${nb.them} (${nb.winner})`);
    await sleep(500);
    await once(A, '07-night-result');
    await A.locator('#nextNight').tap();
    await B.locator('#nextNight').tap();
    await sleep(300);
    if (!shotsTaken.has('08-new-night-deal')) { await sleep(450); await once(A, '08-new-night-deal'); }
  }
  if ((await visible(A, '#matchEnd')) || (await visible(B, '#matchEnd'))) { matchEndSeen = true; break; }

  await Promise.all([waitCanPick(A), waitCanPick(B)]);
  const st = await ds(A);
  const g = Number(st.g), night = Number(st.night), turn = Number(st.turn);

  // tablet / desktop / landscape views of the same live table (night 2, turn 2)
  if (!wideShots && night >= 1 && turn >= 2) {
    wideShots = true;
    for (const [w, h, name] of [[820, 1180, '10-table-tablet'], [1440, 900, '11-table-desktop'], [844, 390, '12-table-landscape']]) {
      await A.setViewportSize({ width: w, height: h }); await sleep(500); await shot(A, name);
    }
    await A.setViewportSize({ width: 1440, height: 900 }); await sleep(300);
    await tapCard(A, (await handOf(A))[0]); await sleep(450); await shot(A, '13-desktop-selected');
    await A.touchscreen.tap(720, 300); await sleep(200);
    await A.setViewportSize({ width: 390, height: 844 }); await sleep(400);
  }
  // mid-match reload of phone B restores the game
  if (!reloaded && night >= 1 && turn >= 3) {
    reloaded = true;
    const before = { hand: await handOf(B), scores: await scoresOf(B), g: (await ds(B)).g };
    await B.reload();
    await B.waitForFunction(() => document.getElementById('app').dataset.screen === 'table', null, { timeout: 20000 });
    await waitCanPick(B);
    await sleep(800);
    const after = { hand: await handOf(B), scores: await scoresOf(B), g: (await ds(B)).g };
    check('reload restores hand, scores and turn', JSON.stringify(before) === JSON.stringify(after), `before ${JSON.stringify(before)} after ${JSON.stringify(after)}`);
  }

  const pv = Number((await A.$eval('#pot', e => e.dataset.value)) || 0);
  if (pv < 0) await once(A, '06-alarm-pot');
  const [ha, hb] = await Promise.all([handOf(A), handOf(B)]);
  let ca = choose(ha, pv), cb = choose(hb, pv);
  if (g === 1 && ha.includes('5') && hb.includes('5')) { ca = '5'; cb = '5'; }      // force a standoff early
  if (g === 0) {
    // first turn: select a trick so it enlarges (readable text), screenshot, then switch to a crew card and lock
    const trick = ha.find(c => !/^\d+$/.test(c));
    await tapCard(A, trick); await sleep(420);
    await once(A, '03-first-turn-trick-selected');
    ca = '2';
  }
  const aFirst = g % 2 === 0;
  const [p1, c1, p2, c2] = aFirst ? [A, ca, B, cb] : [B, cb, A, ca];
  await lockCard(p1, c1, { viaInspectTap: g === 3 });
  // the other phone sees a face-down card arrive
  await p2.waitForSelector('#slotThem .card', { timeout: 15000 });
  if (!aFirst) { await sleep(350); await once(A, '04-opponent-locked'); }
  if (aFirst && g === 2) { await sleep(300); await once(A, '05-waiting-locked'); }
  await lockCard(p2, c2);
  const tLock = Date.now();
  if (g === 1 || g === 2 || g === 4) {
    await A.waitForFunction(() => document.getElementById('app').dataset.busy === '1', null, { timeout: 15000 }).catch(() => {});
    await sleep(g === 1 ? 900 : 650);
    await once(A, g === 1 ? '05b-standoff' : g === 2 ? '05c-reveal-mid' : '05d-reveal-payout');
  }
  await Promise.all([A, B].map(p => p.waitForFunction(g => { const a = document.getElementById('app'); return !a.dataset.busy && (Number(a.dataset.g) > g || a.dataset.phase === 'matchOver'); }, g, { timeout: 30000 })));
  turns++;
  { const t = await A.$eval('#live', e => e.textContent); for (const [k, re] of Object.entries(KINDS)) if (re.test(t)) tally[k] = (tally[k] || 0) + 1; }
  // scores agree (allow the count-up to finish)
  let agree = false;
  for (let i = 0; i < 12 && !agree; i++) {
    const [x, y] = await Promise.all([scoresOf(A), scoresOf(B)]);
    agree = x.my === y.their && x.their === y.my;
    if (!agree) await sleep(150);
  }
  if (!agree) scoreMismatch++;
  if (turns % 5 === 0) console.log(`  turn ${turns} (g=${g}) ${((Date.now() - tLock) / 1000).toFixed(1)}s from second lock to settled`);
}

if (MAX_TURNS < 999) {
  for (const [n, p] of [['A', A], ['B', B]]) console.log(n, await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('swipe:') && k.split(':').length >= 3).map(k => k + ' ' + JSON.stringify(JSON.parse(localStorage.getItem(k)).picks)).join(' | ')));
  console.log('smoke run done; errors', JSON.stringify(errors));
  await browser.close(); process.exit(errors.A.length + errors.B.length ? 1 : 0);
}

// 4. match end on both, same winner
await Promise.all([A, B].map(p => p.waitForSelector('#matchEnd:not([hidden])', { timeout: 20000 })));
await sleep(1800);
await shot(A, '14-match-end-A');
await shot(B, '15-match-end-B');
const [ea, eb] = await Promise.all([ds(A, '#matchEnd'), ds(B, '#matchEnd')]);
check('match end shown on both with mirrored winner', matchEndSeen && ((ea.winner === 'me' && eb.winner === 'them') || (ea.winner === 'them' && eb.winner === 'me')), `A ${ea.winner}, B ${eb.winner}`);
// A 2-0 match shows only one night sheet: the deciding night goes straight to the match-end screen (checked above).
check('night results identical on both phones', nightChecks >= 1 && nightMismatch === 0, `${nightChecks} night sheets compared, ${nightMismatch} mismatches`);
check('panel scores agree after every turn', scoreMismatch === 0, `${turns} turns, ${scoreMismatch} mismatches`);

// 5. rematch: A asks, B accepts, both get a fresh table
await A.locator('#rematchBtn').tap();
await A.waitForFunction(() => document.getElementById('matchEnd').dataset.rematch === 'waiting', null, { timeout: 10000 });
await B.waitForFunction(() => document.getElementById('matchEnd').dataset.rematch === 'asked', null, { timeout: 15000 });
await shot(B, '16-rematch-asked');
await B.locator('#rematchBtn').tap();
await Promise.all([A, B].map(p => p.waitForFunction(() => { const a = document.getElementById('app'); return document.getElementById('matchEnd').hidden && a.dataset.phase === 'pick' && a.dataset.g === '0'; }, null, { timeout: 20000 })));
const [hA, hB] = await Promise.all([handOf(A), handOf(B)]);
check('rematch starts a fresh match on both', hA.length === 12 && hB.length === 12, `hands ${hA.length} / ${hB.length}`);
await sleep(1500);
await shot(A, '17-rematch-table');

// reveal timing between the two phones
const [ra, rb] = await Promise.all([A.evaluate(() => window.__reveals), B.evaluate(() => window.__reveals)]);
const byG = new Map(rb.map(r => [r.g, r.t]));
const gaps = ra.filter(r => byG.has(r.g)).map(r => Math.abs(r.t - byG.get(r.g))).sort((x, y) => x - y);
if (gaps.length) console.log(`reveal start gap between phones: n=${gaps.length}, median ${gaps[Math.floor(gaps.length / 2)]} ms, p90 ${gaps[Math.floor(gaps.length * 0.9)]} ms, max ${gaps[gaps.length - 1]} ms`);
check('no console errors', !errors.A.length && !errors.B.length, JSON.stringify(errors).slice(0, 400));
console.log('outcomes and trick plays seen (turns):', JSON.stringify(tally));
console.log(`turns=${turns}, total ${((Date.now() - t0) / 1000).toFixed(0)}s`);
await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(failed ? `${failed} CHECK(S) FAILED` : 'ALL E2E CHECKS PASSED');
process.exit(failed ? 1 : 0);
