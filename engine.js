// SWIPE — pure, deterministic rules engine.
// The whole match is derived from: seed string + each player's flat list of picks.
// No randomness outside the seeded generator, so both phones compute the same state.

export const NIGHT_TURNS = 11;      // loot cards per night
export const WINS_NEEDED = 2;       // first to win 2 nights wins the match
export const SET_SIZE = 3;          // 3 gems of one colour ...
export const SET_BONUS = 5;         // ... score +5

export const COLORS = ['ruby', 'emerald', 'sapphire'];

export const TRICKS = {
  boss:   { id: 'boss',   name: 'Boss',   value: 13,   tier: 'A', text: 'Worth 13.' },
  double: { id: 'double', name: 'Double', value: 5,    tier: 'A', text: 'Worth 5. Doubles the pot.' },
  shield: { id: 'shield', name: 'Shield', value: 6,    tier: 'A', text: 'Worth 6. Alarms can’t touch you.' },
  echo:   { id: 'echo',   name: 'Echo',   value: 4,    tier: 'A', text: 'Worth 4. Comes back unless it wins.' },
  dagger: { id: 'dagger', name: 'Dagger', value: 1,    tier: 'B', text: 'Worth 1. Beats 8 and up.' },
  mirror: { id: 'mirror', name: 'Mirror', value: null, tier: 'B', text: 'Copies their card. Wins ties.' },
  spy:    { id: 'spy',    name: 'Spy',    value: 3,    tier: 'B', text: 'Worth 3. Next turn, see their card first.' },
  thief:  { id: 'thief',  name: 'Thief',  value: 0,    tier: 'B', text: 'Worth 0. If you lose, steal their best loot.' },
};
export const TRICK_IDS = Object.keys(TRICKS);

export const RULES_SHORT = 'Higher card wins. Winner takes loot. Loser takes alarms. Ties grow the pot.';

// ---------- seeded random ----------
function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}
export function rng(seedStr) {
  let a = hashSeed(seedStr)();
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- cards ----------
export function lootPool() {
  const gems = [];
  for (const color of COLORS) for (let v = 1; v <= 5; v++) gems.push({ id: color[0] + v, kind: 'gem', color, value: v });
  const crown = { id: 'crown', kind: 'crown', color: null, value: 6 };
  const alarms = [2, 3, 4].map(v => ({ id: 'a' + v, kind: 'alarm', color: null, value: -v }));
  return { gems, crown, alarms };
}

/** Card value as printed; Mirror has none (it copies). */
export function cardBase(cardId) {
  if (TRICKS[cardId]) return TRICKS[cardId].value;
  return Number(cardId);
}
export function isTrick(cardId) { return !!TRICKS[cardId]; }

// ---------- match plan ----------
/** Trick pairs per night: night 1 easy tricks only, harder ones arrive later. */
export function trickPlan(seed, nights = 8) {
  const rand = rng(seed + ':tricks');
  const A = shuffle(TRICK_IDS.filter(t => TRICKS[t].tier === 'A'), rand);
  const B = shuffle(TRICK_IDS.filter(t => TRICKS[t].tier === 'B'), rand);
  const plan = [[A[0], A[1]], [A[2], B[0]], [B[1], B[2]], [A[3], B[3]]];
  while (plan.length < nights) {
    const prev = plan[plan.length - 1];
    const pick = shuffle(TRICK_IDS.filter(t => !prev.includes(t)), rand).slice(0, 2);
    plan.push(pick);
  }
  return plan;
}

/** The 11 loot cards of one night, in flip order. */
export function nightLoot(seed, night) {
  const rand = rng(seed + ':loot:' + night);
  const { gems, crown, alarms } = lootPool();
  const treasure = shuffle([...gems, crown], rand).slice(0, NIGHT_TURNS - 2);
  const alarm2 = shuffle(alarms, rand).slice(0, 2);
  return shuffle([...treasure, ...alarm2], rand);
}

export function startingHand(tricks) {
  return ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', ...tricks];
}

// ---------- one turn ----------
/** Effective number a card shows against the other card. */
export function effectiveValue(card, other) {
  if (card === 'mirror') return other === 'mirror' ? 0 : cardBase(other);
  return cardBase(card);
}

/** Who wins the face-off: 0 = first card, 1 = second card, -1 = tie. */
export function contest(a, b) {
  if (a === 'mirror' && b === 'mirror') return -1;
  if (a === 'mirror') return 0;
  if (b === 'mirror') return 1;
  const va = cardBase(a), vb = cardBase(b);
  if (a === 'dagger' && b !== 'dagger' && vb >= 8) return 0;
  if (b === 'dagger' && a !== 'dagger' && va >= 8) return 1;
  if (va > vb) return 0;
  if (vb > va) return 1;
  return -1;
}

export function potValue(pot) { return pot.reduce((s, c) => s + c.value, 0); }

function bestLootIndex(stash) {
  let best = -1, bestScore = 0;
  stash.forEach((s, i) => {
    const v = s.card.value * s.mult;
    if (v > 0 && v >= bestScore) { best = i; bestScore = v; }
  });
  return best;
}

// ---------- scoring ----------
export function scoreStash(stash) {
  let points = 0, alarms = 0;
  const colorCount = { ruby: 0, emerald: 0, sapphire: 0 };
  for (const s of stash) {
    points += s.card.value * s.mult;
    if (s.card.kind === 'alarm') alarms++;
    if (s.card.kind === 'gem') colorCount[s.card.color]++;
  }
  const sets = COLORS.filter(c => colorCount[c] >= SET_SIZE);
  const bonus = sets.length * SET_BONUS;
  return { total: points + bonus, points, bonus, sets, colorCount, alarms };
}

// ---------- whole match ----------
/**
 * Derive the full match state.
 * @param {string} seed      room code + match number, same on both phones
 * @param {string[]} picksA  seat 1's picks, one card id per turn, whole match, in order
 * @param {string[]} picksB  seat 2's picks
 * @returns state (see README in this file's bottom comment)
 */
export function computeState(seed, picksA = [], picksB = []) {
  const plan = trickPlan(seed);
  const turnsPlayed = Math.min(picksA.length, picksB.length);
  const picks = [picksA, picksB];

  const nights = [];          // finished nights: {tricks, scores:[s,s], winner}
  const history = [];         // every resolved turn
  const nightWins = [0, 0];
  let night = 0, turn = 0;
  let tricks = plan[0];
  let loot = nightLoot(seed, 0);
  let hands = [startingHand(tricks), startingHand(tricks)];
  let stash = [[], []];
  let pot = [];
  let spyFor = -1;            // seat that sees the other's locked card this turn
  let matchWinner = -1;
  let g = 0;

  const startNight = () => {
    tricks = plan[night] || plan[plan.length - 1];
    loot = nightLoot(seed, night);
    hands = [startingHand(tricks), startingHand(tricks)];
    stash = [[], []];
    pot = [];
    spyFor = -1;
    turn = 0;
  };

  for (g = 0; g < turnsPlayed && matchWinner < 0; g++) {
    // reveal next loot onto the pot
    const flipped = loot[turn];
    pot.push(flipped);

    // read and sanitise both picks
    const card = [0, 1].map(p => {
      const c = String(picks[p][g]);
      return hands[p].includes(c) ? c : hands[p][0];
    });

    const pv = potValue(pot);
    const negative = pv < 0;
    const mult = (card[0] === 'double' ? 2 : 1) * (card[1] === 'double' ? 2 : 1);
    const w = contest(card[0], card[1]);
    const ev = {
      night, turn, g, cards: card.slice(),
      values: [effectiveValue(card[0], card[1]), effectiveValue(card[1], card[0])],
      pot: pot.slice(), potValue: pv, negative, mult,
      winner: w, taker: -1, outcome: '', stolen: null, spyNext: -1,
    };

    if (w === -1) {
      ev.outcome = 'standoff';                       // pot stays and grows
    } else {
      const l = 1 - w;
      let taker = negative ? l : w;
      if (negative && card[l] === 'shield') { ev.outcome = 'shielded'; taker = -1; }
      else ev.outcome = negative ? 'alarm' : 'take';
      if (taker >= 0) {
        for (const c of pot) stash[taker].push({ card: c, mult, night, turn });
        ev.taker = taker;
      }
      pot = [];
      if (card[l] === 'thief') {
        const i = bestLootIndex(stash[w]);
        if (i >= 0) {
          const [item] = stash[w].splice(i, 1);
          stash[l].push(item);
          ev.stolen = { from: w, to: l, card: item.card, mult: item.mult };
        }
      }
    }

    // spend cards (Echo returns unless it won)
    for (const p of [0, 1]) {
      if (card[p] === 'echo' && w !== p) { ev.echoBack = (ev.echoBack || []).concat(p); continue; }
      hands[p] = hands[p].filter(c => c !== card[p]);
    }
    // Spy for next turn
    const spyA = card[0] === 'spy', spyB = card[1] === 'spy';
    spyFor = spyA && !spyB ? 0 : spyB && !spyA ? 1 : -1;
    ev.spyNext = spyFor;

    turn++;
    if (turn >= NIGHT_TURNS) {
      ev.discarded = pot.slice();                    // leftover standoff pot is lost
      pot = [];
      const s = [scoreStash(stash[0]), scoreStash(stash[1])];
      let nw = -1;
      if (s[0].total !== s[1].total) nw = s[0].total > s[1].total ? 0 : 1;
      else if (s[0].alarms !== s[1].alarms) nw = s[0].alarms < s[1].alarms ? 0 : 1;
      if (nw >= 0) nightWins[nw]++;
      const done = { night, tricks: tricks.slice(), scores: s, stash: [stash[0].slice(), stash[1].slice()], winner: nw };
      nights.push(done);
      ev.nightEnd = done;
      history.push(ev);
      if (nightWins[0] >= WINS_NEEDED || nightWins[1] >= WINS_NEEDED) {
        matchWinner = nightWins[0] >= WINS_NEEDED ? 0 : 1;
      } else {
        night++;
        startNight();
      }
      continue;
    }
    history.push(ev);
  }

  const over = matchWinner >= 0;
  return {
    seed,
    phase: over ? 'matchOver' : 'pick',
    g: Math.min(turnsPlayed, g),       // global turn index waiting for picks
    night, turn,                        // current night (0-based) and turn in night (0..10)
    tricks,                             // the two tricks in both hands this night
    plan,
    lootNow: over ? null : loot[turn],  // the card being fought over this turn (already on the pot)
    pot: over ? [] : [...pot, loot[turn]],
    lootLeft: over ? 0 : NIGHT_TURNS - turn - 1,
    hands,
    stash,
    scores: [scoreStash(stash[0]), scoreStash(stash[1])],
    nightWins,
    nights,
    history,
    last: history[history.length - 1] || null,
    spyFor,
    matchWinner,
    // whether each seat has already locked a card for the current turn
    locked: [picksA.length > turnsPlayed, picksB.length > turnsPlayed],
  };
}

/** Cards a seat may play right now. */
export function playable(state, seat) {
  return state.phase === 'pick' ? state.hands[seat] : [];
}

/*
State notes for the UI:
- `pot` already includes `lootNow` (the newly flipped card). If `potValue(pot) < 0`, the LOWER card takes it.
- `last` is the most recent resolved turn: cards, values, winner (0/1/-1 tie), taker, outcome
  ('take' | 'alarm' | 'shielded' | 'standoff'), stolen, mult, nightEnd (when that turn closed a night).
- After a night ends, the state already shows the next night (turn 0). Use `last.nightEnd` to show the night result.
- A seat with `locked[seat] === true` has picked for the current turn; its card is picks[seat][state.g].
- `spyFor === seat` means that seat may see the opponent's locked card this turn.
*/
