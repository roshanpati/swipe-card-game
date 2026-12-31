// Live two-seat test over the real public brokers. Run: node test/net.live.mjs
// 1) plays a full match through net.js and checks both seats derive the same final state
// 2) seat 2 reloads mid-match with empty storage and must recover its own picks from the broker
// 3) seat 1 only reaches broker A, seat 2 only broker B? (not possible: no shared broker) — instead
//    one broker URL is bogus for both seats, the game must still run on the other one.
import mqtt from 'mqtt';
import { createSync, newRoomCode, BROKERS } from '../net.js';
import { computeState } from '../engine.js';

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 15000, label = '') {
  const t0 = Date.now();
  while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout ' + label); await wait(50); }
}

async function playMatch(brokers, label) {
  const room = 'TEST' + newRoomCode(6);
  const seed = room + ':0';
  const s1 = createSync({ mqtt, room, seat: 1, storage: mem(), brokers });
  let store2 = mem();
  let s2 = createSync({ mqtt, room, seat: 2, storage: store2, brokers });
  await until(() => s1.ready && s2.ready, 15000, 'ready');
  s1.update({ name: 'Ana' }); s2.update({ name: 'Ben' });
  await until(() => s1.theirs.name === 'Ben' && s2.theirs.name === 'Ana', 15000, 'names');
  const t0 = Date.now();
  let turns = 0, reloaded = false, lat = [];
  for (;;) {
    const st = computeState(seed, s1.mine.picks, s1.theirs.picks);
    if (st.phase === 'matchOver') break;
    const a = st.hands[0][Math.floor(Math.random() * st.hands[0].length)];
    const b = st.hands[1][Math.floor(Math.random() * st.hands[1].length)];
    const ts = Date.now();
    s1.update({ picks: [...s1.mine.picks, a] });
    s2.update({ picks: [...s2.mine.picks, b] });
    const n = s1.mine.picks.length;
    await until(() => s1.theirs.picks.length === n && s2.theirs.picks.length === n, 15000, 'turn ' + n).catch(e => { console.log('DEBUG', JSON.stringify({ s1m: [s1.mine.seq, s1.mine.picks.length], s1t: [s1.theirs.seq, s1.theirs.picks.length], s2m: [s2.mine.seq, s2.mine.picks.length], s2t: [s2.theirs.seq, s2.theirs.picks.length] })); throw e; });
    lat.push(Date.now() - ts);
    turns++;
    if (turns === 6 && !reloaded) {
      // seat 2 "reloads" on a fresh device: empty storage, must adopt its retained doc
      s2.close(); reloaded = true;
      s2 = createSync({ mqtt, room, seat: 2, storage: mem(), brokers });
      await until(() => s2.ready && s2.mine.picks.length === n, 15000, 'recover');
    }
  }
  const f1 = computeState(seed, s1.mine.picks, s1.theirs.picks);
  const f2 = computeState(seed, s2.theirs.picks, s2.mine.picks);
  const same = JSON.stringify(f1) === JSON.stringify(f2);
  lat.sort((x, y) => x - y);
  console.log(`[${label}] room=${room} turns=${turns} winner=seat${f1.matchWinner + 1} nights=${f1.nights.length} sameState=${same} ` +
    `sync median=${lat[Math.floor(lat.length / 2)]}ms p90=${lat[Math.floor(lat.length * 0.9)]}ms total=${((Date.now() - t0) / 1000).toFixed(1)}s recovered=${reloaded}`);
  s1.close(); s2.close();
  if (!same) throw new Error('state mismatch');
}

await playMatch(BROKERS, 'both brokers');
await playMatch(['wss://broken.invalid:8084/mqtt', BROKERS[1]], 'one broker dead (hivemq only)');
await playMatch([BROKERS[0], 'wss://broken.invalid:8884/mqtt'], 'one broker dead (emqx only)');
console.log('ALL OK');
process.exit(0);
