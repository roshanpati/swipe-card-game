// SWIPE — two-phone sync over public MQTT brokers (no server of our own).
//
// Each seat owns one doc and is the only writer of it:
//   { v, seq, name, match, picks: [...], emote: {id, n, at} }
// The game state is computed from both docs by engine.computeState, so writes never conflict.
//
// Transport: one room topic  swipe-cards-v1/<room>/m  carrying small JSON messages:
//   {t:'doc',   seat, doc}        a seat's doc (sent by its owner, or by the peer as a backup copy)
//   {t:'hello', seat, id}         "I just (re)connected": the peer answers with both docs it holds
//   {t:'ping',  seat, seq, seen}  heartbeat every 6 s: own doc seq + newest peer seq we hold;
//                                 a gap on either side triggers a resend, so a lost message heals itself
//   {t:'bye',   seat}             leaving (also the MQTT last will)
// Plus a retained copy per seat at swipe-cards-v1/<room>/p<seat> for brokers that keep retained messages.
// We publish to two brokers at once and keep the highest `seq` per seat, so one broker going down does
// not stop the game, and duplicate deliveries are harmless.
// Each phone is the other's backup: a phone that reloads with empty storage gets its own doc back
// from the peer's hello answer (measured 2026-12-31: broker.emqx.io drops retained messages,
// broker.hivemq.com delivers them ~4.5 s late, so retained alone is not enough).

export const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
export const NS = 'swipe-cards-v1';
const PING_MS = 6000;
const PEER_TIMEOUT_MS = 25000;
const READY_WAIT_MS = 2500;

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newRoomCode(len = 6) {
  const a = new Uint32Array(len);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, x => ALPHABET[x % ALPHABET.length]).join('');
}

export function emptyDoc() {
  return { v: 1, seq: 0, name: '', match: 0, picks: [], emote: null };
}

/**
 * @param {object} o
 * @param {object} o.mqtt        the mqtt.js module (browser: window.mqtt)
 * @param {string} o.room        room code
 * @param {1|2}    o.seat        this phone's seat
 * @param {function} o.onChange  ({ mine, theirs }) => void — called whenever either doc changes
 * @param {function} o.onStatus  ({ brokers, connected, peerOnline, ready }) => void
 * @param {Storage} [o.storage]  defaults to localStorage when present
 */
export function createSync({ mqtt, room, seat, onChange = () => {}, onStatus = () => {}, storage, brokers = BROKERS }) {
  const other = seat === 1 ? 2 : 1;
  const base = `${NS}/${room}`;
  const T = { room: `${base}/m`, mine: `${base}/p${seat}`, theirs: `${base}/p${other}` };
  const store = storage !== undefined ? storage : (globalThis.localStorage || null);
  const keyMine = `swipe:${room}:${seat}`, keyTheirs = `swipe:${room}:${seat}:peer`;

  let mine = load(keyMine) || emptyDoc();
  let theirs = load(keyTheirs) || emptyDoc();
  // With a saved local doc we can publish at once; a fresh device first waits briefly for a newer copy.
  let ready = mine.seq > 0;
  let closed = false;
  let peerSeen = 0;
  const answered = new Set();
  const clients = brokers.map(url => ({ url, c: null, up: false }));

  function load(k) { try { const s = store && store.getItem(k); return s ? JSON.parse(s) : null; } catch { return null; } }
  function save() {
    try { store && store.setItem(keyMine, JSON.stringify(mine)); store && store.setItem(keyTheirs, JSON.stringify(theirs)); } catch {}
  }
  const peerOnline = () => Date.now() - peerSeen < PEER_TIMEOUT_MS;
  let lastStatus = '';
  function status() {
    const s = { brokers: clients.map(x => ({ url: x.url, up: x.up })), connected: clients.some(x => x.up), peerOnline: peerOnline(), ready };
    const k = JSON.stringify(s);
    if (k !== lastStatus) { lastStatus = k; onStatus(s); }
  }
  function emit() { onChange({ mine, theirs }); }

  function send(client, msg) {
    if (client.up) client.c.publish(T.room, JSON.stringify(msg), { qos: 1 });
  }
  function sendMine(client) {
    if (!ready || !client.up) return;
    send(client, { t: 'doc', seat, doc: mine });
    client.c.publish(T.mine, JSON.stringify(mine), { qos: 1, retain: true });
  }
  function becomeReady() {
    if (ready) return;
    ready = true;
    save();
    clients.forEach(sendMine);
    status();
    emit();
  }
  function takeDoc(forSeat, doc) {
    if (!doc || typeof doc.seq !== 'number') return;
    if (forSeat === seat) {
      if (doc.seq > mine.seq) { mine = doc; save(); emit(); }
      becomeReady();
    } else if (doc.seq > theirs.seq) {
      theirs = doc; save(); emit();
    }
  }

  clients.forEach(client => {
    const c = mqtt.connect(client.url, {
      clientId: `sw_${room}_${seat}_${Math.random().toString(36).slice(2, 8)}`,
      clean: true, keepalive: 25, connectTimeout: 8000, reconnectPeriod: 2000,
      will: { topic: T.room, payload: JSON.stringify({ t: 'bye', seat }), qos: 0, retain: false },
    });
    client.c = c;
    c.on('connect', () => {
      client.up = true;
      c.subscribe([T.room, T.mine, T.theirs], { qos: 1 }, () => {
        send(client, { t: 'hello', seat, id: Math.random().toString(36).slice(2) });
        sendMine(client);                      // re-assert our doc after every reconnect
      });
      status();
      setTimeout(becomeReady, READY_WAIT_MS);  // nobody had a newer copy of our doc: ours stands
    });
    c.on('message', (topic, buf) => {
      let m; try { m = JSON.parse(buf.toString()); } catch { return; }
      if (topic === T.mine) return takeDoc(seat, m);
      if (topic === T.theirs) return takeDoc(other, m);
      if (!m || (m.seat !== 1 && m.seat !== 2)) return;
      if (m.seat === seat && m.t !== 'doc') return;         // our own hello/ping echoed back
      if (m.seat === other) { peerSeen = m.t === 'bye' ? 0 : Date.now(); status(); }
      if (m.t === 'ping' && m.seat === other) {
        if (typeof m.seen === 'number' && m.seen < mine.seq) sendMine(client);          // peer missed our latest
        if (typeof m.seq === 'number' && m.seq > theirs.seq) send(client, { t: 'hello', seat, id: Math.random().toString(36).slice(2) }); // we missed theirs
      }
      if (m.t === 'doc') {
        // a doc for `m.seat`; if the peer is echoing an older copy of ours, correct it
        takeDoc(m.seat, m.doc);
        if (m.seat === seat && m.doc && m.doc.seq < mine.seq) sendMine(client);
        // the peer is behind on its own doc (fresh device): hand back our backup copy
        if (m.seat === other && m.doc && m.doc.seq < theirs.seq) send(client, { t: 'doc', seat: other, doc: theirs });
      } else if (m.t === 'hello' && m.seat === other && !answered.has(m.id)) {
        answered.add(m.id);
        clients.forEach(sendMine);
        if (theirs.seq > 0) clients.forEach(x => send(x, { t: 'doc', seat: other, doc: theirs })); // their backup
      }
    });
    const down = () => { if (client.up) { client.up = false; status(); } };
    c.on('close', down);
    c.on('offline', down);
    c.on('error', () => {});
  });

  const pinger = setInterval(() => {
    clients.forEach(x => send(x, { t: 'ping', seat, seq: mine.seq, seen: theirs.seq }));
    status();
  }, PING_MS);

  // Phones pause background tabs; nudge sockets and say hello when the page comes back.
  const onVisible = () => {
    if (!globalThis.document || document.visibilityState !== 'visible' || closed) return;
    clients.forEach(x => {
      if (!x.up && x.c) x.c.reconnect();
      else send(x, { t: 'hello', seat, id: Math.random().toString(36).slice(2) });
    });
  };
  globalThis.document && document.addEventListener('visibilitychange', onVisible);

  return {
    get mine() { return mine; },
    get theirs() { return theirs; },
    get ready() { return ready; },
    get peerOnline() { return peerOnline(); },
    /** Change own doc fields (picks, name, match, emote). Bumps seq and publishes everywhere. */
    update(patch) {
      mine = { ...mine, ...patch, v: 1, seq: mine.seq + 1 };
      save();
      clients.forEach(sendMine);
      emit();
      return mine;
    },
    close() {
      closed = true;
      clearInterval(pinger);
      globalThis.document && document.removeEventListener('visibilitychange', onVisible);
      clients.forEach(x => { try { send(x, { t: 'bye', seat }); x.c.end(); } catch {} });
    },
  };
}
