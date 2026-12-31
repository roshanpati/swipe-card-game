// SWIPE — card, loot and token markup. Shapes carry meaning without colour:
// ruby = trillion (triangle), emerald = step-cut (octagon), sapphire = round, crown = crown, alarm = hazard triangle.
import { TRICKS, isTrick } from './engine.js';

const SV = (body, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;

export const ICON = {
  boss: '<path d="M12 2.5l2.8 6 6.6.7-5 4.5 1.4 6.6L12 17l-5.8 3.3 1.4-6.6-5-4.5 6.6-.7z"/>',
  double: '<rect x="3" y="8" width="10.5" height="10.5" rx="2"/><rect x="10.5" y="3.5" width="10.5" height="10.5" rx="2"/>',
  shield: '<path d="M12 2.5l8 3v5.7c0 5-3.4 8.9-8 10.8-4.6-1.9-8-5.8-8-10.8V5.5z"/><path d="M12 6.5v11"/>',
  echo: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.8 3.5v4.6h-4.6"/>',
  dagger: '<path d="M12 2l2.2 4.2v8.6H9.8V6.2z"/><path d="M6.5 14.8h11"/><path d="M12 14.8v6.7"/>',
  mirror: '<path d="M12 2.5v19"/><path d="M8.5 6.5L3 12l5.5 5.5"/><path d="M15.5 6.5L21 12l-5.5 5.5"/>',
  spy: '<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3.2"/>',
  thief: '<path d="M9 2.8h6l-1.8 4h-2.4z"/><path d="M8.2 7.8h7.6c2.9 2.8 4.2 5.8 4.2 8.8a4.4 4.4 0 0 1-4.4 4.4H8.4A4.4 4.4 0 0 1 4 16.6c0-3 1.3-6 4.2-8.8z"/>',
  mask: '<path d="M2.5 9.5c3-1.6 6.2-1.4 9.5.6 3.3-2 6.5-2.2 9.5-.6-.4 4-2.4 6.2-5 6.2-1.9 0-3.3-1.2-4.5-2.6-1.2 1.4-2.6 2.6-4.5 2.6-2.6 0-4.6-2.2-5-6.2z"/><circle cx="7.4" cy="11.6" r="1.3" class="cut"/><circle cx="16.6" cy="11.6" r="1.3" class="cut"/>',
};

export function icon(name, cls = 'ico') { return SV(ICON[name] || '', cls); }

const GEM = {
  ruby: '<path class="g-body" d="M12 3.2L21.8 20H2.2z"/><path class="g-facet" d="M12 3.2V14.4M2.2 20L12 14.4 21.8 20"/>',
  emerald: '<path class="g-body" d="M7 3.5h10l3.5 3.5v10L17 20.5H7L3.5 17V7z"/><path class="g-facet" d="M9 7h6l2 2v6l-2 2H9l-2-2V9zM3.5 7L7 9M20.5 7L17 9M3.5 17L7 15M20.5 17L17 15"/>',
  sapphire: '<circle class="g-body" cx="12" cy="12" r="9.2"/><path class="g-facet" d="M12 2.8v4.4M12 16.8v4.4M2.8 12h4.4M16.8 12h4.4M5.5 5.5l3.1 3.1M18.5 5.5l-3.1 3.1M5.5 18.5l3.1-3.1M18.5 18.5l-3.1-3.1"/><circle class="g-facet" cx="12" cy="12" r="4.4"/>',
  crown: '<path class="g-body" d="M3 18.5L4.4 7.2 9 11.2 12 4.8l3 6.4 4.6-4 1.4 11.3z"/><path class="g-facet" d="M3.6 15.5h16.8"/>',
  alarm: '<path class="g-body" d="M12 3L22.5 20.5h-21z"/><path class="g-mark" d="M12 9.2v5.6"/><circle class="g-dot" cx="12" cy="17.4" r="1.3"/>',
};

export function lootKind(card) { return card.kind === 'gem' ? card.color : card.kind; }
export function gemSvg(kind, cls = 'gem') { return SV(GEM[kind] || '', `${cls} gk-${kind}`); }
export const fmt = v => (v < 0 ? '\u2212' + Math.abs(v) : String(v));

const COLOR_NAME = { ruby: 'Ruby', emerald: 'Emerald', sapphire: 'Sapphire', crown: 'Crown', alarm: 'Alarm' };
export function lootLabel(card) { return `${COLOR_NAME[lootKind(card)]} ${fmt(card.value)}`; }

/** A playing card face. size: 'hand' | 'slot' | 'big' | 'chip' */
export function cardHTML(id, { size = 'slot', tag = '', cls = '' } = {}) {
  if (id === 'back') {
    return `<div class="card back sz-${size} ${cls}" aria-label="Face-down card"><span class="b-lattice"></span><span class="b-dial"></span>${tag ? `<span class="c-tag">${tag}</span>` : ''}</div>`;
  }
  if (isTrick(id)) {
    const t = TRICKS[id];
    const val = t.value === null ? '=' : t.value;
    return `<div class="card trick sz-${size} ${cls}" data-card="${id}" aria-label="${t.name}. ${t.text}">
      <span class="c-val">${val}</span>${icon(id, 'c-icon')}
      <span class="c-name">${t.name}</span><span class="c-text">${t.text}</span>${tag ? `<span class="c-tag">${tag}</span>` : ''}</div>`;
  }
  return `<div class="card crew sz-${size} ${cls}" data-card="${id}" aria-label="Crew ${id}">
    <span class="c-num">${id}</span><span class="c-corner">${id}</span>${icon('mask', 'c-mask')}${tag ? `<span class="c-tag">${tag}</span>` : ''}</div>`;
}

/** A loot card in the pot. */
export function lootHTML(card, cls = '') {
  const k = lootKind(card);
  return `<div class="loot lk-${k} ${cls}" data-loot="${card.id}" aria-label="${lootLabel(card)}">
    ${gemSvg(k, 'l-gem')}<span class="l-val">${fmt(card.value)}</span></div>`;
}

/** A small stash token. */
export function tokenHTML(item, cls = '') {
  const k = lootKind(item.card);
  const mult = item.mult > 1 ? `<i class="t-mult">\u00d7${item.mult}</i>` : '';
  return `<span class="tok tk-${k} ${cls}" data-loot="${item.card.id}" title="${lootLabel(item.card)}">${gemSvg(k, 't-gem')}<b>${fmt(item.card.value)}</b>${mult}</span>`;
}

const ORDER = { ruby: 0, emerald: 1, sapphire: 2, crown: 3, alarm: 4 };
export function sortStash(stash) {
  return stash.slice().sort((a, b) => (ORDER[lootKind(a.card)] - ORDER[lootKind(b.card)]) || (b.card.value - a.card.value));
}

/** Set progress: three gem shapes with 3 pips each; complete sets glow with +5. */
export function setsHTML(colorCount, bonus) {
  return ['ruby', 'emerald', 'sapphire'].map(c => {
    const n = Math.min(3, colorCount[c] || 0);
    const done = (colorCount[c] || 0) >= 3;
    return `<span class="set sk-${c} ${done ? 'done' : ''}" title="${COLOR_NAME[c]} ${colorCount[c] || 0} of 3">${gemSvg(c, 's-gem')}<span class="s-pips">${[0, 1, 2].map(i => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>${done ? `<b class="s-bonus">+${bonus}</b>` : ''}</span>`;
  }).join('');
}

/** Opponent's remaining cards as chips: all crew 1-10 (spent ones ghosted) + this night's tricks. */
export function chipsHTML(hand, tricks) {
  const crew = Array.from({ length: 10 }, (_, i) => String(i + 1));
  const c = crew.map(id => `<span class="chip ${hand.includes(id) ? '' : 'gone'}">${id}</span>`).join('');
  const t = tricks.map(id => `<span class="chip trick ${hand.includes(id) ? '' : 'gone'}" title="${TRICKS[id].name}">${icon(id, 'chip-ico')}<span>${TRICKS[id].name}</span></span>`).join('');
  return c + t;
}
