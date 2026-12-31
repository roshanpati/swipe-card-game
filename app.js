// SWIPE — user interface. Rules: engine.js. Sync: net.js. Sound: sound.js. Motion values: ui-anim.js (M).
import { computeState, TRICKS, TRICK_IDS, potValue, cardBase, isTrick, SET_BONUS, WINS_NEEDED } from './engine.js';
import { createSync, newRoomCode } from './net.js';
import { sfx, unlock, haptic, isMuted, setMuted } from './sound.js';
import { cardHTML, lootHTML, tokenHTML, sortStash, setsHTML, chipsHTML, gemSvg, icon, fmt, lootLabel } from './ui-cards.js';
import { M, reduced, applyMotionVars, wait, anim, rect, fly, spring, countUp } from './ui-anim.js';
import { tourCompute, tourBotCard, createOverlay } from './tour.js';

applyMotionVars();
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');

const TAUNTS = ['Nice.', 'Hmm\u2026', 'Too easy', 'Oops', 'You sure?', 'GG'];
const ALIASES = ['Magpie', 'Fox', 'Raven', 'Lynx', 'Moth', 'Otter', 'Jackal', 'Wren', 'Viper', 'Ghost', 'Ferret', 'Heron'];
const AWAY_GRACE_MS = 9000;

const store = (s) => ({ get: k => { try { return s.getItem(k); } catch { return null; } }, set: (k, v) => { try { s.setItem(k, v); } catch {} } });
const LS = store(globalThis.localStorage), SS = store(globalThis.sessionStorage);
const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 14);
function defaultName() {
  let n = cleanName(LS.get('swipe:name'));
  if (!n) { n = ALIASES[Math.floor(Math.random() * ALIASES.length)]; LS.set('swipe:name', n); }
  return n;
}

document.addEventListener('pointerdown', () => unlock(), { capture: true });

// ---------- sound toggle ----------
const SVG_ON = '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const SVG_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
function renderMute() {
  const b = $('#muteBtn');
  b.innerHTML = isMuted() ? SVG_OFF : SVG_ON;
  b.setAttribute('aria-label', isMuted() ? 'Sound off' : 'Sound on');
  b.setAttribute('aria-pressed', String(!isMuted()));
}
$('#muteBtn').addEventListener('click', () => { setMuted(!isMuted()); renderMute(); sfx.select(); });
renderMute();

// ---------- routing ----------
function parseHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  const room = (h.get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  const seat = Number(h.get('s'));
  return room && (seat === 1 || seat === 2) ? { room, seat } : null;
}
window.addEventListener('hashchange', () => location.reload());

function showLanding() {
  app.dataset.screen = 'landing';
  const inp = $('#nameInput');
  inp.value = defaultName();
  $('#landForm').onsubmit = e => {
    e.preventDefault();
    LS.set('swipe:name', cleanName(inp.value) || defaultName());
    const room = newRoomCode();
    history.replaceState(null, '', `#r=${room}&s=1`);
    sfx.lock(); haptic('lock');
    startGame(room, 1);
  };
}

// ---------- game context ----------
let G = null;

function startGame(room, seat) {
  G = {
    room, seat, me: seat - 1, them: 2 - seat, t0: Date.now(),
    sync: null, status: { connected: false }, shownTable: false,
    disp: null, busy: false, pending: false, queued: false, flags: {},
    sel: null, press: null, drag: null, handKey: '', sheetKey: '', sheetOpen: false,
    scoreShown: [null, null], overCache: null, endKey: '',
    lastEmote: Number(SS.get(`swipe:${room}:${seat}:emote`) || 0), lastTauntAt: 0,
  };
  if (!window.mqtt) { console.warn('mqtt library missing'); }
  G.sync = createSync({
    mqtt: window.mqtt, room, seat,
    onChange: schedule,
    onStatus: s => { G.status = s; renderStatus(); schedule(); },
  });
  setInterval(() => { renderStatus(); if (!G.shownTable) schedule(); }, 2000);
  buildHelp();
  schedule();
}

function schedule() {
  if (!G || G.queued) return;
  G.queued = true;
  const g = G;                                           // the tour swaps G: clear the flag on the context that asked
  requestAnimationFrame(() => { g.queued = false; if (g === G) update(); });
}

const myName = () => cleanName(G.sync.mine.name) || defaultName();
const theirName = () => cleanName(G.sync.theirs.name) || 'Rival';
const seatPicks = () => {
  const a = Array.isArray(G.sync.mine.picks) ? G.sync.mine.picks : [];
  const b = Array.isArray(G.sync.theirs.picks) ? G.sync.theirs.picks : [];
  return G.seat === 1 ? [a, b] : [b, a];
};

function update() {
  if (!G) return;
  if (G.busy || G.drag) { G.pending = true; return; }
  G.pending = false;
  const { sync } = G;
  const mine = sync.mine, theirs = sync.theirs;
  if (sync.ready && !mine.name) { sync.update({ name: defaultName() }); return; }
  if (G.hold) return;                                    // seat-2 first-visit offer is showing
  if (!G.shownTable) {
    if (theirs.seq > 0 || sync.peerOnline) enterTable();
    else { renderInvite(); return; }
  }
  handleEmote(theirs.emote);
  renderNames();
  const mm = mine.match | 0, tm = theirs.match | 0;
  if (mm !== tm) { closeTransient(); showMatchEnd(G.overCache, true); updateCanPick(); return; }
  const [pa, pb] = seatPicks();
  const st = G.tour ? tourCompute(pa, pb) : computeState(`${G.room}:${mm}`, pa, pb);
  const prev = G.disp;
  if (!prev || prev.seed !== st.seed) { newMatch(st); return; }
  if (st.g === prev.g + 1 && st.last && st.last.g === prev.g) { reveal(prev, st); return; }
  render(st);
}

function enterTable() {
  G.shownTable = true;
  app.dataset.screen = 'table';
  G.flags.deal = true;
}

function newMatch(st) {
  hideMatchEnd();
  closeTransient();
  G.disp = null; G.scoreShown = [null, null]; G.handKey = ''; G.endKey = '';
  G.flags.deal = true;
  render(st);
}

// ---------- invite ----------
function inviteUrl() { return `${location.origin}${location.pathname}#r=${G.room}&s=2`; }
function renderInvite() {
  app.dataset.screen = 'invite';
  $('#roomCode').textContent = G.room;
  const host = G.seat === 1;
  $('#invHost').hidden = !host;
  $('#invEyebrow').textContent = host ? 'Your table' : 'Joining table';
  const st = $('#invStatus');
  const connected = G.status.connected;
  st.classList.toggle('warn', !connected);
  if (!connected) st.textContent = 'Reconnecting\u2026';
  else if (host) st.innerHTML = '<span class="dot"></span>Waiting for your rival';
  else st.innerHTML = Date.now() - G.t0 > 15000 ? 'No one at this table yet' : '<span class="dot"></span>Finding the table';
  if (host) {
    const link = $('#inviteLink');
    if (link.value !== inviteUrl()) link.value = inviteUrl();
  }
}
$('#shareBtn').addEventListener('click', async () => {
  const url = inviteUrl();
  if (navigator.share) {
    try { await navigator.share({ title: 'SWIPE', text: 'Crack the vault with me.', url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  copyInvite();
});
$('#copyBtn').addEventListener('click', copyInvite);
async function copyInvite() {
  const url = inviteUrl(), btn = $('#copyBtn');
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch {}
  if (!ok) { const i = $('#inviteLink'); i.select(); try { ok = document.execCommand('copy'); } catch {} }
  btn.textContent = ok ? 'Copied' : 'Select and copy';
  setTimeout(() => { btn.textContent = 'Copy link'; }, 1600);
}

// ---------- status ----------
function renderStatus() {
  if (!G) return;
  const net = $('#netStatus');
  net.hidden = !!G.status.connected;
  net.textContent = 'Reconnecting\u2026';
  if (!G.shownTable) { if (app.dataset.screen === 'invite') renderInvite(); return; }
  renderTheirState();
}
function peerAway() { return G.shownTable && !G.sync.peerOnline && Date.now() - G.t0 > AWAY_GRACE_MS; }
function renderTheirState() {
  const el = $('#rival .state'), st = G.disp;
  if (peerAway()) { el.className = 'state away'; el.textContent = 'Their phone is away'; return; }
  if (G.sync.theirs.tour && !(st && st.phase === 'pick' && st.locked[G.them])) { el.className = 'state learning'; el.textContent = 'Learning the ropes'; el.dataset.k = ''; return; }
  if (!st || st.phase !== 'pick') { el.className = 'state'; el.textContent = ''; return; }
  if (st.locked[G.them]) { el.className = 'state locked'; el.textContent = 'Locked'; }
  else if (el.dataset.k !== `t${st.g}` || el.classList.contains('away') || el.classList.contains('locked') || !el.textContent) {
    el.className = 'state'; el.innerHTML = 'Thinking<span class="dots">\u2026</span>';
  }
  el.dataset.k = `t${st.g}`;
}

// ---------- names ----------
function renderNames() {
  $('#rival .name').textContent = theirName();
  $('#you .name').textContent = myName();
}
$('#myName').addEventListener('click', () => {
  if (!G) return;
  $('#nameEdit').value = myName();
  openSheet($('#nameSheet'));
  setTimeout(() => $('#nameEdit').focus(), 50);
});
$('#nameForm').addEventListener('submit', e => {
  e.preventDefault();
  const n = cleanName($('#nameEdit').value);
  if (n) { LS.set('swipe:name', n); if (G.sync.ready) G.sync.update({ name: n }); }
  closeSheet($('#nameSheet'));
  renderNames();
});

// ---------- taunts ----------
function handleEmote(e) {
  if (!e || typeof e.n !== 'number' || e.n <= G.lastEmote) return;
  G.lastEmote = e.n;
  SS.set(`swipe:${G.room}:${G.seat}:emote`, String(e.n));
  const age = Date.now() - Number(e.at || 0);
  if (age > 10000 || age < -10000) return;            // retained or replayed: never re-show old taunts
  const text = TAUNTS[e.id];
  if (!text) return;
  showBubble($('#rival .bubble'), text);
  sfx.taunt();
}
function showBubble(el, text) {
  el.textContent = text; el.hidden = false;
  clearTimeout(el._t);
  anim(el, [{ opacity: 0, transform: 'translateY(6px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: M.easeOut });
  el._t = setTimeout(() => { anim(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).then(() => { el.hidden = true; }); }, M.bubble);
}
const tauntMenu = $('#tauntMenu');
tauntMenu.innerHTML = TAUNTS.map((t, i) => `<button type="button" role="menuitem" data-i="${i}">${t}</button>`).join('');
$('#tauntBtn').addEventListener('click', () => {
  if (!tauntMenu.hidden) return hideTaunts();
  const r = rect($('#tauntBtn'));
  tauntMenu.hidden = false;
  const w = tauntMenu.offsetWidth, h = tauntMenu.offsetHeight;
  tauntMenu.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left - 10)) + 'px';
  tauntMenu.style.top = Math.max(8, r.top - h - 8) + 'px';
  $('#tauntBtn').setAttribute('aria-expanded', 'true');
  anim(tauntMenu, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: M.easeOut });
});
tauntMenu.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  hideTaunts();
  if (!G.sync.ready || Date.now() - G.lastTauntAt < 1200) return;
  G.lastTauntAt = Date.now();
  const i = Number(b.dataset.i);
  const prevN = (G.sync.mine.emote && G.sync.mine.emote.n) || 0;
  G.sync.update({ emote: { id: i, n: prevN + 1, at: Date.now() } });
  showBubble($('#you .bubble'), TAUNTS[i]);
  sfx.taunt();
});
function hideTaunts() { tauntMenu.hidden = true; $('#tauntBtn').setAttribute('aria-expanded', 'false'); }

// ---------- render ----------
function render(st) {
  const prev = G.disp;
  const flags = G.flags; G.flags = {};
  G.disp = st;
  app.dataset.g = st.g; app.dataset.night = st.night; app.dataset.turn = st.turn; app.dataset.phase = st.phase;
  $('#nightLabel').innerHTML = st.phase === 'matchOver' ? 'Match over' : `Night <b>${st.night + 1}</b>`;
  renderPanels(st, prev);
  renderBoard(st, prev, flags);
  renderHand(st, flags);
  renderTheirState();
  if (st.phase === 'matchOver') { closeTransient(); G.overCache = st; showMatchEnd(st, false); }
  else {
    hideMatchEnd();
    const k = st.nights.length - 1;
    const key = `${st.seed}:${k}`;
    const dismissed = SS.get(`swipe:${G.room}:${G.seat}:sheet:${key}`) === '1';
    if (k >= 0 && st.night === k + 1 && st.turn === 0 && !st.locked[G.me] && !dismissed) showNightSheet(st, st.nights[k], key);
    else if (flags.deal) dealIn(st);
  }
  updateCanPick();
}

function sideIdx(side) { return side === 'me' ? G.me : G.them; }

function renderPanels(st, prev) {
  const nightChanged = !prev || prev.night !== st.night || prev.seed !== st.seed;
  for (const side of ['me', 'them']) {
    const i = sideIdx(side);
    const root = side === 'me' ? $('#you') : $('#rival');
    const sc = st.scores[i];
    // score
    const el = root.querySelector('.score');
    if (G.scoreShown[side === 'me' ? 0 : 1] === null || nightChanged || reduced()) el.textContent = sc.total;
    else if (G.scoreShown[side === 'me' ? 0 : 1] !== sc.total) countUp(el, G.scoreShown[side === 'me' ? 0 : 1], sc.total);
    G.scoreShown[side === 'me' ? 0 : 1] = sc.total;
    root.querySelector('.pips').innerHTML = Array.from({ length: WINS_NEEDED }, (_, k) => `<i class="${k < st.nightWins[i] ? 'on' : ''}"></i>`).join('');
    renderStash(root, st.stash[i], side === 'me' && st.night === 0);
    root.querySelector('.sets').innerHTML = setsHTML(sc.colorCount, SET_BONUS);
  }
  $('#rival .chips').innerHTML = st.phase === 'pick' ? chipsHTML(st.hands[G.them], st.tricks) : '';
  renderWide(st);
}

// Wide screens only (hidden by CSS elsewhere): tonight's tricks as readable cards + this night's turn log.
function renderWide(st) {
  const tb = $('#tricksBig');
  if (!tb) return;
  const theirHand = st.phase === 'pick' ? st.hands[G.them] : [];
  tb.innerHTML = st.tricks.map(id => cardHTML(id, { size: 'big', cls: theirHand.includes(id) ? '' : 'spent', tag: theirHand.includes(id) ? '' : 'Played' })).join('');
  const rows = st.history.filter(ev => ev.night === st.night && st.phase === 'pick').slice(-7).reverse();
  $('#log').innerHTML = rows.length ? rows.map(ev => {
    const haul = ev.potValue * ev.mult;
    const pot = ev.pot.map(c => `<span class="lp">${gemSvg(c.kind === 'gem' ? c.color : c.kind)}${fmt(c.value)}</span>`).join('');
    const out = ev.outcome === 'take' ? `<span class="${ev.taker === G.me ? 'g' : 's'}">+${haul} ${ev.taker === G.me ? 'you' : escapeHTML(theirName())}</span>`
      : ev.outcome === 'alarm' ? `<span class="r">${fmt(haul)} ${ev.taker === G.me ? 'you' : escapeHTML(theirName())}</span>`
      : ev.outcome === 'shielded' ? '<span class="m">Blocked</span>' : '<span class="m">Standoff</span>';
    return `<div class="log-row"><span class="log-pot">${pot}</span><span class="log-vs"><b class="s">${cardName(ev.cards[G.them])}</b><i>vs</i><b class="g">${cardName(ev.cards[G.me])}</b></span><span class="log-out">${out}${ev.stolen ? ' <span class="m">\u00b7 steal</span>' : ''}</span></div>`;
  }).join('') : '<p class="hint">No turns yet</p>';
}

function renderStash(root, stash, teach) {
  const el = root.querySelector('.stash');
  const items = sortStash(stash);
  el.classList.toggle('many', items.length > 6);
  el.classList.toggle('lots', items.length > 9);
  el.innerHTML = items.length ? items.map(s => tokenHTML(s)).join('')
    : (teach ? `<span class="none">3 of a colour = +${SET_BONUS}</span>` : '');
}

function renderPot(pot) {
  const el = $('#pot');
  const n = pot.length;
  el.innerHTML = pot.map((c, i) => {
    const back = n - 1 - i;
    const tf = back ? `transform: translate(${-back * 7}px, ${-back * 6}px) rotate(${back % 2 ? -6 : 5}deg)` : '';
    return lootHTML(c).replace('<div class="loot', `<div style="${tf}" class="loot`);
  }).join('');
}

function renderBoard(st, prev, flags) {
  const board = $('#board');
  const pv = potValue(st.pot);
  const over = st.phase !== 'pick';
  // pot
  if (over) $('#pot').innerHTML = '';
  else renderPot(st.pot);
  $('#pot').dataset.value = over ? '' : pv;
  const pvEl = $('#potValue');
  pvEl.textContent = over ? '' : `${st.pot.length > 1 ? st.pot.length + ' cards \u00b7 ' : ''}Pot ${fmt(pv)}`;
  pvEl.classList.toggle('neg', pv < 0);
  pvEl.hidden = over;
  pvEl.style.fontSize = st.pot.length > 1 ? `calc(1em + ${Math.min(4, st.pot.length - 1) * 2}px)` : '';
  board.classList.toggle('neg', !over && pv < 0);
  board.style.setProperty('--heat', over ? 0 : Math.min(1, (st.pot.length - 1) * 0.38));
  $('.dial-ring', board).style.transform = `rotate(${st.g * 14}deg)`;
  // first-night hints, right where the rule applies
  const hint = $('#potHint');
  const teach = st.night === 0 && !over;
  hint.className = 'hint' + (pv < 0 ? ' neg' : '');
  hint.textContent = !teach ? '' : pv < 0 ? 'Lower card takes it' : st.pot.length > 1 ? 'Tie grew the pot' : 'Higher card wins';
  const deck = $('#deck');
  deck.querySelector('span').textContent = over ? '' : st.lootLeft;
  deck.classList.toggle('empty', over || st.lootLeft === 0);
  // their slot
  const sT = $('#slotThem');
  const theirLocked = !over && st.locked[G.them];
  if (theirLocked) {
    const spied = st.spyFor === G.me;
    const id = spied ? String(G.sync.theirs.picks[st.g]) : 'back';
    sT.className = 'slot them';
    const html = spied ? cardHTML(id, { tag: 'Spied' }) : cardHTML('back');
    if (sT.dataset.k !== `${st.seed}:${st.g}:${id}`) {
      sT.innerHTML = html; sT.dataset.k = `${st.seed}:${st.g}:${id}`;
      const arrived = prev && prev.seed === st.seed && prev.g === st.g && !prev.locked[G.them];
      if (arrived) { sfx.peerLock(); if (!reduced()) anim(sT.firstElementChild, [{ transform: 'translateY(-60px) rotate(-8deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: M.peerLock, easing: M.easeOut }); }
    }
  } else {
    sT.className = 'slot them empty'; sT.dataset.k = '';
    sT.innerHTML = !over && st.spyFor === G.me ? '<span class="slot-note spy">You will see their card</span>' : '';
  }
  // my slot
  const sM = $('#slotMe');
  if (!over && st.locked[G.me]) {
    const id = String(G.sync.mine.picks[st.g]);
    if (sM.dataset.k !== `${st.seed}:${st.g}:${id}`) { sM.className = 'slot me'; sM.innerHTML = cardHTML(id, { tag: 'Locked' }); sM.dataset.k = `${st.seed}:${st.g}:${id}`; }
  } else {
    sM.className = 'slot me empty' + (over ? '' : ' open'); sM.dataset.k = '';
    sM.innerHTML = !over && st.spyFor === G.them ? '<span class="slot-note">They will see your card</span>' : '';
  }
  // next loot flips in after a reveal
  if (flags.flipIn && !over) {
    const top = $('#pot').lastElementChild;
    if (top) {
      sfx.flipIn();
      if (reduced()) anim(top, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      else {
        const d = rect(deck), r = rect(top);
        const dx = d.left + d.width / 2 - (r.left + r.width / 2), dy = d.top + d.height / 2 - (r.top + r.height / 2);
        anim(top, [{ transform: `translate(${dx}px, ${dy}px) rotateY(90deg) scale(.5)`, opacity: 0.4 }, { transform: 'translate(0,0) rotateY(0) scale(1)', opacity: 1 }], { duration: M.flipIn, easing: M.easeOut });
      }
    }
  }
}

// ---------- hand ----------
function canPick() {
  const st = G && G.disp;
  return !!st && st.phase === 'pick' && !st.locked[G.me] && G.sync.ready && !G.busy && !G.sheetOpen && !(G.tour && G.tour.block)
    && app.dataset.screen === 'table' && $('#matchEnd').hidden;
}
function updateCanPick() {
  const ok = canPick();
  app.dataset.canPick = ok ? '1' : '0';
  const st = G.disp;
  const hand = $('#hand');
  hand.classList.toggle('waiting', !!st && st.phase === 'pick' && st.locked[G.me]);
  hand.classList.toggle('off', !ok && !(st && st.locked[G.me]));
}

function handCards(st) {
  if (st.phase !== 'pick') return [];
  const h = st.hands[G.me].slice();
  if (st.locked[G.me]) { const id = String(G.sync.mine.picks[st.g]); const i = h.indexOf(id); if (i >= 0) h.splice(i, 1); }
  return h;
}

function renderHand(st, flags = {}) {
  const ids = handCards(st);
  const key = st.seed + '|' + ids.join(',');
  const hand = $('#hand');
  if (key === G.handKey && !flags.deal) return;
  G.handKey = key;
  if (G.sel && !ids.includes(G.sel)) deselect(true);
  hand.innerHTML = ids.map(id => `<button type="button" class="hand-card ${G.sel === id ? 'sel' : ''}" data-card="${id}"${G.tour && G.tour.hideDagger && id === 'dagger' ? ' style="visibility:hidden"' : ''} aria-label="${isTrick(id) ? TRICKS[id].name + '. ' + TRICKS[id].text : 'Crew ' + id}">${cardHTML(id, { size: 'hand' })}</button>`).join('');
  layoutHand();
}

function layoutHand() {
  const hand = $('#hand');
  const cards = [...hand.children];
  const n = cards.length;
  if (!n) return;
  const cw = cards[0].firstElementChild.offsetWidth || 58;
  const ch = cw * 1.4;
  const W = hand.clientWidth;
  const minStep = Math.max(44, cw * 0.55);   // 44 px visible per card = touch-target minimum
  const single = n === 1 || (W - cw) / (n - 1) >= minStep;
  const half = Math.ceil(n / 2);
  const rows = single ? [cards] : [cards.slice(0, half), cards.slice(half)];
  const back = Math.max(46, ch * 0.56);
  hand.style.height = (rows.length === 2 ? back + ch : ch) + 16 + 'px';
  rows.forEach((row, ri) => {
    const m = row.length;
    const step = m > 1 ? Math.min(cw + 8, (W - cw) / (m - 1)) : 0;
    const x0 = (W - (step * (m - 1) + cw)) / 2;
    row.forEach((el, i) => {
      const t = m > 1 ? (i / (m - 1)) * 2 - 1 : 0;
      el.style.setProperty('--x', (x0 + i * step).toFixed(1) + 'px');
      el.style.setProperty('--y', (8 + (rows.length === 2 && ri === 1 ? back : 0) + t * t * 4).toFixed(1) + 'px');
      el.style.setProperty('--r', (t * 3.5).toFixed(2) + 'deg');
      el.style.width = cw + 'px'; el.style.height = ch + 'px';
      el.style.zIndex = ri * 20 + i;
    });
  });
}
addEventListener('resize', () => { if (G && G.shownTable) { layoutHand(); if (G.sel) placeInspect(); } });

function dealIn(st) {
  const cards = [...$('#hand').children];
  if (!cards.length) return;
  const d = rect($('#deck'));
  let ti = 0;
  const crewN = cards.filter(c => !isTrick(c.dataset.card)).length;
  cards.forEach((el, i) => {
    const inner = el.firstElementChild;
    const trick = isTrick(el.dataset.card);
    const delay = trick ? crewN * M.dealStagger + 220 + (ti++) * 160 : i * M.dealStagger;
    if (trick) {
      el.classList.add('new-trick');
      setTimeout(() => sfx.trickIn(), delay);
      setTimeout(() => el.classList.remove('new-trick'), delay + 2200);
    } else setTimeout(() => sfx.deal(0), delay);
    if (reduced()) { anim(inner, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay }); return; }
    const r = rect(el);
    const dx = d.left - r.left, dy = d.top - r.top;
    const frames = trick
      ? [{ transform: `translate(${dx}px, ${dy}px) scale(.4) rotate(-14deg)`, opacity: 0 }, { transform: 'translateY(-26px) scale(1.25)', opacity: 1, offset: .7 }, { transform: 'none', opacity: 1 }]
      : [{ transform: `translate(${dx}px, ${dy}px) scale(.4) rotate(-14deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }];
    anim(inner, frames, { duration: trick ? M.deal * 1.6 : M.deal, delay, easing: M.easeOut });
  });
}

// select / inspect
function select(id) {
  if (!canPick()) return;
  const prev = G.sel;
  G.sel = id; G.selAt = performance.now();
  $$('#hand .hand-card').forEach(b => b.classList.toggle('sel', b.dataset.card === id));
  sfx.select(); haptic('select');
  const box = $('#inspectCard');
  box.innerHTML = cardHTML(id, { size: 'big' });
  placeInspect();
  const src = $(`#hand .hand-card[data-card="${CSS.escape(id)}"]`);
  if (src && !reduced()) {
    const a = rect(src), b = rect(box);
    const s = a.width / b.width;
    anim(box, [{ transform: `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px, ${a.top + a.height / 2 - (b.top + b.height / 2)}px) scale(${s})` }, { transform: 'none' }],
      { duration: prev ? M.select * 0.8 : M.select, easing: M.easeOut, fill: 'none' });
    anim($('#lockBtn'), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: M.select, delay: 60, easing: M.easeOut, fill: 'backwards' });
  }
}
function placeInspect() {
  const insp = $('#inspect');
  insp.hidden = false;
  const hr = rect($('#hand')), br = rect($('#board'));
  const w = insp.offsetWidth, h = insp.offsetHeight;
  insp.style.left = (br.left + br.width / 2 - w / 2) + 'px';
  insp.style.top = Math.max(6, hr.top - h - 4) + 'px';
}
function deselect(silent) {
  if (!G.sel) return;
  G.sel = null;
  $('#inspect').hidden = true;
  $$('#hand .hand-card.sel').forEach(b => b.classList.remove('sel'));
  if (!silent) sfx.select();
}
function closeTransient() { if (G) { deselect(true); hideTaunts(); } }
document.addEventListener('pointerdown', e => {
  if (!G) return;
  if (!tauntMenu.hidden && !e.target.closest('#tauntMenu, #tauntBtn')) hideTaunts();
  if (G.sel && !e.target.closest('#inspect, #hand')) deselect();
});

// pointer input on the hand: tap to select, tap again to lock, or drag up to lock (pattern P07)
const handEl = $('#hand');
handEl.addEventListener('pointerdown', e => {
  const b = e.target.closest('.hand-card');
  if (!b || !G) return;
  if (!canPick() || (G.tour && !G.tour.allows(b.dataset.card))) { nudge(b); return; }
  G.press = { id: b.dataset.card, x: e.clientX, y: e.clientY, src: 'hand', el: b, moved: false, samples: [{ x: e.clientX, y: e.clientY, t: performance.now() }] };
  try { b.setPointerCapture(e.pointerId); } catch {}
});
handEl.addEventListener('pointermove', e => pressMove(e));
handEl.addEventListener('pointerup', e => pressUp(e));
handEl.addEventListener('pointercancel', () => { if (G && G.drag) endDrag({ x: 0, y: 0 }, false); if (G) G.press = null; });

const inspectCard = $('#inspectCard');
inspectCard.addEventListener('pointerdown', e => {
  if (!G || !G.sel) return;
  G.press = { id: G.sel, x: e.clientX, y: e.clientY, src: 'inspect', el: inspectCard, moved: false, samples: [{ x: e.clientX, y: e.clientY, t: performance.now() }] };
  try { inspectCard.setPointerCapture(e.pointerId); } catch {}
  tilt(e);
});
inspectCard.addEventListener('pointermove', e => { if (G && G.press && G.press.src === 'inspect' && !G.drag) tilt(e); pressMove(e); });
inspectCard.addEventListener('pointerup', e => { untilt(); pressUp(e); });
inspectCard.addEventListener('pointercancel', () => { untilt(); if (G && G.drag) endDrag({ x: 0, y: 0 }, false); if (G) G.press = null; });
inspectCard.addEventListener('pointerleave', () => { if (!G || !G.press) untilt(); });
// a touch also sends a click right after it; when this button appears under the finger that click must not lock
$('#lockBtn').addEventListener('click', () => { if (G && G.sel && performance.now() - (G.selAt || 0) > 150) lock(G.sel); });

function tilt(e) {
  if (reduced()) return;
  const c = inspectCard.firstElementChild; if (!c) return;
  const r = rect(c);
  const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
  inspectCard.classList.add('tilting');
  c.style.transform = `rotateX(${(-py * 14).toFixed(1)}deg) rotateY(${(px * 14).toFixed(1)}deg)`;
}
function untilt() { inspectCard.classList.remove('tilting'); const c = inspectCard.firstElementChild; if (c) c.style.transform = ''; }

function pressMove(e) {
  const p = G && G.press;
  if (!p) return;
  p.samples.push({ x: e.clientX, y: e.clientY, t: performance.now() });
  if (p.samples.length > 8) p.samples.shift();
  if (G.drag) return dragMove(e);
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (Math.hypot(dx, dy) > 8) {
    p.moved = true;
    if (dy < -6 && Math.abs(dy) > Math.abs(dx) * 0.6) startDrag(p, e);
    else if (p.src === 'hand') G.press = null;           // sideways slide: not a pick
  }
}
function pressUp(e) {
  const p = G && G.press;
  if (!p) return;
  G.press = null;
  if (G.drag) {
    const s = p.samples, a = s[0], b = s[s.length - 1];
    const dt = Math.max(16, b.t - a.t);
    return endDrag({ x: (b.x - a.x) / dt, y: (b.y - a.y) / dt }, true, e);
  }
  if (p.moved) return;
  if (p.src === 'inspect') return lock(p.id);
  if (G.sel === p.id) lock(p.id); else select(p.id);
}

function startDrag(p, e) {
  if (!canPick()) return;
  const fromInspect = p.src === 'inspect';
  const srcCard = fromInspect ? inspectCard.firstElementChild : p.el;
  const r0 = rect(srcCard);
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.innerHTML = cardHTML(p.id, { size: fromInspect ? 'big' : 'hand' });
  Object.assign(ghost.style, { width: r0.width + 'px', height: r0.height + 'px', left: r0.left + 'px', top: r0.top + 'px' });
  app.appendChild(ghost);
  G.drag = { id: p.id, x0: e.clientX, y0: e.clientY, r0, ghost, fromInspect, lift: fromInspect ? 1 : 1.3, cur: { x: 0, y: 0, s: 1 } };
  if (fromInspect) $('#inspect').hidden = true;
  const hb = $(`#hand .hand-card[data-card="${CSS.escape(p.id)}"]`); if (hb) hb.classList.add('dragging');
  if (G.sel !== p.id) { sfx.select(); haptic('select'); }
  dragMove(e);
}
function applyGhost(st) {
  const d = G.drag; if (!d) return;
  d.cur = st;
  d.ghost.style.transform = `translate(${st.x}px, ${st.y}px) scale(${st.s}) rotate(${(st.x * 0.05).toFixed(2)}deg)`;
}
function dragMove(e) {
  const d = G.drag;
  let dx = e.clientX - d.x0, dy = e.clientY - d.y0;
  if (dy > 0) dy *= M.rubber;                           // rubber-band when pulled back down
  const s = 1 + (d.lift - 1) * Math.min(1, Math.abs(dy) / 60);
  applyGhost({ x: dx, y: dy, s });
}
async function endDrag(v, allowLock) {
  const d = G.drag; if (!d) return;
  const handTop = rect($('#hand')).top;
  const g = rect(d.ghost);
  const cy = g.top + g.height / 2;
  const doLock = allowLock && canPickIgnoringBusy() && (cy < handTop - 30 || v.y < -0.6);
  if (doLock) {
    const t = rect($('#slotMe'));
    const target = { x: t.left + t.width / 2 - (d.r0.left + d.r0.width / 2), y: t.top + t.height / 2 - (d.r0.top + d.r0.height / 2), s: t.width / d.r0.width };
    sfx.lock(); haptic('lock');
    G.busy = true;
    await spring(d.cur, target, v, applyGhost);
    commitLock(d.id);
    d.ghost.remove();
    G.drag = null;
    G.busy = false;
    update();
  } else {
    await spring(d.cur, { x: 0, y: 0, s: 1 }, v, applyGhost);
    d.ghost.remove();
    G.drag = null;
    const hb = $(`#hand .hand-card[data-card="${CSS.escape(d.id)}"]`); if (hb) hb.classList.remove('dragging');
    if (d.fromInspect && G.sel === d.id) placeInspect();
    else if (G.sel === d.id) deselect(true);
    if (G.pending) update();
  }
}
function canPickIgnoringBusy() { const b = G.busy; G.busy = false; const ok = canPick(); G.busy = b; return ok; }

function nudge(el) { if (!reduced()) anim(el.firstElementChild, [{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 200, fill: 'none' }); }

async function lock(id) {
  if (!canPick()) return;
  const st = G.disp;
  if (!st.hands[G.me].includes(id) || (G.tour && !G.tour.allows(id))) return;
  G.busy = true;
  const src = $('#inspectCard .card') || $(`#hand .hand-card[data-card="${CSS.escape(id)}"] .card`);
  const from = src ? rect(src) : null;
  $('#inspect').hidden = true;
  const hb = $(`#hand .hand-card[data-card="${CSS.escape(id)}"]`); if (hb) hb.style.visibility = 'hidden';
  sfx.lock(); haptic('lock');
  if (from) await fly(cardHTML(id, { size: from.width > 100 ? 'big' : 'hand' }), from, rect($('#slotMe')), { dur: M.lockFly, easing: M.easeIn });
  commitLock(id);
  G.busy = false;
  update();
}
function commitLock(id) {
  const mine = G.sync.mine;
  const picks = Array.isArray(mine.picks) ? mine.picks : [];
  G.sel = null;
  if (picks.length !== G.disp.g) return;                // already locked this turn
  G.sync.update({ picks: [...picks, id] });
}

// ---------- the reveal (pattern P22) ----------
function slamVector(slot) {
  const a = rect(slot), b = rect($('#pot'));
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len * 16, y: dy / len * 16 };
}
function clearAnims(...els) { els.forEach(el => el && el.getAnimations && el.getAnimations().forEach(a => a.cancel())); }
function banner(text, cls, small = '') {
  const b = $('#banner');
  b.className = 'banner ' + cls;
  b.innerHTML = text + (small ? `<small>${small}</small>` : '');
  if (reduced()) return anim(b, [{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
  return anim(b, [{ opacity: 0, transform: 'translate(-50%, -50%) scale(1.8)' }, { opacity: 1, transform: 'translate(-50%, -50%) scale(.96)', offset: .6 }, { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }], { duration: 300, easing: M.easeOut });
}
function floatNum(text, near, color) {
  const el = document.createElement('div');
  el.className = 'float-num'; el.textContent = text; el.style.color = color;
  el.style.left = near.left + near.width / 2 - 20 + 'px'; el.style.top = near.top - 8 + 'px';
  document.body.appendChild(el);
  anim(el, [{ opacity: 0, transform: 'translateY(10px) scale(.8)' }, { opacity: 1, transform: 'translateY(-14px) scale(1.1)', offset: .3 }, { opacity: 0, transform: 'translateY(-40px) scale(1)' }], { duration: 1000, easing: M.easeOut }).then(() => el.remove());
}
function shake(el, mag = 6, dur = 320) {
  if (reduced() || !el) return;
  anim(el, [0, 1, 2, 3, 4].map(i => ({ transform: `translateX(${i % 2 ? -mag : mag}px)` })).concat([{ transform: 'none' }]), { duration: dur, easing: 'linear', fill: 'none' });
}
function stashTarget(side) {
  const st = (side === G.me ? $('#you') : $('#rival')).querySelector('.stash');
  const toks = st.querySelectorAll('.tok');
  const r = toks.length ? rect(toks[toks.length - 1]) : rect(st);
  const x = toks.length ? r.right + 4 : r.left;
  return { left: x, top: r.top + (toks.length ? 0 : (r.height - 26) / 2), width: 26, height: 26 };
}
function announce(t) { $('#live').textContent = t; }
const nm = p => (p === G.me ? 'You' : theirName());
const cardName = id => (isTrick(id) ? TRICKS[id].name : id);

async function reveal(prev, st) {
  G.busy = true; app.dataset.busy = '1'; updateCanPick();
  closeTransient();
  const ev = st.last, me = G.me, them = G.them;
  const R = reduced();
  const sM = $('#slotMe'), sT = $('#slotThem'), potWrap = $('.pot-wrap'), board = $('#board');
  sM.className = 'slot me'; sM.innerHTML = cardHTML(ev.cards[me]); sM.dataset.k = '';
  const spied = prev.spyFor === me;
  sT.className = 'slot them'; sT.innerHTML = cardHTML(spied ? ev.cards[them] : 'back'); sT.dataset.k = '';
  if ($('#pot').children.length !== ev.pot.length) renderPot(ev.pot);
  let mC = sM.firstElementChild, tC = sT.firstElementChild;
  const haul = ev.potValue * ev.mult;

  const takerTxt = ev.outcome === 'take' ? `${nm(ev.taker)} ${ev.taker === me ? 'take' : 'takes'} ${fmt(haul)}`
    : ev.outcome === 'alarm' ? `${nm(ev.taker)} ${ev.taker === me ? 'take' : 'takes'} the alarm, ${fmt(haul)}`
    : ev.outcome === 'shielded' ? 'Shield blocks the alarm' : 'Standoff. The pot stays.';
  announce(`You played ${cardName(ev.cards[me])}, ${theirName()} played ${cardName(ev.cards[them])}. ${takerTxt}${ev.stolen ? `. ${nm(ev.stolen.to)} stole ${lootLabel(ev.stolen.card)}` : ''}.`);

  // Beat 1: flip + slam
  sfx.whoosh();
  if (!spied) {
    if (R) { sT.innerHTML = cardHTML(ev.cards[them]); tC = sT.firstElementChild; await anim(tC, [{ opacity: 0 }, { opacity: 1 }], { duration: 180 }); }
    else {
      await anim(tC, [{ transform: 'perspective(600px) rotateY(0)' }, { transform: 'perspective(600px) rotateY(90deg) scale(1.06)' }], { duration: M.flip / 2, easing: M.easeIn });
      sT.innerHTML = cardHTML(ev.cards[them]); tC = sT.firstElementChild;
      await anim(tC, [{ transform: 'perspective(600px) rotateY(-90deg) scale(1.06)' }, { transform: 'perspective(600px) rotateY(0) scale(1)' }], { duration: M.flip / 2, easing: M.easeOut });
    }
  }
  if (!R) {
    const vm = slamVector(sM), vt = slamVector(sT);
    sfx.slam();
    anim(sT, [{ transform: 'translate(0,0) scale(1.1)' }, { transform: `translate(${vt.x}px, ${vt.y}px) scale(1)` }], { duration: M.slam, easing: M.easeIn });
    await anim(sM, [{ transform: 'translate(0,0) scale(1.1)' }, { transform: `translate(${vm.x}px, ${vm.y}px) scale(1)` }], { duration: M.slam, easing: M.easeIn });
    shake(board, 3, 200);
  } else sfx.slam();

  // Beat 2: modifiers
  let mods = false;
  [me, them].forEach(p => {
    const slot = p === me ? sM : sT;
    if (ev.cards[p] === 'mirror') { mods = true; addChip(slot, `= ${ev.values[p]}`, p === me ? '' : 'silver'); }
    const o = 1 - p;
    if (ev.winner === p && ev.cards[p] === 'dagger' && ev.cards[o] !== 'dagger' && cardBase(ev.cards[o]) >= 8) { mods = true; addChip(slot, 'Beats 8+', p === me ? '' : 'silver'); }
  });
  if (ev.mult > 1) {
    mods = true;
    const stamp = document.createElement('div');
    stamp.className = 'mod-chip stamp'; stamp.textContent = `\u00d7${ev.mult}`;
    Object.assign(stamp.style, { top: '50%', left: '50%', fontSize: '34px', padding: '6px 12px' });
    potWrap.appendChild(stamp);
    sfx.stamp();
    anim(stamp, [{ transform: 'translate(-50%, -50%) scale(2.6) rotate(-16deg)', opacity: 0 }, { transform: 'translate(-50%, -50%) scale(1) rotate(-8deg)', opacity: 1 }], { duration: M.mod, easing: M.easePunch });
  }
  if (mods) await wait(M.mod + 60);

  // Beat 3: verdict
  anim($('.pot-meta'), [{ opacity: 1 }, { opacity: 0 }], { duration: 150 });
  if (ev.winner >= 0) {
    const wC = ev.winner === me ? mC : tC, lC = ev.winner === me ? tC : mC;
    const glow = ev.winner === me ? '255,194,75' : '201,214,234';
    if (!R) {
      anim(wC, [{ transform: 'scale(1)', boxShadow: `0 0 0 0 rgba(${glow},0)` }, { transform: 'scale(1.2)', boxShadow: `0 0 0 3px rgba(${glow},1), 0 0 40px rgba(${glow},.7)`, offset: .55 }, { transform: 'scale(1.14)', boxShadow: `0 0 0 3px rgba(${glow},1), 0 0 30px rgba(${glow},.5)` }], { duration: M.verdict, easing: M.easePunch });
      anim(lC, [{ transform: 'scale(1)', filter: 'none' }, { transform: 'scale(.92) rotate(-3deg)', filter: 'brightness(.5) saturate(.4)' }], { duration: M.verdict, easing: M.ease });
    } else lC.classList.add('dim');
    const good = (ev.outcome === 'take' && ev.taker === me) || (ev.outcome === 'alarm' && ev.taker === them) || (ev.outcome === 'shielded' && ev.winner === them);
    if (ev.outcome === 'take') banner(ev.taker === me ? 'Yours' : 'Theirs', ev.taker === me ? 'me' : 'them', `${fmt(haul)} to ${ev.taker === me ? 'you' : theirName()}`);
    else if (ev.outcome === 'alarm') banner('Alarm', 'alarm', `${ev.taker === me ? 'You take' : theirName() + ' takes'} ${fmt(haul)}`);
    else if (ev.outcome === 'shielded') banner('Blocked', ev.winner === me ? 'them' : 'me', 'Shield stops the alarm');
    if (good) haptic('good');
  } else {
    sfx.rise(st.pot.length);
    [sM, sT].forEach(s => { const c = document.createElement('div'); c.className = 'crack'; s.firstElementChild.appendChild(c); });
    if (!R) {
      shake(sM, 5, 300); shake(sT, 5, 300);
      anim(mC, [{ filter: 'none' }, { filter: 'brightness(.6) saturate(.5)' }], { duration: M.verdict });
      anim(tC, [{ filter: 'none' }, { filter: 'brightness(.6) saturate(.5)' }], { duration: M.verdict });
      anim(potWrap, [{ transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: .5 }, { transform: 'scale(1.06)' }], { duration: M.verdict + 200, easing: M.easePunch });
    }
    board.style.setProperty('--heat', Math.min(1, st.pot.length * 0.38));
    banner('Standoff', 'tie', 'Both cards spent \u00b7 pot stays');
  }
  await wait(M.verdict + 80);

  // Beat 4: pay-out
  const potCards = $$('#pot .loot');
  if (ev.outcome === 'take' || ev.outcome === 'alarm') {
    const to = stashTarget(ev.taker);
    potCards.forEach((el, i) => {
      const from = rect(el);
      fly(el.outerHTML.replace(/style="[^"]*"/, ''), from, to, { dur: M.pay, delay: i * M.payStagger, arc: 40, rotate: i % 2 ? -10 : 10 });
      el.style.visibility = 'hidden';
      setTimeout(() => (ev.outcome === 'take' ? sfx.clink(i) : (i === 0 && sfx.buzz())), i * M.payStagger + M.pay * 0.75);
    });
    const tail = M.pay + (potCards.length - 1) * M.payStagger;
    setTimeout(() => {
      const takerColor = ev.outcome === 'alarm' ? '#FF6A50' : ev.taker === me ? 'var(--gold)' : 'var(--silver)';
      floatNum(fmt(haul), to, takerColor);
      if (ev.outcome === 'alarm') {
        const panel = ev.taker === me ? $('#you') : $('#rival');
        shake(panel, 7, 360);
        const f = document.createElement('div'); f.className = 'flash' + (ev.taker === me ? '' : ' top'); document.body.appendChild(f);
        anim(f, [{ opacity: 0 }, { opacity: 1, offset: .25 }, { opacity: 0 }], { duration: 600 }).then(() => f.remove());
        if (ev.taker === me) haptic('alarm');
      }
    }, tail * 0.8);
    await wait(tail);
  } else if (ev.outcome === 'shielded') {
    const loser = 1 - ev.winner;
    const slot = loser === me ? sM : sT;
    const sr = rect(slot);
    const sh = document.createElement('div'); sh.className = 'shield-fx'; sh.innerHTML = icon('shield', '');
    Object.assign(sh.style, { left: sr.left + sr.width / 2 - 35 + 'px', top: sr.top + sr.height / 2 - 35 + 'px' });
    document.body.appendChild(sh);
    sfx.block();
    anim(sh, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'scale(1.25)', opacity: 1, offset: .5 }, { transform: 'scale(1)', opacity: 1 }], { duration: 300, easing: M.easePunch });
    potCards.forEach((el, i) => {
      const from = rect(el);
      const to = { left: sr.left + sr.width / 2 - from.width * 0.3, top: sr.top + sr.height / 2 - from.height * 0.3, width: from.width * 0.6, height: from.height * 0.6 };
      fly(el.outerHTML.replace(/style="[^"]*"/, ''), from, to, { dur: M.pay * 0.7, delay: i * 60, fade: true, rotate: 30 });
      el.style.visibility = 'hidden';
    });
    await wait(M.pay);
    anim(sh, [{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).then(() => sh.remove());
  }
  // set stash + score for both sides right after the pay-out
  const finalStash = ev.nightEnd ? ev.nightEnd.stash : st.stash;
  const finalScores = ev.nightEnd ? ev.nightEnd.scores : st.scores;
  const paintSide = side => {
    const root = side === me ? $('#you') : $('#rival');
    renderStash(root, finalStash[side], false);
    root.querySelector('.sets').innerHTML = setsHTML(finalScores[side].colorCount, SET_BONUS);
    const k = side === me ? 0 : 1;
    countUp(root.querySelector('.score'), G.scoreShown[k] ?? 0, finalScores[side].total);
    G.scoreShown[k] = finalScores[side].total;
  };
  if (ev.outcome !== 'standoff' && !ev.stolen) { paintSide(me); paintSide(them); }

  // Thief: the stolen token visibly crosses the table
  if (ev.stolen) {
    const fromRoot = ev.stolen.from === me ? $('#you') : $('#rival');
    const toks = fromRoot.querySelectorAll('.tok');
    const fr = toks.length ? rect(toks[toks.length - 1]) : stashTarget(ev.stolen.from);
    const html = tokenHTML({ card: ev.stolen.card, mult: ev.stolen.mult });
    const to = stashTarget(ev.stolen.to);
    sfx.steal();
    banner('Stolen', ev.stolen.to === me ? 'me' : 'them', `${nm(ev.stolen.to)} ${ev.stolen.to === me ? 'steal' : 'steals'} ${lootLabel(ev.stolen.card)}`);
    await fly(html, { left: fr.left, top: fr.top, width: fr.width || 40, height: 26 }, { left: to.left, top: to.top, width: fr.width || 40, height: 26 }, { dur: M.steal, arc: 90, easing: M.ease, cls: 'steal' });
    paintSide(me); paintSide(them);
    if (ev.stolen.to === me) haptic('good');
  }
  // Echo comes back to its owner's hand
  if (ev.echoBack && ev.echoBack.length) {
    sfx.echo();
    await Promise.all(ev.echoBack.map(p => {
      const slot = p === me ? sM : sT;
      const c = slot.firstElementChild; if (!c) return null;
      addChip(slot, 'Back to hand', p === me ? '' : 'silver');
      const target = p === me ? rect($('#hand')) : rect($('#rival .chips'));
      const r = rect(c);
      const to = { left: target.left + target.width / 2 - r.width * 0.3, top: target.top + target.height / 2 - r.height * 0.3, width: r.width * 0.6, height: r.height * 0.6 };
      c.style.visibility = 'hidden';
      return fly(c.outerHTML, r, to, { dur: M.echo, arc: 30, fade: true, easing: M.ease });
    }));
  }

  // Beat 5: settle
  await wait(M.settle);
  const clearEls = [sM, sT, potWrap, $('#banner'), $('.pot-meta')];
  if (!R) await Promise.all([sM, sT, $('#banner')].map(el => anim(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 180 })));
  clearAnims(...clearEls, board);
  $$('.stamp', potWrap).forEach(s => s.remove());
  $('#banner').style.opacity = '';
  if (ev.nightEnd) {
    const k = st.nights.length - 1;
    if (ev.nightEnd.winner >= 0) sfx.nightEnd(ev.nightEnd.winner === me);
    void k;
  }
  delete app.dataset.busy;
  G.busy = false;
  G.disp = st;
  G.flags.flipIn = !ev.nightEnd;
  G.scoreShown = ev.nightEnd ? [null, null] : G.scoreShown;
  update();
}
function addChip(slot, text, cls) {
  const c = document.createElement('div');
  c.className = 'mod-chip ' + cls; c.textContent = text;
  slot.appendChild(c);
  if (!reduced()) anim(c, [{ transform: 'translateX(-50%) scale(.4)', opacity: 0 }, { transform: 'translateX(-50%) scale(1)', opacity: 1 }], { duration: M.mod, easing: M.easePunch });
}

// ---------- sheets ----------
function openSheet(el) {
  $('#sheetBack').hidden = false;
  el.hidden = false;
  if (!reduced()) anim(el, [{ translate: '0 60px', opacity: 0 }, { translate: '0 0', opacity: 1 }], { duration: M.sheet, easing: M.easeOut, fill: 'none' });
  else anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: 'none' });
}
function closeSheet(el) {
  el.hidden = true;
  $('#sheetBack').hidden = $$('.sheet').every(s => s.hidden);
}
$('#sheetBack').addEventListener('click', () => {
  if (!$('#nightSheet').hidden) return $('#nextNight') && $('#nextNight').click();
  ['#helpSheet', '#nameSheet'].forEach(s => closeSheet($(s)));
});
$('#helpBtn').addEventListener('click', () => openSheet($('#helpSheet')));

function buildHelp() {
  const legend = [['ruby', 'Ruby 1\u20135'], ['emerald', 'Emerald 1\u20135'], ['sapphire', 'Sapphire 1\u20135'], ['crown', 'Crown 6'], ['alarm', 'Alarm \u22122 to \u22124']]
    .map(([k, t]) => `<span>${gemSvg(k)}${t}</span>`).join('');
  $('#helpSheet').innerHTML = `
    <button class="icon-btn sheet-close" type="button" aria-label="Close" id="helpClose"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    <button class="btn ghost help-tour" type="button" id="helpTour">Play the tour</button>
    <h2>Rules</h2>
    <ol class="rules">
      <li>Each turn one loot card flips into the pot.</li>
      <li>You both lock a card in secret. Both flip together.</li>
      <li>Higher card takes the loot. A tie is a standoff: both cards are spent and the pot grows.</li>
      <li>Alarms are negative. When the pot is below zero, the lower card takes it.</li>
      <li>Three gems of one colour score +${SET_BONUS}. Most points wins the night. First to ${WINS_NEEDED} nights wins.</li>
    </ol>
    <h3>Loot</h3><div class="legend">${legend}</div>
    <h3>Tricks</h3>
    <div class="trick-list">${TRICK_IDS.map(id => `<div class="trick-row">${cardHTML(id, { size: 'chip' })}<p><strong>${TRICKS[id].name}</strong>${TRICKS[id].text}</p></div>`).join('')}</div>`;
  $('#helpClose').addEventListener('click', () => closeSheet($('#helpSheet')));
  $('#helpTour').addEventListener('click', () => { closeSheet($('#helpSheet')); startTour(); });
}

function showNightSheet(st, res, key) {
  if (G.sheetKey === key && G.sheetOpen) return;
  G.sheetKey = key; G.sheetOpen = true;
  closeTransient();
  const me = G.me, them = G.them;
  const win = res.winner === me ? 'me' : res.winner === them ? 'them' : 'none';
  const col = side => {
    const s = res.scores[side];
    const isMe = side === me;
    return `<div class="ns-col ${isMe ? 'me' : 'them'} ${res.winner === side ? 'win' : ''}">
      <div class="ns-name"><span>${isMe ? 'You' : escapeHTML(theirName())}</span><span class="pips">${Array.from({ length: WINS_NEEDED }, (_, k) => `<i class="${k < st.nightWins[side] ? 'on' : ''}"></i>`).join('')}</span></div>
      <div class="ns-stash">${sortStash(res.stash[side]).map(x => tokenHTML(x)).join('') || '<span class="hint">Nothing taken</span>'}</div>
      <div class="ns-rows"><span>Loot</span><b>${fmt(s.points)}</b><span>Sets</span><b>${s.bonus ? '+' + s.bonus : '0'}</b></div>
      <div class="ns-total" data-total="${s.total}">${s.total}</div></div>`;
  };
  const title = win === 'me' ? 'You win the night' : win === 'them' ? `${escapeHTML(theirName())} wins the night` : 'Even night';
  const el = $('#nightSheet');
  el.dataset.me = res.scores[me].total; el.dataset.them = res.scores[them].total; el.dataset.winner = win; el.dataset.night = res.night + 1;
  el.innerHTML = `<div class="ns-head"><p class="eyebrow">Night ${res.night + 1}</p><h2 class="ns-title ${win}">${title}</h2></div>
    <div class="ns-cols">${col(me)}${col(them)}</div>
    <button id="nextNight" class="btn primary wide" type="button">Next night</button>`;
  openSheet(el);
  if (win === 'me') haptic('good');
  if (!reduced()) $$('.ns-stash .tok', el).forEach((t, i) => anim(t, [{ transform: 'translateY(-14px) scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: 120 + i * 40, easing: M.easeOut }));
  $('#nextNight').addEventListener('click', () => {
    SS.set(`swipe:${G.room}:${G.seat}:sheet:${key}`, '1');
    closeSheet(el);
    G.sheetOpen = false;
    G.handKey = '';
    renderHand(G.disp, { deal: true });
    dealIn(G.disp);
    updateCanPick();
  }, { once: true });
  updateCanPick();
}
const escapeHTML = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- match end (the peak-end moment) ----------
function matchStats(st) {
  let best = null, steals = [0, 0], standoffs = 0;
  for (const ev of st.history) {
    if (ev.outcome === 'standoff') standoffs++;
    if (ev.stolen) steals[ev.stolen.to]++;
    if (ev.outcome === 'take') { const v = ev.potValue * ev.mult; if (!best || v > best.v) best = { v, who: ev.taker, night: ev.night }; }
  }
  return { best, steals, standoffs };
}
function showMatchEnd(st, gap) {
  const el = $('#matchEnd');
  const key = st ? st.seed : 'gap';
  G.sheetOpen = false;
  ['#nightSheet', '#helpSheet', '#nameSheet'].forEach(s => closeSheet($(s)));
  if (el.hidden || G.endKey !== key) {
    G.endKey = key;
    if (!st) {
      el.className = 'match-end lose'; el.dataset.winner = '';
      el.innerHTML = `<div class="me-dial"></div><h1 class="me-title">Rematch</h1><div class="me-actions"><p class="me-wait" id="meWait"></p>
        <button id="rematchBtn" class="btn primary" type="button">Rematch</button><button id="newTable" class="btn text" type="button">New table</button></div>`;
    } else {
      const me = G.me, them = G.them, win = st.matchWinner === me;
      const a = st.nightWins[me], b = st.nightWins[them];
      const stats = matchStats(st);
      const statBits = [];
      if (stats.best) statBits.push(`Biggest haul ${stats.best.v} by ${stats.best.who === me ? 'you' : escapeHTML(theirName())}`);
      statBits.push(`${stats.standoffs} standoff${stats.standoffs === 1 ? '' : 's'}`);
      if (stats.steals[0] + stats.steals[1]) statBits.push(`${stats.steals[me]}\u2013${stats.steals[them]} steals`);
      const last = st.nights[st.nights.length - 1];
      const haul = sortStash(last.stash[st.matchWinner]).filter(x => x.card.kind !== 'alarm');
      el.className = 'match-end ' + (win ? 'win' : 'lose');
      el.dataset.winner = win ? 'me' : 'them';
      el.innerHTML = `<div class="me-dial"></div>
        <p class="eyebrow" style="position:relative">${win ? 'Match won' : 'Match over'}</p>
        <h1 class="me-title">${win ? 'The vault is yours' : escapeHTML(theirName()) + ' got away'}</h1>
        <p class="me-sub">${win ? `You won ${a}\u2013${b}` : `${a}\u2013${b}. ${a > 0 ? 'Close one.' : 'Next one is yours.'}`}</p>
        <div class="me-board">
          <span class="who-g">You</span><span></span><span class="who-s">${escapeHTML(theirName())}</span>
          ${st.nights.map(n => `<b class="${n.winner === me ? 'w' : ''}" style="text-align:right">${n.scores[me].total}</b><span>Night ${n.night + 1}</span><b class="${n.winner === them ? 'ws' : ''}" style="text-align:left">${n.scores[them].total}</b>`).join('')}
        </div>
        <div class="me-haul">${haul.map(x => tokenHTML(x)).join('')}</div>
        <p class="me-stat">${statBits.join(' \u00b7 ')}</p>
        <div class="me-actions"><p class="me-wait" id="meWait"></p>
          <button id="rematchBtn" class="btn primary" type="button">Rematch</button>
          <button id="newTable" class="btn text" type="button">New table</button></div>`;
      if (!gap) celebrate(el, win);
    }
    el.hidden = false;
    $('#rematchBtn').addEventListener('click', () => {
      if (!G.sync.ready) return;
      const mm = G.sync.mine.match | 0, tm = G.sync.theirs.match | 0;
      G.sync.update({ match: Math.max(mm + 1, tm), picks: [] });
      sfx.lock(); haptic('lock');
    });
    $('#newTable').addEventListener('click', () => { history.replaceState(null, '', location.pathname); location.reload(); });
  }
  updateRematch();
}
function celebrate(el, win) {
  if (win) { sfx.fanfare(); haptic('good'); } else sfx.gracious();
  if (reduced()) { anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'none' }); return; }
  anim(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: 'none' });
  anim($('.me-dial', el), [{ transform: 'translate(-50%, -50%) rotate(-120deg) scale(.7)', opacity: 0 }, { transform: 'translate(-50%, -50%) rotate(0deg) scale(1)', opacity: .5 }], { duration: 1400, easing: M.easeOut });
  anim($('.me-title', el), [{ transform: 'scale(.6)', opacity: 0, backgroundPosition: '100% 0' }, { transform: 'scale(1.04)', opacity: 1, offset: .35 }, { transform: 'scale(1)', opacity: 1, backgroundPosition: '-60% 0' }], { duration: 1600, delay: 150, easing: M.easeOut });
  $$('.me-haul .tok', el).forEach((t, i) => anim(t, [{ transform: 'translateY(-60px) rotate(-20deg)', opacity: 0 }, { transform: 'translateY(4px)', opacity: 1, offset: .75 }, { transform: 'none', opacity: 1 }], { duration: 420, delay: 600 + i * 70, easing: M.easeOut }));
  $$('.me-board > *', el).forEach((t, i) => anim(t, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 400 + i * 40 }));
}
function updateRematch() {
  const btn = $('#rematchBtn'), w = $('#meWait');
  if (!btn) return;
  const mm = G.sync.mine.match | 0, tm = G.sync.theirs.match | 0;
  if (mm > tm) { btn.hidden = true; w.textContent = `Waiting for ${theirName()}\u2026`; }
  else { btn.hidden = false; w.textContent = tm > mm ? `${theirName()} wants a rematch` : ''; }
  $('#matchEnd').dataset.rematch = mm > tm ? 'waiting' : tm > mm ? 'asked' : 'none';
}
function hideMatchEnd() { const el = $('#matchEnd'); if (!el.hidden) { el.hidden = true; G.endKey = ''; } }

// ---------- guided practice round (rules taught by playing; state from tour.js) ----------
const TOUR_FLAG = 'swipe:tourDone';
const tourEl = $('#tour');
let tourOverlay = null;
$('#howBtn').addEventListener('click', () => startTour());
$('#learnBtn').addEventListener('click', () => startTour());
$('#offerTour').addEventListener('click', () => startTour());
$('#offerSkip').addEventListener('click', () => { LS.set(TOUR_FLAG, '1'); if (G) { G.hold = false; app.dataset.screen = 'invite'; schedule(); } });
$('#tourSkip').addEventListener('click', () => endTour('skip'));
$('#tourDone').addEventListener('click', () => endTour('done'));

function showOffer() { G.hold = true; app.dataset.screen = 'offer'; $('#offerTour').focus({ preventScroll: true }); }

function startTour() {
  if (G && G.tour) return;
  if (G && (G.busy || G.drag)) { setTimeout(startTour, 150); return; }
  unlock();
  const saved = G;
  const origin = !G ? 'landing' : G.hold ? 'offer' : G.shownTable ? 'table' : 'invite';
  if (saved) { closeTransient(); ['#helpSheet', '#nameSheet'].forEach(s => closeSheet($(s))); saved.sync.update({ tour: true }); }
  const name = saved ? myName() : (cleanName($('#nameInput').value) || defaultName());
  const sync = {
    mine: { v: 1, seq: 1, name, match: 0, picks: [] }, theirs: { v: 1, seq: 1, name: 'Nix', match: 0, picks: [] },
    ready: true, peerOnline: true, update(patch) { Object.assign(sync.mine, patch); sync.mine.seq++; schedule(); }, close() {},
  };
  G = {
    room: 'TOUR', seat: 1, me: 0, them: 1, t0: Date.now(), sync, status: { connected: true }, shownTable: true,
    disp: null, busy: false, pending: false, queued: false, flags: {}, sel: null, press: null, drag: null, handKey: '', sheetKey: '', sheetOpen: false,
    scoreShown: [null, null], overCache: null, endKey: '', lastEmote: 0, lastTauntAt: 0,
  };
  const T = G.tour = { saved, origin, block: true, only: null, hideDagger: true, dead: false, tap: null };
  T.allows = id => !T.only || T.only === id;
  app.dataset.screen = 'table'; app.dataset.tour = '1';
  tourEl.hidden = false; $('#tourEnd').hidden = true; delete tourEl.dataset.outcome;
  $('#tourDone').textContent = { landing: 'Start a game', invite: 'Back to your table', offer: 'Go to the table', table: 'Back to the game' }[origin];
  tourOverlay = createOverlay(tourEl, { reduced, onTap: () => T.tap && T.tap() });
  schedule();
  tourScript(T).catch(e => { if (!T.dead) console.error(e); });
}

async function tourScript(T) {
  const until = pred => new Promise((res, rej) => {
    const id = setInterval(() => { if (T.dead) { clearInterval(id); rej(new Error('tour ended')); } else if (pred()) { clearInterval(id); res(); } }, 50);
  });
  const settled = g => until(() => G.disp && G.disp.g === g && !G.busy && !G.pending && !G.drag);
  const say = (step, sels, msg, mode = 'act') => {
    tourOverlay.dots(step);
    T.block = mode !== 'act'; updateCanPick();
    tourOverlay.show(sels.map(s => (typeof s === 'string' ? $(s) : s)), msg, mode);
    if (mode !== 'tap') return null;
    return new Promise(res => { T.tap = () => { T.tap = null; sfx.select(); res(); }; });
  };
  const play = async (g, delay) => {                 // wait for the player's lock, then the bot answers it
    await until(() => G.sync.mine.picks.length > g && !G.busy);
    T.block = true; updateCanPick();
    await wait(delay);
    await until(() => !G.busy);
    tourOverlay.clear();
    G.sync.theirs.picks.push(tourBotCard(G.disp, G.sync.mine.picks));
    G.sync.theirs.seq++; schedule();
    await settled(g + 1);
    return G.disp;
  };
  const out = k => { tourEl.dataset.outcome = k; };
  await settled(0); await wait(reduced() ? 300 : 1100);
  await say(1, ['.pot-wrap'], 'Win this loot.', 'tap');
  say(1, ['#hand'], 'Tap a card. Tap again to lock.');
  await until(() => G.sync.mine.picks.length > 0 && !G.busy);
  say(2, ['#slotThem', '#slotMe'], 'Both flip together. Higher card wins.', 'none');
  await play(0, 1700);
  out('win');
  await say(2, ['#you .stash', '#you .score'], 'You took it. Loot is points.', 'tap');
  await say(3, ['#hand'], 'Played cards are gone.', 'tap');
  await say(3, ['#rival .chips'], 'You can see what they have left.', 'tap');
  say(3, ['#hand'], 'Play another card.');
  await play(1, 500);
  out('loss');
  await say(3, ['#rival .stash', '#rival .score'], 'Their card was higher. They took it.', 'tap');
  say(4, ['.pot-wrap', '#hand'], 'Alarm! Lower card takes it.');
  let st = await play(2, 500);
  const took = st.last.taker === G.me;
  out(took ? 'alarm-me' : 'alarm-them');
  const side = took ? '#you' : '#rival';
  await say(4, [side + ' .stash', side + ' .score'], took ? 'Ouch, the low card takes it.' : 'Escaped. They took it.', 'tap');
  say(5, ['.pot-wrap', '#hand'], 'Play any card.');
  await play(3, 500);
  out('standoff');
  await say(5, ['.pot-wrap'], 'Tie! Both cards spent. Pot grows.', 'tap');
  say(5, ['.pot-wrap', '#hand'], 'Win the bigger pot.');
  await play(4, 500);
  out('set');
  await say(6, ['#you .sets', '#you .stash'], '3 of a colour = +5.', 'tap');
  tourOverlay.clear();
  await dealTrick(T);
  T.only = 'dagger';
  say(7, ['#hand .hand-card[data-card="dagger"]'], 'Tricks bend the rules. Read the card.');
  st = await play(5, 600);
  T.only = null;
  out(st.last.winner === G.me ? 'trick' : 'trick-lost');
  await say(7, ['#you .stash', '#you .score'], 'Dagger beats 8 and up.', 'tap');
  tourFinale(T, st);
}

function dealTrick(T) {
  T.hideDagger = false;
  const el = $('#hand .hand-card[data-card="dagger"]');
  if (!el) return wait(0);
  el.style.visibility = '';
  el.classList.add('new-trick'); sfx.trickIn(); haptic('select');
  setTimeout(() => el.classList.remove('new-trick'), 2400);
  const inner = el.firstElementChild;
  if (reduced()) { anim(inner, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 }); return wait(300); }
  const d = rect($('#deck')), r = rect(el);
  anim(inner, [{ transform: 'translate(' + (d.left - r.left) + 'px, ' + (d.top - r.top) + 'px) scale(.4) rotate(-14deg)', opacity: 0 }, { transform: 'translateY(-26px) scale(1.25)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: M.deal * 1.6, easing: M.easeOut });
  return wait(M.deal * 1.6 + 150);
}

function tourFinale(T, st) {
  tourOverlay.dots(8);
  T.block = true; updateCanPick();
  tourOverlay.show([], '', 'none');
  const end = $('#tourEnd');
  $('#tourScore').textContent = 'Practice score ' + st.scores[G.me].total + '. You\u2019re ready.';
  end.hidden = false;
  tourEl.dataset.outcome = 'end';
  sfx.fanfare(); haptic('good');
  const pips = $$('.te-pips i', end); pips.forEach(i => i.classList.remove('on'));
  if (reduced()) anim(end, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'none' });
  else {
    anim(end, [{ opacity: 0, transform: 'translate(-50%, -46%) scale(.92)' }, { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }], { duration: 420, easing: M.easePunch, fill: 'none' });
    anim($('.te-title', end), [{ backgroundPosition: '100% 0' }, { backgroundPosition: '-60% 0' }], { duration: 1600, delay: 200, easing: M.easeOut, fill: 'none' });
  }
  pips.forEach((i, k) => setTimeout(() => { i.classList.add('on'); sfx.clink(k); }, 450 + k * 300));
  setTimeout(() => $('#tourDone').focus({ preventScroll: true }), 200);
}

function endTour(how) {
  const T = G && G.tour;
  if (!T || T.ending) return;
  T.ending = true; T.dead = true;
  LS.set(TOUR_FLAG, '1');
  const go = () => {
    if (G.busy || G.drag) { setTimeout(go, 100); return; }
    tourOverlay.destroy(); tourOverlay = null;
    tourEl.hidden = true; delete app.dataset.tour; delete tourEl.dataset.outcome;
    $('#inspect').hidden = true;
    G = T.saved;
    if (!G) { showLanding(); if (how === 'done') $('#createBtn').click(); return; }
    G.sync.update({ tour: false });
    G.hold = false;
    G.disp = null; G.handKey = ''; G.scoreShown = [null, null]; G.flags = {}; G.sel = null;
    $('#slotMe').dataset.k = ''; $('#slotThem').dataset.k = '';
    app.dataset.screen = G.shownTable ? 'table' : 'invite';
    schedule();
  };
  go();
}

// ---------- boot ----------
const p = parseHash();
if (p) {
  const firstVisit = p.seat === 2 && !LS.get(TOUR_FLAG) && !LS.get('swipe:' + p.room + ':2');
  startGame(p.room, p.seat);
  if (firstVisit) showOffer();
} else showLanding();

