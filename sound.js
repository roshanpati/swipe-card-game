// SWIPE — synthesised sound (WebAudio, no files) and haptics.
// Audio starts only after a user gesture (iOS): call unlock() from a pointerdown handler.

const KEY = 'swipe:mute';
let ctx = null;
let master = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch {}

export function isMuted() { return muted; }
export function setMuted(v) {
  muted = !!v;
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch {}
  if (master) master.gain.value = muted ? 0 : 0.9;
}

export function unlock() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  } catch {}
}

function ok() { return ctx && ctx.state === 'running' && !muted; }

function tone({ f = 440, f2 = null, type = 'sine', t = 0, dur = 0.12, vol = 0.2, attack = 0.004 }) {
  const t0 = ctx.currentTime + t;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

let noiseBuf = null;
function noise({ t = 0, dur = 0.2, vol = 0.2, type = 'bandpass', f = 1200, f2 = null, q = 1 }) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = ctx.currentTime + t;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.Q.value = q;
  fl.frequency.setValueAtTime(f, t0);
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(fl).connect(g).connect(master);
  s.start(t0); s.stop(t0 + dur + 0.02);
}

export const sfx = {
  select() { if (!ok()) return; tone({ f: 1900, type: 'triangle', dur: 0.045, vol: 0.12 }); },
  lock() { if (!ok()) return; tone({ f: 160, f2: 70, type: 'triangle', dur: 0.16, vol: 0.45 }); noise({ dur: 0.05, vol: 0.12, f: 2500 }); },
  peerLock() { if (!ok()) return; tone({ f: 120, f2: 60, type: 'triangle', dur: 0.12, vol: 0.22 }); },
  whoosh() { if (!ok()) return; noise({ dur: 0.28, vol: 0.22, f: 400, f2: 3200, q: 0.8 }); },
  slam() { if (!ok()) return; tone({ f: 110, f2: 40, type: 'sine', dur: 0.22, vol: 0.7 }); noise({ dur: 0.09, vol: 0.25, type: 'lowpass', f: 1800 }); },
  stamp() { if (!ok()) return; tone({ f: 300, f2: 120, type: 'square', dur: 0.09, vol: 0.12 }); noise({ dur: 0.06, vol: 0.2, f: 900 }); },
  clink(i = 0) {
    if (!ok()) return;
    const t = i * 0.07;
    tone({ f: 2400 + i * 140, type: 'sine', t, dur: 0.25, vol: 0.14 });
    tone({ f: 3700 + i * 180, type: 'sine', t: t + 0.012, dur: 0.18, vol: 0.08 });
  },
  buzz() {
    if (!ok()) return;
    tone({ f: 92, type: 'sawtooth', dur: 0.42, vol: 0.22 });
    tone({ f: 97, type: 'sawtooth', dur: 0.42, vol: 0.18 });
    noise({ dur: 0.35, vol: 0.06, type: 'lowpass', f: 500 });
  },
  rise(level = 1) {
    if (!ok()) return;
    const base = 260 + Math.min(level, 5) * 60;
    tone({ f: base, f2: base * 2.2, type: 'triangle', dur: 0.55, vol: 0.16 });
    tone({ f: base * 1.5, f2: base * 3.3, type: 'sine', t: 0.05, dur: 0.5, vol: 0.06 });
  },
  block() { if (!ok()) return; tone({ f: 620, f2: 380, type: 'square', dur: 0.12, vol: 0.08 }); tone({ f: 1240, type: 'sine', dur: 0.3, vol: 0.08, t: 0.02 }); },
  steal() { if (!ok()) return; noise({ dur: 0.22, vol: 0.14, f: 2600, f2: 700 }); tone({ f: 880, f2: 1320, type: 'triangle', dur: 0.2, vol: 0.1, t: 0.12 }); },
  echo() { if (!ok()) return; [0, 0.09, 0.18].forEach((t, i) => tone({ f: 990, type: 'sine', t, dur: 0.12, vol: 0.1 / (i + 1) })); },
  flipIn() { if (!ok()) return; noise({ dur: 0.08, vol: 0.1, f: 3000 }); tone({ f: 700, type: 'triangle', dur: 0.06, vol: 0.05 }); },
  deal(i = 0) { if (!ok()) return; noise({ t: i * 0.035, dur: 0.05, vol: 0.06, f: 2800 + (i % 3) * 300 }); },
  trickIn() { if (!ok()) return; tone({ f: 660, type: 'triangle', dur: 0.18, vol: 0.12 }); tone({ f: 990, type: 'triangle', t: 0.1, dur: 0.24, vol: 0.12 }); },
  taunt() { if (!ok()) return; tone({ f: 520, f2: 760, type: 'triangle', dur: 0.12, vol: 0.08 }); },
  nightEnd(win) {
    if (!ok()) return;
    const notes = win ? [523, 659, 784] : [440, 523, 440];
    notes.forEach((f, i) => tone({ f, type: 'triangle', t: i * 0.11, dur: 0.3, vol: 0.13 }));
  },
  fanfare() {
    if (!ok()) return;
    [523, 659, 784, 1047].forEach((f, i) => tone({ f, type: 'triangle', t: i * 0.12, dur: 0.4, vol: 0.16 }));
    [1047, 1319].forEach((f, i) => tone({ f, type: 'sine', t: 0.55 + i * 0.02, dur: 0.9, vol: 0.1 }));
  },
  gracious() { if (!ok()) return; [392, 494, 587].forEach((f, i) => tone({ f, type: 'sine', t: i * 0.14, dur: 0.5, vol: 0.1 })); },
};

// One haptic per meaning (pattern P58). Only after the page has had a real gesture.
const PATTERNS = { select: 6, lock: 18, good: [12, 40, 24], alarm: [60, 40, 60] };
export function haptic(kind) {
  try {
    if (!navigator.vibrate) return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    navigator.vibrate(PATTERNS[kind] || 0);
  } catch {}
}
