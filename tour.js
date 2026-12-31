// SWIPE — guided practice round (founder request 2026-12-31). Runs on the real table with a scripted bot.
// State comes from tourCompute(), which uses the engine's own contest/effectiveValue/scoreStash, so every
// lesson follows the real rules. Nothing here touches the network.
import { contest, effectiveValue, potValue, scoreStash, cardBase } from './engine.js';

const L = (id, kind, color, value) => ({ id, kind, color, value });
// one loot card per lesson turn: win, loss, alarm, standoff, bigger pot (+ set), trick
export const TOUR_LOOT = [L('e2', 'gem', 'emerald', 2), L('r4', 'gem', 'ruby', 4), L('a3', 'alarm', null, -3),
  L('e3', 'gem', 'emerald', 3), L('e4', 'gem', 'emerald', 4), L('crown', 'crown', null, 6)];
export const TRICK_TURN = 5;
export const TOUR_STEPS = 8;
const HAND0 = ['3', '4', '5', '6', '7', '8', '9', '10'];               // no 1 or 2: the bot can always go lower
const BOT0 = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'boss'];

/** Same shape as engine computeState(), for a scripted 6-turn practice night. Seat 0 = player, 1 = bot. */
export function tourCompute(pA = [], pB = []) {
  const hands = [HAND0.slice(), BOT0.slice()];
  const stash = [[], []], history = [];
  let pot = [], t = 0, dealt = false;
  const deal = () => { if (t >= TRICK_TURN && !dealt) { hands[0].push('dagger'); dealt = true; } };
  const n = Math.min(pA.length, pB.length, TOUR_LOOT.length);
  for (; t < n; t++) {
    deal();
    pot.push(TOUR_LOOT[t]);
    const card = [String(pA[t]), String(pB[t])];
    for (const p of [0, 1]) if (!hands[p].includes(card[p])) card[p] = hands[p][0];
    const pv = potValue(pot), negative = pv < 0, w = contest(card[0], card[1]);
    const ev = { night: 0, turn: t, g: t, cards: card.slice(), values: [effectiveValue(card[0], card[1]), effectiveValue(card[1], card[0])],
      pot: pot.slice(), potValue: pv, negative, mult: 1, winner: w, taker: -1, outcome: '', stolen: null, spyNext: -1 };
    if (w === -1) ev.outcome = 'standoff';
    else {
      const taker = negative ? 1 - w : w;
      ev.outcome = negative ? 'alarm' : 'take';
      ev.taker = taker;
      for (const c of pot) stash[taker].push({ card: c, mult: 1, night: 0, turn: t });
      pot = [];
    }
    for (const p of [0, 1]) hands[p] = hands[p].filter(c => c !== card[p]);
    history.push(ev);
  }
  const done = t >= TOUR_LOOT.length;
  if (!done) deal();
  return {
    seed: 'tour', phase: done ? 'tourEnd' : 'pick', g: t, night: 0, turn: t,
    tricks: ['boss'], plan: [],                                         // the rival's trick; the Dagger is the player's alone
    lootNow: done ? null : TOUR_LOOT[t], pot: done ? [] : [...pot, TOUR_LOOT[t]], lootLeft: done ? 0 : TOUR_LOOT.length - t - 1,
    hands, stash, scores: [scoreStash(stash[0]), scoreStash(stash[1])], nightWins: [0, 0], nights: [], history,
    last: history[history.length - 1] || null, spyFor: -1, matchWinner: -1,
    locked: [pA.length > t, pB.length > t],
  };
}

/** The bot answers the player's locked card so each lesson happens whatever they chose. */
export function tourBotCard(st, picksMe) {
  const t = st.g, h = st.hands[1], has = c => h.includes(c), p = picksMe.map(String), v = cardBase(p[t]);
  const first = (...cs) => cs.find(has) || h[0];
  if (t === 0) return first('2', '1');                                   // lower: player wins
  if (t === 1) return cardBase(p[0]) > v && has(p[0]) ? p[0] : first('boss', '10', '9');   // higher: player loses
  if (t === 2) {                                                          // alarm: make "lower takes it" plain
    const cs = [p[0], p[1], 'boss'].filter(has);
    const up = cs.find(c => cardBase(c) > v), down = cs.find(c => cardBase(c) < v);
    return (v <= 6 ? up || down : down || up) || h[0];
  }
  if (t === 3) return first(p[3]);                                        // same number: standoff
  if (t === 4) return first('1', '2');                                    // lower: player wins the bigger pot
  return first('10', '9', '8', 'boss');                                   // Dagger beats 8 and up
}

/** Spotlight (dim with holes) + caption bubble + step dots. */
export function createOverlay(root, { reduced, onTap }) {
  const svg = root.querySelector('.tour-dim'), path = svg.querySelector('path');
  const cap = root.querySelector('.tour-cap'), text = root.querySelector('.tour-text'), dots = root.querySelector('.tour-dots');
  let cur = [], targets = [], raf = 0, mode = 'none';
  const PAD = 8;
  const box = el => { const r = el.getBoundingClientRect(); return { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 }; };
  const rr = ({ x, y, w, h }) => {
    const k = Math.max(0, Math.min(16, w / 2, h / 2));
    return `M${x + k} ${y}h${w - 2 * k}a${k} ${k} 0 0 1 ${k} ${k}v${h - 2 * k}a${k} ${k} 0 0 1 ${-k} ${k}h${-(w - 2 * k)}a${k} ${k} 0 0 1 ${-k} ${-k}v${-(h - 2 * k)}a${k} ${k} 0 0 1 ${k} ${-k}z`;
  };
  const draw = rs => {
    const W = innerWidth, H = innerHeight;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    path.setAttribute('d', `M0 0H${W}V${H}H0Z` + rs.map(rr).join(''));
    cur = rs;
  };
  const tween = (to, dur = 320) => {
    cancelAnimationFrame(raf);
    if (reduced() || !cur.length || !to.length || svg.style.opacity === '0') {
      svg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
      svg.style.opacity = '1';
      return draw(to);
    }
    const from = cur.slice(), n = Math.max(from.length, to.length);
    const at = (a, i) => a[Math.min(i, a.length - 1)];
    const t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      draw(Array.from({ length: n }, (_, i) => { const a = at(from, i), b = at(to, i); return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, w: a.w + (b.w - a.w) * e, h: a.h + (b.h - a.h) * e }; }));
      if (k < 1) raf = requestAnimationFrame(step); else draw(to);
    };
    raf = requestAnimationFrame(step);
  };
  const place = () => {
    if (cap.hidden) return;
    const holes = targets.map(box);
    const W = innerWidth, H = innerHeight, cw = cap.offsetWidth, ch = cap.offsetHeight, m = 12;
    const a = holes[0] || { x: W / 2, y: H / 2, w: 0, h: 0 };
    const hit = y => holes.slice(1).some(b => y < b.y + b.h && y + ch > b.y);
    const below = a.y + a.h + 10, above = a.y - 10 - ch;
    let y = below + ch <= H - m && !hit(below) ? below : above >= 56 ? above : Math.min(H - ch - m, below);
    const x = Math.max(m, Math.min(W - cw - m, a.x + a.w / 2 - cw / 2));
    cap.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    cap.dataset.side = y < a.y ? 'above' : 'below';
  };
  const relayout = () => { if (targets.length) { draw(targets.map(box)); place(); } };
  let late = 0;
  const onResize = () => { relayout(); clearTimeout(late); late = setTimeout(relayout, 380); };   // again after the hand re-lays out
  addEventListener('resize', onResize);
  cap.addEventListener('click', () => { if (mode === 'tap') onTap(); });
  cap.addEventListener('keydown', e => { if (mode === 'tap' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onTap(); } });
  root.addEventListener('click', e => { if (mode === 'tap' && !e.target.closest('.tour-top, .tour-end, .tour-cap')) onTap(); });
  return {
    dots(step) { dots.innerHTML = Array.from({ length: TOUR_STEPS }, (_, i) => `<i class="${i + 1 < step ? 'done' : i + 1 === step ? 'on' : ''}"></i>`).join(''); root.dataset.step = step; },
    show(els, msg, m) {
      targets = els.filter(Boolean); mode = m;
      root.dataset.mode = m;
      tween(targets.map(box));
      const fresh = text.textContent !== msg || cap.hidden;
      text.textContent = msg;
      cap.hidden = !msg;
      cap.classList.toggle('tap', m === 'tap');
      cap.tabIndex = m === 'tap' ? 0 : -1;
      place();
      if (fresh) cap.animate(reduced() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
      const focusEl = m === 'tap' ? cap : targets[0] && (targets[0].matches('button') ? targets[0] : targets[0].querySelector('button'));
      if (focusEl) focusEl.focus({ preventScroll: true });
    },
    clear() {                       // during reveals: no dim, no caption
      targets = []; mode = 'none'; root.dataset.mode = 'none';
      cap.hidden = true;
      if (svg.style.opacity !== '0') { svg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180 }); svg.style.opacity = '0'; }
      cur = [];
    },
    destroy() { cancelAnimationFrame(raf); clearTimeout(late); removeEventListener('resize', onResize); },
  };
}
