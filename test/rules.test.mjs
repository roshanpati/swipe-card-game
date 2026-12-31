// Literal rule examples. Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { contest, scoreStash, computeState, nightLoot, trickPlan, TRICKS } from '../engine.js';

test('face-offs', () => {
  assert.equal(contest('7', '3'), 0);
  assert.equal(contest('3', '7'), 1);
  assert.equal(contest('7', '7'), -1);
  assert.equal(contest('dagger', '10'), 0);   // Dagger beats 8 and up
  assert.equal(contest('dagger', 'boss'), 0);
  assert.equal(contest('dagger', '7'), 1);    // ...but is only a 1 otherwise
  assert.equal(contest('mirror', 'boss'), 0); // Mirror copies and wins the tie
  assert.equal(contest('3', 'mirror'), 1);
  assert.equal(contest('mirror', 'mirror'), -1);
  assert.equal(contest('thief', '1'), 1);
  assert.equal(contest('boss', '10'), 0);
});

test('scoring: points, set bonus, doubled loot', () => {
  const g = (color, value, mult = 1) => ({ card: { kind: 'gem', color, value }, mult });
  const s = scoreStash([g('ruby', 1), g('ruby', 2), g('ruby', 3, 2), g('emerald', 5), { card: { kind: 'alarm', value: -3 }, mult: 1 }]);
  assert.equal(s.points, 1 + 2 + 6 + 5 - 3);
  assert.equal(s.bonus, 5);
  assert.deepEqual(s.sets, ['ruby']);
  assert.equal(s.alarms, 1);
});

// Helper: find a seed whose first loot cards match a predicate, then play scripted turns.
function seedWhere(pred) {
  for (let i = 0; i < 5000; i++) { const s = 'T' + i; if (pred(nightLoot(s, 0), trickPlan(s)[0])) return s; }
  throw new Error('no seed');
}

test('winner takes positive loot; tie leaves it in the pot', () => {
  const seed = seedWhere(l => l[0].value > 0 && l[1].value > 0);
  const loot = nightLoot(seed, 0);
  let st = computeState(seed, ['5'], ['5']);
  assert.equal(st.last.outcome, 'standoff');
  assert.equal(st.pot.length, 2);                       // first loot + newly flipped
  st = computeState(seed, ['5', '9'], ['5', '2']);
  assert.equal(st.last.taker, 0);
  assert.deepEqual(st.stash[0].map(s => s.card.id), [loot[0].id, loot[1].id]);
  assert.equal(st.hands[0].includes('5') || st.hands[0].includes('9'), false);
});

test('loser takes an alarm; Shield blocks it', () => {
  const seed = seedWhere((l, t) => l[0].kind === 'alarm' && t.includes('shield'));
  let st = computeState(seed, ['9'], ['2']);
  assert.equal(st.last.outcome, 'alarm');
  assert.equal(st.last.taker, 1);
  assert.equal(st.scores[1].points, nightLoot(seed, 0)[0].value);
  st = computeState(seed, ['9'], ['shield']);           // Shield is 6, loses to 9, alarm gone
  assert.equal(st.last.outcome, 'shielded');
  assert.equal(st.stash[1].length, 0);
});

test('Double doubles the pot; Echo comes back unless it wins', () => {
  const seed = seedWhere((l, t) => l[0].value > 0 && t.includes('double') && t.includes('echo'));
  const v = nightLoot(seed, 0)[0].value;
  let st = computeState(seed, ['double'], ['echo']);    // 5 beats 4
  assert.equal(st.scores[0].points, v * 2);
  assert.ok(st.hands[1].includes('echo'));               // Echo lost, so it returns
  assert.ok(!st.hands[0].includes('double'));
  st = computeState(seed, ['3'], ['echo']);              // Echo wins, so it is spent
  assert.ok(!st.hands[1].includes('echo'));
});

// Play night 1 out with crew cards so night 2 (which holds a harder trick) starts.
function throughNight1(seed) {
  const a = ['1','2','3','4','5','6','7','8','9','10'], b = ['10','1','2','3','4','5','6','7','8','9'];
  const t = trickPlan(seed)[0];
  return [[...a, t[0]], [...b, t[0]]];
}

test('Thief steals the best loot after losing', () => {
  const seed = (() => { for (let i = 0; i < 5000; i++) { const s = 'S' + i;
    if (trickPlan(s)[1].includes('thief') && nightLoot(s, 1)[0].value >= 3 && nightLoot(s, 1)[1].value >= 0) return s; } })();
  const [a, b] = throughNight1(seed);
  const st0 = computeState(seed, a, b);
  assert.equal(st0.night, 1);
  const v0 = nightLoot(seed, 1)[0].value;
  // turn 1: seat 1 wins loot 0 with a 10. turn 2: seat 2 plays Thief and loses, stealing the best loot.
  const st = computeState(seed, [...a, '10', '9'], [...b, '1', 'thief']);
  assert.ok(st.last.stolen, 'expected a steal');
  assert.equal(st.last.stolen.to, 1);
  const best = Math.max(v0, Math.max(0, nightLoot(seed, 1)[1].value));
  assert.equal(st.last.stolen.card.value, best);
});

test('Spy: the other seat is flagged for the next turn', () => {
  const seed = (() => { for (let i = 0; i < 5000; i++) { const s = 'P' + i; if (trickPlan(s)[1].includes('spy')) return s; } })();
  const [a, b] = throughNight1(seed);
  const st = computeState(seed, [...a, 'spy'], [...b, '7']);
  assert.equal(st.spyFor, 0);
  const st2 = computeState(seed, [...a, 'spy', '2'], [...b, '7', '3']);
  assert.equal(st2.spyFor, -1);                          // lasts one turn only
});
