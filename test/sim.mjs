// Bot simulation + invariant checks for the rules engine.
// Run: node test/sim.mjs [matches]
import { computeState, potValue, cardBase, TRICK_IDS, NIGHT_TURNS } from '../engine.js';

const N = Number(process.argv[2] || 3000);
let seedCounter = 0;
const rand = (() => { let s = 12345; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; })();

// Simple heuristic bot: spends cards in proportion to what the pot is worth.
function botPick(state, seat, style, P) {
  const hand = state.hands[seat];
  if (style === 'random') return hand[Math.floor(rand() * hand.length)];
  const pv = potValue(state.pot);
  const crew = hand.filter(c => !isNaN(Number(c))).sort((a, b) => a - b);
  const tricks = hand.filter(c => isNaN(Number(c)));
  const opp = 1 - seat;
  const oppBest = Math.max(0, ...state.stash[opp].map(s => s.card.value * s.mult));
  // trick use
  for (const t of tricks) {
    if (rand() > P.trickRate) continue;
    if (t === 'mirror' && pv >= P.big) return t;
    if (t === 'boss' && pv >= P.big) return t;
    if (t === 'double' && pv >= P.big - 2) return t;
    if (t === 'shield' && pv <= -P.alarm) return t;
    if (t === 'thief' && oppBest >= 4 && pv <= 2) return t;
    if (t === 'spy' && pv <= 2 && pv >= 0) return t;
    if (t === 'dagger' && pv >= P.big - 1) return t;
    if (t === 'echo' && pv >= 1 && pv <= 4) return t;
  }
  if (crew.length === 0) return hand[0];
  if (pv < 0) {
    // alarm: dump a low card, or escape with a high one if it is a big alarm
    if (pv <= -P.alarm && rand() < 0.5) return crew[crew.length - 1 - Math.floor(rand() * Math.min(3, crew.length))];
    return crew[0];
  }
  const frac = Math.min(1, pv / P.scale) * 0.7 + rand() * P.noise;
  return crew[Math.min(crew.length - 1, Math.floor(frac * crew.length))];
}

const stats = { matches: 0, nights: 0, nightDraws: 0, standoffs: 0, turns: 0, margins: [], scores: [],
  trickPlays: Object.fromEntries(TRICK_IDS.map(t => [t, { n: 0, won: 0 }])), steals: 0, shielded: 0, wins: [0, 0],
  nightsPerMatch: {} };
let errors = 0;

for (let m = 0; m < N; m++) {
  const seed = 'SIM' + (seedCounter++);
  const styles = m % 4 === 0 ? ['smart', 'random'] : ['smart', 'smart'];
  const persona = () => ({ trickRate: 0.5 + rand() * 0.5, big: 4 + Math.floor(rand() * 5), alarm: 2 + Math.floor(rand() * 3), scale: 5 + rand() * 6, noise: 0.25 + rand() * 0.45 });
  const P = [persona(), persona()];
  const pa = [], pb = [];
  let st = computeState(seed, pa, pb);
  let guard = 0;
  while (st.phase === 'pick' && guard++ < 200) {
    // invariants
    if (st.hands[0].length < NIGHT_TURNS - st.turn) { console.error('hand too small', seed, st.turn); errors++; break; }
    pa.push(botPick(st, 0, styles[0], P[0]));
    pb.push(botPick(st, 1, styles[1], P[1]));
    const next = computeState(seed, pa, pb);
    // determinism check
    const again = computeState(seed, pa.slice(), pb.slice());
    if (JSON.stringify(next) !== JSON.stringify(again)) { console.error('non-deterministic', seed); errors++; }
    st = next;
    const ev = st.last;
    stats.turns++;
    if (ev.outcome === 'standoff') stats.standoffs++;
    if (ev.outcome === 'shielded') stats.shielded++;
    if (ev.stolen) stats.steals++;
    ev.cards.forEach((c, p) => {
      if (stats.trickPlays[c]) { stats.trickPlays[c].n++; if (ev.winner === p) stats.trickPlays[c].won++; }
    });
    if (ev.nightEnd) {
      stats.nights++;
      if (ev.nightEnd.winner < 0) stats.nightDraws++;
      const [a, b] = ev.nightEnd.scores.map(s => s.total);
      stats.margins.push(Math.abs(a - b)); stats.scores.push(a, b);
    }
  }
  if (st.phase !== 'matchOver') { console.error('match did not end', seed); errors++; continue; }
  if (styles[1] === 'smart') stats.wins[st.matchWinner]++;
  stats.matches++;
  const n = st.nights.length; stats.nightsPerMatch[n] = (stats.nightsPerMatch[n] || 0) + 1;
}

const pct = (a, b) => (100 * a / b).toFixed(1) + '%';
const med = arr => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
console.log(`matches n=${stats.matches}, nights n=${stats.nights}, turns n=${stats.turns}, errors=${errors}`);
console.log(`night draws ${stats.nightDraws} (${pct(stats.nightDraws, stats.nights)}), standoffs ${pct(stats.standoffs, stats.turns)} of turns, shielded ${stats.shielded}, steals ${stats.steals}`);
console.log(`night score median ${med(stats.scores)}, margin median ${med(stats.margins)}, margin<=5: ${pct(stats.margins.filter(x => x <= 5).length, stats.margins.length)}`);
console.log('nights per match', stats.nightsPerMatch);
console.log('smart-vs-smart seat wins', stats.wins);
for (const [t, v] of Object.entries(stats.trickPlays)) console.log(`  ${t.padEnd(7)} played n=${v.n} won ${pct(v.won, v.n)}`);
if (errors) process.exit(1);
