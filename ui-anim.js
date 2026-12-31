// SWIPE — all motion values in one place (copied into CSS custom properties at start) + helpers.

export const M = {
  select: 220,        // card lifts into the inspect spot
  lockFly: 240,       // inspect card flies to the table slot
  peerLock: 260,      // rival's face-down card slides in
  flip: 280,          // rival card flips face up
  slam: 170,          // both cards hit the table
  mod: 200,           // Mirror number / Double stamp
  verdict: 300,       // winner punches up, loser dims
  pay: 440,           // pot flies to a stash
  payStagger: 80,
  steal: 520,         // stolen token crosses the table
  echo: 420,          // Echo flies back to the hand
  settle: 260,        // cards clear
  flipIn: 340,        // next loot flips into the pot
  deal: 360, dealStagger: 38,
  countUp: 520,
  sheet: 360,
  bubble: 2500,
  ease: 'cubic-bezier(.2,.8,.2,1)',
  easeOut: 'cubic-bezier(.16,1,.3,1)',
  easeIn: 'cubic-bezier(.55,0,.8,.3)',
  easePunch: 'cubic-bezier(.3,1.32,.5,1)',   // small overshoot, bounce about 0.25
  spring: { stiffness: 420, dampingRatio: 0.78 },
  rubber: 0.3,
};

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
export const reduced = () => mq.matches;

export function applyMotionVars(root = document.documentElement) {
  for (const [k, v] of Object.entries(M)) {
    if (typeof v === 'number') root.style.setProperty(`--t-${k}`, `${v}ms`);
    else if (typeof v === 'string') root.style.setProperty(`--${k}`, v);
  }
}

export const wait = ms => new Promise(r => setTimeout(r, ms));

/** Web Animations helper that never throws. */
export function anim(el, frames, opts) {
  if (!el || !el.animate) return Promise.resolve();
  const a = el.animate(frames, { fill: 'both', easing: M.ease, ...opts });
  return a.finished.catch(() => {});
}

export function rect(el) { return el.getBoundingClientRect(); }

/** Clone markup into the fx layer at a rect and fly it to another rect. Resolves when done. */
export function fly(html, from, to, { dur = M.pay, delay = 0, easing = M.easeOut, arc = 0, fade = false, rotate = 0, cls = '' } = {}) {
  const layer = document.getElementById('fx');
  const el = document.createElement('div');
  el.className = 'fx-item ' + cls;
  el.innerHTML = html;
  Object.assign(el.style, { left: from.left + 'px', top: from.top + 'px', width: from.width + 'px', height: from.height + 'px' });
  layer.appendChild(el);
  const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
  const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
  const s = Math.min(to.width / from.width, to.height / from.height);
  if (reduced()) {
    return anim(el, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, delay }).then(() => el.remove());
  }
  const frames = [
    { transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - arc}px) scale(${(1 + s) / 2}) rotate(${rotate / 2}deg)`, opacity: 1, offset: 0.5 },
    { transform: `translate(${dx}px, ${dy}px) scale(${s}) rotate(${rotate}deg)`, opacity: fade ? 0 : 1 },
  ];
  return anim(el, frames, { duration: dur, delay, easing }).then(() => el.remove());
}

/**
 * Critically-damped-ish spring for drag release (pattern P07).
 * Animates {x, y, s} from current to target, starting with velocity v (px/ms), calling apply(state) every frame.
 */
export function spring(from, to, v = { x: 0, y: 0 }, apply) {
  const { stiffness: k, dampingRatio: z } = M.spring;
  const w0 = Math.sqrt(k), c = 2 * z * w0;
  const st = { ...from }, vel = { x: v.x * 1000, y: v.y * 1000, s: 0 };
  return new Promise(resolve => {
    if (reduced()) { apply(to); return resolve(); }
    let last = performance.now();
    const step = now => {
      let dt = Math.min(0.032, (now - last) / 1000); last = now;
      const sub = 4; dt /= sub;
      for (let i = 0; i < sub; i++) {
        for (const key of ['x', 'y', 's']) {
          const a = -k * (st[key] - to[key]) - c * vel[key];
          vel[key] += a * dt; st[key] += vel[key] * dt;
        }
      }
      apply(st);
      const done = ['x', 'y'].every(key => Math.abs(st[key] - to[key]) < 0.5 && Math.abs(vel[key]) < 20) && Math.abs(st.s - to.s) < 0.005;
      if (done) { apply(to); resolve(); } else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

/** Count a number element from a to b. */
export function countUp(el, a, b, dur = M.countUp) {
  if (!el) return;
  if (reduced() || a === b) { el.textContent = b; return; }
  const t0 = performance.now();
  const tick = now => {
    const p = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(a + (b - a) * e);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  anim(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.25)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: dur, easing: M.ease });
}
