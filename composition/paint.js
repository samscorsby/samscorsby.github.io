/* ScorsbyPaint — an old-school MacPaint-style editor that is also the reader for the composition book.
 * Tools: lasso, marquee, grabber, text, paint bucket, spray can, brush, eraser, pencil, fatbits,
 * line, rectangle, rounded rectangle, oval, stickers. Patterns (editable), line widths, brush shapes,
 * a colour palette (foreground / background), undo/redo, cut/copy/paste, flip/rotate/invert/trace edges,
 * PNG and PDF export. Canvas is the 5800x4060 spread (two full-resolution pages);
 * pixels are palette indices. Sizes below are written for the old 1000x1400 page and scaled by K.
 * Spreads are paged with the pager at the bottom and saved automatically.
 */
// ?debug (online): what this browser does, sent to the hearth every few seconds for samuel to read (its log: wrangler tail,
// or the local server's own): errors, warnings, and how much canvas memory is held (iOS Safari draws canvases blank past
// its limit). nothing is sent without ?debug.
// older Safari (before 16) has no roundRect on a canvas: the same path, made of arcs
if (window.CanvasRenderingContext2D && !CanvasRenderingContext2D.prototype.roundRect) CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
  r = Math.max(0, Math.min(Array.isArray(r) ? +r[0] || 0 : +r || 0, Math.abs(w) / 2, Math.abs(h) / 2));
  this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath();
};
(function debugMode() {
  const q = new URLSearchParams(location.search); if (!q.has('debug')) return;
  const hearth = window.COMPOSITION_HEARTH || (q.has('online') ? (q.get('online') || `${location.protocol}//${location.hostname}:8787`) : '');
  if (!hearth) return;
  const out = [], t0 = Date.now(), cvs = [], hasRef = typeof WeakRef === 'function';
  const str = (x) => { try { return typeof x === 'string' ? x : x instanceof Error ? (x.stack || x.message) : x && x.reason ? str(x.reason) : JSON.stringify(x); } catch (e) { return String(x); } };
  const log = (k, a) => { out.push(((Date.now() - t0) / 1000).toFixed(1) + 's ' + k + ' ' + Array.from(a, str).join(' ').slice(0, 1500)); if (out.length > 40) send(); };
  const send = () => { if (!out.length) return; const body = out.splice(0).join('\n'); fetch(hearth + '/book/debug' + (() => { try { const k = localStorage.getItem('composition-gate'); return k ? '?bk=' + encodeURIComponent(k) : ''; } catch (e) { return ''; } })(), { method: 'POST', body, keepalive: body.length < 60000 }).catch(() => {}); };
  for (const k of ['log', 'warn', 'error']) { const o = console[k]; console[k] = function () { log(k, arguments); return o.apply(console, arguments); }; }
  addEventListener('error', (e) => log('ERROR', [e.message, (e.filename || '') + ':' + e.lineno, e.error && e.error.stack]));
  addEventListener('unhandledrejection', (e) => log('REJECTED', [e.reason]));
  const ce = Document.prototype.createElement;
  Document.prototype.createElement = function (t) { const el = ce.apply(this, arguments); if (String(t).toLowerCase() === 'canvas') cvs.push(hasRef ? new WeakRef(el) : el); return el; };
  const mem = () => { let px = 0, n = 0, big = 0; for (const r of cvs) { const c = hasRef ? r.deref() : r; if (!c) continue; const p = c.width * c.height; if (p) { px += p; n++; if (p > 1e6) big++; } } return `canvases ${n} (${big} big) ${Math.round(px * 4 / 1e6)} MB`; };
  log('hello', [navigator.userAgent, `${innerWidth}x${innerHeight} @${devicePixelRatio}`, 'OffscreenCanvas: ' + (typeof OffscreenCanvas), 'touch: ' + navigator.maxTouchPoints]);
  let lastMem = '';
  setInterval(() => { const m = mem(); if (m !== lastMem) { log('mem', [m]); lastMem = m; } send(); }, 3000);
  addEventListener('pagehide', send);
  document.addEventListener('visibilitychange', () => { log('visibility', [document.visibilityState]); send(); });
  window.__debugLog = (...a) => log('note', a);
})();
(function () {
'use strict';
// ?half (or window.COMPOSITION_HALF): the public edition, every page at half the resolution (pages_half/, made by make_half.py)
// (a book someone makes, ?book=<id>, is always half size: only scorsby's own book has full-resolution pages)
const HALF = !!window.COMPOSITION_HALF || !!window.COMPOSITION_HEARTH || /[?&](half|book=|online)/.test(location.search);   // (online: always the public edition)
const PW = HALF ? 1562 : 3124, H = HALF ? 2030 : 4060, W = PW * 2;   // one page, the real 7.5 x 9.75 in shape; a spread is two
// the shared notebook paper, as fractions of the page height. measured from the printed lines on the real
// scans, and build_pages.py lines every scan up with exactly these, so keep the two in sync.
const PAPER_FIRST = 0.1021, PAPER_SPACING = 0.03705, PAPER_MARGIN = 0.1182, PAPER_LINES = 24;
const CORNER = Math.round(0.022 * H);    // composition-book paper has rounded outer corners
// ---------- the app's own pointers (arrow, pointing hand, I-beam...): drawn here, black with a white edge, set as CSS
// variables so every page of the app uses them (--cur-arrow, --cur-point, --cur-text, --cur-hand, --cur-grab, ...)
(function uiCursors() {
  const mk = (inner, hx, hy, fb) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="#fff" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round">${inner}</g><g stroke="#000" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`)}") ${hx} ${hy}, ${fb}`;
  const C = {
    arrow: [mk('<path fill="#000" d="M5 2.5v16.2l4-3.8 2.7 6.3 2.8-1.2-2.7-6.2h5.6z"/>', 5, 3, 'default')],
    point: [mk('<path fill="#fff" d="M9.5 12V3.8a1.6 1.6 0 0 1 3.2 0v6.7-1.3a1.6 1.6 0 0 1 3.2 0V11v-1a1.6 1.6 0 0 1 3.2 0v5c0 4.2-2.6 7.5-6.8 7.5-3 0-4.6-1.4-6-3.8L4.4 15a1.6 1.6 0 0 1 2.6-1.8L9.5 16z"/>', 11, 2, 'pointer')],   // (buttons and links: the pointing hand)
    text: [mk('<path fill="none" d="M8 3.5c2 0 4 .5 4 2.5 0-2 2-2.5 4-2.5M8 20.5c2 0 4-.5 4-2.5 0 2 2 2.5 4 2.5M12 6v12"/>', 12, 12, 'text')],
    hand: [mk('<path fill="#fff" d="M7 13.5V6a1.6 1.6 0 0 1 3.2 0v5V4.2a1.6 1.6 0 0 1 3.2 0V11V5.4a1.6 1.6 0 0 1 3.2 0V12V8.2a1.6 1.6 0 0 1 3.2 0V15c0 4.2-2.6 7.5-7 7.5-3.2 0-4.8-1.6-6.4-4.2l-2.6-4.4a1.6 1.6 0 0 1 2.7-1.7z"/>', 12, 12, 'grab')],
    grab: [mk('<path fill="#fff" d="M6.5 11.5V10a1.6 1.6 0 0 1 3.2 0v.5-1.4a1.6 1.6 0 0 1 3.2 0v1.4-.9a1.6 1.6 0 0 1 3.2 0v1.4-.4a1.6 1.6 0 0 1 3.2 0V15c0 4-2.6 7-6.8 7-3 0-4.6-1.3-6-3.5L4 15a1.6 1.6 0 0 1 2.5-1.9z"/>', 12, 12, 'grabbing')],
    move: [mk('<path fill="none" d="M12 2.5v19M2.5 12h19M9 5.5l3-3 3 3M9 18.5l3 3 3-3M5.5 9l-3 3 3 3M18.5 9l3 3-3 3"/>', 12, 12, 'move')],
    cross: [mk('<path fill="none" d="M12 3v6M12 15v6M3 12h6M15 12h6"/>', 12, 12, 'crosshair')],
    zoomin: [mk('<circle fill="#fff" cx="9.5" cy="9.5" r="6.5"/><path fill="none" d="M14.5 14.5l7 7M6.5 9.5h6M9.5 6.5v6"/>', 9, 9, 'zoom-in')],
    zoomout: [mk('<circle fill="#fff" cx="9.5" cy="9.5" r="6.5"/><path fill="none" d="M14.5 14.5l7 7M6.5 9.5h6"/>', 9, 9, 'zoom-out')],
    spin: [mk('<path fill="none" d="M19 12a7 7 0 1 1-2.1-5"/><path fill="none" d="M17.5 2.5v5h-5"/>', 12, 12, 'alias')],
    resize: [mk('<path fill="none" d="M12 3v18M3 12h18"/><path fill="none" d="M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5"/>', 12, 12, 'ns-resize')],
  };
  const st = document.createElement('style');
  st.textContent = ':root{' + Object.entries(C).map(([k, [v]]) => `--cur-${k}:${v};`).join('') + '}' +
    'html,body{cursor:var(--cur-arrow)}a[href],button,select,summary,label,[role=button]{cursor:var(--cur-point)}button:disabled{cursor:var(--cur-arrow)}' +
    'input:not([type]),input[type=text],input[type=search],input[type=number],textarea,[contenteditable]{cursor:var(--cur-text)}';
  document.head.appendChild(st);
})();

const K = H / 1400;                          // 2.9 (1.45 at half size): everything was designed at 1000x1400
const PK = Math.round(K * 2);                // pattern cells are PK px square: chunky enough to read as a pattern at these page sizes
const k = (v) => Math.max(1, Math.round(v * K));

// palette index 0 = white, 1 = black (so all the 1-bit maths still holds), 2+ = colours.
const PALETTE = ['#ffffff', '#000000', '#5a5a5a', '#a8a8a8', '#e8222e', '#ff7a1a', '#ffd21f', '#fff3a0', '#7ccf3a', '#1f9e4a',
  '#00aeef', '#9adaff', '#2a6fe0', '#1b2a8a', '#8a3ee0', '#c9a6ff', '#ff6fb1', '#ff2f92', '#ffd0e4', '#8a4b22', '#d9a066', '#ffe0bd',
  '#fffffe',   // white paint. 0 is the paper itself; white paint is stored a hair off pure white so files tell them apart
  '#e0e0dc',   // card: the grey of the insides of the covers. it's only ever in page files; nobody paints with it
  '#cbcbc4', '#efefeb', '#a9a9a1'];   // (and its flecks and fibres, darker, lighter, and the odd dark speck: see cardPage)
const WHITE = 22, CARD = 23, CARD_D = 24, CARD_L = 25, CARD_DD = 26;
const PR = new Uint8Array(PALETTE.length), PG = new Uint8Array(PALETTE.length), PB = new Uint8Array(PALETTE.length);
PALETTE.forEach((h, i) => { const n = parseInt(h.slice(1), 16); PR[i] = n >> 16; PG[i] = (n >> 8) & 255; PB[i] = n & 255; });
function nearest(r, g, b) { let best = 0, bd = 1e9; for (let i = 0; i < PALETTE.length; i++) { if (i >= CARD) continue; const d = (r - PR[i]) ** 2 * 3 + (g - PG[i]) ** 2 * 4 + (b - PB[i]) ** 2 * 2; if (d < bd) { bd = d; best = i; } } return best; }
const INV = Uint8Array.from(PALETTE, (_, i) => i < 2 ? 1 - i : nearest(255 - PR[i], 255 - PG[i], 255 - PB[i]));
const EXACT = new Map(PALETTE.map((_, i) => [(PR[i] << 16) | (PG[i] << 8) | PB[i], i]));
function pixelIndex(d, o) {   // a pixel of a page file -> palette index
  const r = d[o], g = d[o + 1], b = d[o + 2];
  if (r === 255 && g === 255 && b === 255) return 0;
  if (r === 0 && g === 0 && b === 0) return 1;
  const e = EXACT.get((r << 16) | (g << 8) | b); if (e !== undefined) return e;   // a colour you painted and saved
  return (r * 0.3 + g * 0.59 + b * 0.11) < 165 ? 1 : 0;
}
// layers above the page keep CLEAR where they're empty (see-through); 0 there is white paint, as on the page
const CLEAR = 255, SAME = 254;   // (SAME: in a patch, a pixel to leave as it is)
// a spread as it looks: the page (if shown) with its unsaved edits, then each shown layer on top
// (baseMeta.at: how many of the layers sit below the page; the page's white is clear paper, so they show through it)
function flatten(bw, overlay, baseMeta, layers) {
  const out = new Uint8Array(W * H), ls = layers || [], at = Math.max(0, Math.min(ls.length, (baseMeta && baseMeta.at) || 0));
  const lay = (L) => { if (!L.visible || !L.px) return; const a = L.px; for (let i = 0, n = W * H; i < n; i++) { const v = a[i]; if (v !== CLEAR) out[i] = v; } };
  ls.slice(0, at).forEach(lay);
  if (!baseMeta || baseMeta.visible !== false) for (let i = 0, n = W * H; i < n; i++) { const o = overlay && overlay[i], v = o ? fromDiff(o) : bw[i]; if (v && (v < CARD || !out[i])) out[i] = v; }   // (card is ground, like paper: what's drawn below shows on it)
  ls.slice(at).forEach(lay);
  if (at < ls.length && (!baseMeta || baseMeta.visible !== false)) for (let i = 0, n = W * H; i < n; i++) if (!out[i]) { const o = overlay && overlay[i], v = o ? fromDiff(o) : bw[i]; if (v >= CARD) out[i] = v; }   // (paper-white on card: the card)
  return out;
}
// saved diff values: 0 = untouched, 1 = black, 2 = white, 3+ = palette colour (value - 1). Old 1-bit saves stay valid.
const toDiff = (v) => v === 0 ? 2 : v === 1 ? 1 : v + 1;
const fromDiff = (d) => d === 1 ? 1 : d === 2 ? 0 : d - 1;
// ruled composition-book paper, shown wherever a pixel is white. Display only: it's never saved into the edits.
const pack = (r, g, b) => (0xff000000 | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0)) >>> 0;   // canvas RGBA bytes as one little-endian uint32
const PAL32 = Uint32Array.from(PALETTE, (_, i) => pack(PR[i], PG[i], PB[i])); PAL32[WHITE] = pack(255, 255, 255);   // (white paint shows pure white)
let PAPER = null;   // the paper's colour at every pixel, packed like PAL32
// a book's paper can be tinted (set by its maker, with its cover colours): the ground colour of each tint
const TINTS = [['white', 'white', [253, 250, 241]], ['cream', 'cream', [250, 241, 216]], ['blush', 'blush', [252, 233, 233]], ['mint', 'mint', [229, 245, 233]],
  ['sky', 'sky', [227, 239, 251]], ['lilac', 'lilac', [239, 233, 251]], ['grey', 'grey', [235, 235, 232]], ['kraft', 'kraft', [232, 214, 182]]];
let paperTint = 'white';
function setPaperTint(t) { if (!TINTS.some(([id]) => id === t)) t = 'white'; if (t !== paperTint) { paperTint = t; PAPER = null; } }
function paper() {
  if (PAPER) return PAPER;
  PAPER = new Uint32Array(W * H);
  const row = new Uint8Array(H), col = new Uint8Array(W), shade = new Float32Array(W);
  const lt = k(2), [gr, gg, gb] = (TINTS.find(([id]) => id === paperTint) || TINTS[0])[2];   // line thickness, and the paper's own colour
  for (let j = 0; j < PAPER_LINES; j++) { const y = Math.round((PAPER_FIRST + j * PAPER_SPACING) * H - lt / 2); for (let t = 0; t < lt; t++) row[y + t] = 1; }
  const mx = Math.round(PAPER_MARGIN * H - lt / 2); for (const m of [mx, PW + mx]) for (let t = 0; t < lt; t++) col[m + t] = 1;
  for (let x = 0; x < W; x++) shade[x] = gutter(x);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = gr, g = gg, b = gb;
    if (row[y]) { r = 170; g = 196; b = 232; }
    if (col[x]) { r = 236; g = 128; b = 136; }
    const i = y * W + x, fx = (x / K) | 0, fy = (y / K) | 0;   // (flecks are the same size at either resolution)
    let f = shade[x] * (1 + (hash(fx, fy, 1) - 0.5) * 0.03);
    if (hash(fx >> 1, fy >> 1, 2) < 0.0016) f *= 0.93;   // a fleck
    PAPER[i] = pack(Math.min(255, r * f), Math.min(255, g * f), Math.min(255, b * f));
  }
  return PAPER;
}
// kept in this browser (not in any book): what you last copied, and the stamps you've saved
const keep = (() => {
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('scorsby-stamps', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const op = (mode, fn) => db().then(d => new Promise((res, rej) => { const t = d.transaction('kv', mode), q = fn(t.objectStore('kv')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }));
  return { get: (k) => op('readonly', s => s.get(k)).catch(() => null), set: (k, v) => op('readwrite', s => s.put(v, k)).catch(() => {}) };
})();
function atSize(o) {   // pixels kept at another page size (the full book's, or the half-size one's): brought to this one
  if (!o || !o.res || o.res === H) return o;
  const f = H / o.res, w = Math.max(1, Math.round(o.w * f)), h = Math.max(1, Math.round(o.h * f)), data = new Uint8Array(w * h), mask = o.mask ? new Uint8Array(w * h) : null;
  for (let y = 0; y < h; y++) { const sy = Math.min(o.h - 1, (y / f) | 0); for (let x = 0; x < w; x++) { const s = sy * o.w + Math.min(o.w - 1, (x / f) | 0); data[y * w + x] = o.data[s]; if (mask) mask[y * w + x] = o.mask[s]; } }
  return { ...o, w, h, data, mask, res: H, x: o.x != null ? Math.round(o.x * f) : o.x, y: o.y != null ? Math.round(o.y * f) : o.y };
}
// the shadow down the middle, where the pages curve into the spine (on the paper and on the card alike)
const gutter = (x) => 1 - 0.13 * Math.exp(-Math.abs(x + 0.5 - W / 2) / (16 * K)) - 0.035 * Math.exp(-Math.abs(x + 0.5 - W / 2) / (90 * K));
// the card's shades with that shadow, for each column: CSH[(v - CARD) * W + x]
let CSH = null;
function cardShades() {
  if (CSH) return CSH;
  CSH = new Uint32Array((PALETTE.length - CARD) * W);
  for (let x = 0; x < W; x++) { const f = gutter(x); for (let v = CARD; v < PALETTE.length; v++) CSH[(v - CARD) * W + x] = pack(PR[v] * f, PG[v] * f, PB[v] * f); }
  return CSH;
}
const col32 = (v, i) => v >= CARD ? cardShades()[(v - CARD) * W + (i % W)] : PAL32[v];   // (a pixel's colour on screen)
// recycled paper: a quick, steady hash (the same speckle every time)
function hash(x, y, s) { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
// the insides of the covers: recycled grey card, as palette shades (so it's in the page itself, like ink):
// an even fine grain, short fibres, and the odd dark speck (the gutter's shadow is added as it's drawn: cardShades). one page's worth, made once.
let CARD_PAGE = null;
function cardPage() {
  if (CARD_PAGE) return CARD_PAGE;
  const w = PW, a = new Uint8Array(w * H).fill(CARD);
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const i = y * w + x, r = hash(x, y, 3); if (r < 0.035) a[i] = CARD_D; else if (r > 0.965) a[i] = CARD_L; }
  const cell = Math.max(8, Math.round(26 * K)), lw = Math.max(1, Math.round(0.9 * K));
  for (let cy = 0; cy * cell < H; cy++) for (let cx = 0; cx * cell < w; cx++) {
    const r = hash(cx, cy, 5); if (r > 0.5) continue;
    let x = (cx + hash(cx, cy, 6)) * cell, y = (cy + hash(cx, cy, 7)) * cell, ang = hash(cx, cy, 8) * Math.PI * 2;
    if (r < 0.025) {   // a dark speck
      const rad = (0.8 + hash(cx, cy, 9) * 1.2) * K;
      for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) if (dx * dx + dy * dy <= rad * rad) { const px = Math.round(x + dx), py = Math.round(y + dy); if (px >= 0 && py >= 0 && px < w && py < H) a[py * w + px] = CARD_DD; }
      continue;
    }
    const v = r < 0.3 ? CARD_D : CARD_L, len = (6 + hash(cx, cy, 10) * 18) * K, bend = (hash(cx, cy, 12) - 0.5) * 0.25;   // a fibre, a little curved
    for (let t = 0; t < len; t += 0.7) {
      ang += bend * 0.7 / K * 0.3; x += Math.cos(ang) * 0.7; y += Math.sin(ang) * 0.7;
      for (let o = 0; o < lw; o++) { const px = Math.round(x) + o, py = Math.round(y); if (px >= 0 && py >= 0 && px < w && py < H) a[py * w + px] = v; }
    }
  }
  return (CARD_PAGE = a);
}
// where the reading view puts the spread in a w x h window (matches fit() with no tools showing)
const phoneNow = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
function readingRect(w, h) {   // keep in step with fit() and gap() in open()
  if (phoneNow()) { const z = Math.min((w - 12) / W, (h - 12) / H), pw = W * z, ph = H * z; return { x: (w - pw) / 2, y: (h - ph) / 2, w: pw, h: ph }; }   // (a phone: no page bar, the spread in the middle)
  const z = Math.min((w - 24) / W, (h - 58 - 12) / H), pw = W * z, ph = H * z; return { x: (w - pw) / 2, y: Math.max(6, (h - ph - 38) / 3), w: pw, h: ph };
}
function pagesFromOverlay(base, overlay) {   // [left, right] page canvases (real colours, no paper) for the pages an overlay touches
  const t = base.getContext('2d').getImageData(0, 0, W, H).data, out = [null, null];
  for (let half = 0; half < 2; half++) {
    const x0 = half * PW; let any = false;
    for (let y = 0; y < H && !any; y += 1) { const r = y * W + x0; for (let x = 0; x < PW; x++) if (overlay[r + x]) { any = true; break; } }
    if (!any) continue;
    const c = document.createElement('canvas'); c.width = PW; c.height = H;
    const x = c.getContext('2d'), id = x.createImageData(PW, H), d = id.data;
    for (let y = 0; y < H; y++) { let i = y * W + x0, o = y * PW * 4; for (let xx = 0; xx < PW; xx++, i++, o += 4) { const v = overlay[i] ? fromDiff(overlay[i]) : pixelIndex(t, i * 4); d[o] = PR[v]; d[o + 1] = PG[v]; d[o + 2] = PB[v]; d[o + 3] = 255; } }
    x.putImageData(id, 0, 0); out[half] = c;
  }
  return out;
}
function bwFrom(base) {   // a canvas holding the page files -> a palette index per pixel
  const t = base.getContext('2d').getImageData(0, 0, W, H).data, bw = new Uint8Array(W * H);
  for (let i = 0, n = W * H; i < n; i++) bw[i] = pixelIndex(t, i * 4);
  return bw;
}
function displayCanvas(base, overlay) {  // a finished-looking spread (palette + paper); base: a canvas or a palette-index array
  const bw = base instanceof Uint8Array ? base : bwFrom(base), c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), id = x.createImageData(W, H), d32 = new Uint32Array(id.data.buffer), P = paperOn ? paper() : null;
  for (let i = 0, n = W * H; i < n; i++) { let v = bw[i]; if (overlay && overlay[i]) v = fromDiff(overlay[i]); d32[i] = P && !v ? P[i] : col32(v, i); }
  x.putImageData(id, 0, 0); return c;
}
// canvases on phones: iOS Safari has a cap on all canvases together (a few hundred MB) and draws them blank past it,
// counting each one until it's collected, which can be a long while. so big ones we're done with are let go at once,
// and on touch screens the small pictures for page turns are never more than about 3 megapixels
function freeCanvas(c) { if (c && c.width) { c.width = 0; c.height = 0; } }
const COARSE = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
const minScale = () => COARSE ? Math.max(1, Math.ceil(Math.sqrt(W * H / 3.2e6))) : 1;
// the same, made small (each s x s block averaged) for page turns: the flip only ever shows the spread at screen size
function previewCanvas(bw, overlay, s, withPaper = paperOn) {
  s = Math.max(1, s | 0);
  const w = Math.ceil(W / s), h = Math.ceil(H / s), P = withPaper ? paper() : null, acc = new Uint32Array(w * 3);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), id = x.createImageData(w, h), d = id.data;
  for (let by = 0; by < h; by++) {
    acc.fill(0); const ya = by * s, yb = Math.min(H, ya + s);
    for (let y = ya; y < yb; y++) {
      let i = y * W;
      for (let xx = 0; xx < W; xx++, i++) {
        let v = bw[i]; if (overlay) { const o = overlay[i]; if (o) v = fromDiff(o); }
        const col = P && (!v || v === WHITE) ? P[i] : v >= CARD ? col32(v, i) : PAL32[v], q = ((xx / s) | 0) * 3;   // (white: the paper shows)
        acc[q] += col & 255; acc[q + 1] += (col >>> 8) & 255; acc[q + 2] += (col >>> 16) & 255;
      }
    }
    for (let bx = 0; bx < w; bx++) {
      const n = (yb - ya) * (Math.min(W, bx * s + s) - bx * s), q = bx * 3, o = (by * w + bx) * 4;
      d[o] = acc[q] / n; d[o + 1] = acc[q + 1] / n; d[o + 2] = acc[q + 2] / n; d[o + 3] = 255;
    }
  }
  x.putImageData(id, 0, 0); return c;
}

// the desk behind the page while drawing: the real cover's marble (marble.webp), recoloured to your two colours,
// drifting and breathing very slowly. One texture lookup per pixel, so it's cheap.
function marble(canvas, url) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false }); if (!gl) return null;
  const vs = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  // an inkblot: the marble folded down the middle (cx: where the fold sits, as a fraction of the width).
  // The marble drifts slowly under the fold, round a wide loop, so blobs meeting the fold join their own
  // reflection and part again; and it swells outward from the centre and settles back (starting zoomed
  // out, at its finest, each time it first appears). One unbroken
  // pattern the whole time: nothing fades, nothing switches, it never repeats a beat.
  const fs = `precision mediump float;uniform sampler2D tex;uniform float sc;uniform float t;uniform vec2 res;uniform float cx;uniform vec3 c1;uniform vec3 c2;
void main(){vec2 p=(gl_FragCoord.xy-vec2(res.x*cx,res.y*.5))/sc;
 p.x=abs(p.x);
 float z=exp2(-.35+.35*cos(t*.21));
 vec2 o=vec2(.37,.61)+vec2(.55*sin(t*.031)+.2*sin(t*.077),.45*cos(t*.023)+.2*sin(t*.059));
 vec2 w=.012*vec2(sin(p.y*5.3+t*.23),cos(p.x*4.7+t*.19));
 gl_FragColor=vec4(mix(c1,c2,smoothstep(.42,.58,texture2D(tex,p*z+o+w).r)),1.);}`;
  const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = (k) => gl.getUniformLocation(pr, k), usc = U('sc'), ut = U('t'), ures = U('res'), ucx = U('cx'), u1 = U('c1'), u2 = U('c2');
  let ready = false, t0 = null; const img = new Image();
  img.onload = () => {
    const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    ready = true;
  };
  img.src = url;
  return {
    get ready() { return ready; }, get t0() { return t0; }, set t0(v) { t0 = v; },
    draw(time, a, b, scale, cx = 0.5) { // a, b: palette indices; scale: device pixels per texture repeat; cx: the fold
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (!ready) { gl.clearColor(PR[a] / 255, PG[a] / 255, PB[a] / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT); return; }
      if (t0 === null) t0 = time;
      gl.uniform1f(usc, scale); gl.uniform1f(ut, time - t0); gl.uniform2f(ures, canvas.width, canvas.height); gl.uniform1f(ucx, cx);
      gl.uniform3f(u1, PR[a] / 255, PG[a] / 255, PB[a] / 255); gl.uniform3f(u2, PR[b] / 255, PG[b] / 255, PB[b] / 255); gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
let paperOn = true; try { paperOn = localStorage.getItem('composition-paper') !== 'off'; } catch (e) {}
const histories = new Map();   // spread key -> {undoS, redoS}, lives for the page session

const CSS = `
#paint-root{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;position:fixed;inset:0;z-index:5000;display:flex;flex-direction:column;background:#fff;color:#000;
  font:13px/1.2 Monaco,'Courier New',ui-monospace,monospace;-webkit-user-select:none;user-select:none;touch-action:none}
#paint-root *{box-sizing:border-box}
#paint-root .mbar{height:28px;flex:none;display:flex;align-items:stretch;border-bottom:2px solid #000;background:#fff;position:relative;z-index:30}
#paint-root .mbar .m{padding:0 11px;display:flex;align-items:center;cursor:var(--cur-arrow);font-weight:bold;position:relative;white-space:nowrap}
#paint-root .mbar .m.open,#paint-root .mbar .m:hover{background:#000;color:#fff}
#paint-root .mbar .m svg.face{width:22px;height:20px;display:block}
#paint-root .mbar .sp{flex:1}
#paint-root .mbar .title{align-self:center;padding:0 10px;opacity:.6;font-weight:normal}
#paint-root .mbar .status{align-self:center;padding:0 12px;font-weight:normal;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}
#paint-root .mbar .status.warn{font-weight:bold}
#paint-root .mbar .status.busy{opacity:.55}
#paint-root .mbar .badge{align-self:center;flex:none;margin-left:8px;padding:1px 8px;border-radius:9px;background:#ff2d95;color:#fff;font-weight:bold;font-size:11px;line-height:16px;white-space:nowrap;cursor:default}
#paint-root.phone .mbar .badge{display:none}
#paint-root .mbar button.done{white-space:nowrap;border:1px solid #000;background:#fff;font:inherit;font-weight:bold;margin:2px 4px;padding:0 12px;border-radius:3px;cursor:var(--cur-point)}
#paint-root .mbar button.done:hover{background:#000;color:#fff}
#paint-root .menu{position:absolute;top:100%;left:0;min-width:210px;background:#fff;border:1px solid #000;box-shadow:3px 3px 0 #000;color:#000;z-index:40;font-weight:normal;padding:2px 0}
#paint-root .menu div{padding:5px 22px 5px 24px;display:flex;justify-content:space-between;gap:18px;position:relative}
#paint-root .menu div:hover:not(.dis):not(.sep):not(.menu),#paint-root .menu .hassub.on{background:#000;color:#fff}
#paint-root .menu .dis{opacity:.35}
#paint-root .menu .sep{padding:0;border-top:1px dotted #000;margin:3px 0;height:0}
#paint-root .menu .ck:before{content:'\\2713';position:absolute;left:7px}
#paint-root .menu .k{opacity:.6}
#paint-root .mid{flex:1;display:flex;min-height:0}
#paint-root .tools{flex:none;width:92px;border-right:2px solid #000;padding:6px 5px;overflow-y:auto;overflow-x:hidden;background:#fff}
#paint-root .tgrid{display:grid;grid-template-columns:repeat(2,40px);gap:0;border:2px solid #000;width:84px;margin:0 auto;background:#fff}
#paint-root .t{width:40px;height:40px;display:flex;align-items:center;justify-content:center;border:1px solid #000;margin:-1px 0 0 -1px;cursor:var(--cur-point);background:#fff}
#paint-root .t svg{width:30px;height:30px;stroke:#000;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
#paint-root .t.on{background:#000}
#paint-root .shapepop{position:fixed;z-index:45;display:grid;grid-template-columns:repeat(3,40px);padding:1px 0 0 1px;border:1px solid #000;background:#fff;box-shadow:3px 3px 0 #000}
#paint-root .shapepop.hide{display:none}
@media (max-width:720px){#paint-root .shapepop{grid-template-columns:repeat(3,32px)}#paint-root .shapepop .t{width:32px;height:32px}}
#paint-root .t.on svg{stroke:#fff}
#paint-root .t.on svg .f{fill:#fff}
#paint-root .t svg .f{fill:#000;stroke:none}
#paint-root .t svg .bgf,#paint-root .pt svg .bgf{fill:#fff}#paint-root .t.on svg .bgf,#paint-root .pt.on svg .bgf{fill:#000}
#paint-root .opt{border:2px solid #000;margin:8px auto 0;width:84px;background:#fff}
#paint-root .opt .lw{height:15px;display:flex;align-items:center;padding:0 8px;cursor:var(--cur-point);border-bottom:1px solid #000}
#paint-root .opt .lw:last-child{border:none}
#paint-root .opt .lw i{display:block;width:100%;background:#000}
#paint-root .opt .lw.on{background:#000}
#paint-root .opt .lw.on i{background:#fff}
#paint-root .curpat{margin:8px auto 0;width:84px;height:46px;border:2px solid #000;display:block;image-rendering:pixelated}
#paint-root .brushbtn{margin:8px auto 0;width:84px;height:40px;border:2px solid #000;display:flex;align-items:center;justify-content:center;cursor:var(--cur-point);background:#fff}
#paint-root .shapebtn{margin:8px auto 0;width:84px;height:32px;border:2px solid #000;display:flex;align-items:center;justify-content:center;cursor:var(--cur-point);background:#fff;font-size:11px;font-weight:bold}
#paint-root .stage{flex:1;position:relative;min-width:0;background:#777;overflow:hidden}
#paint-root canvas.desk{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}
#paint-root.reading .stage{background:#fff}
#paint-root.reading canvas.desk{display:none}
#paint-root.reading .mbar,#paint-root.reading .tools,#paint-root.reading .pats,#paint-root.reading .pager .ed{display:none}
#paint-root:not(.reading) .rclose{display:none}
#paint-root .pager button.pgfull{display:flex;align-items:center;justify-content:center;min-width:40px}
#paint-root .pager button.pgfull svg{width:15px;height:15px;display:block}
#paint-root .mbar button.fs{padding:0 7px;margin-right:0;display:flex;align-items:center}
#paint-root .mbar button.close{padding:0 8px;display:flex;align-items:center}
#paint-root .mbar button.close svg{width:13px;height:15px;display:block}
#paint-root .mbar button.close:hover svg rect:first-child{fill:#000}
#paint-root .mbar button.fs svg{width:13px;height:13px;display:block}
#paint-root .mbar button.fs:hover{background:#000;color:#fff}
#paint-root.reading .stage canvas.view{cursor:var(--cur-point)}
#paint-root .rclose{position:absolute;top:calc(12px + env(safe-area-inset-top));right:calc(12px + env(safe-area-inset-right));z-index:15;width:38px;height:38px;border:1px solid #000;background:#fff;color:#000;border-radius:3px;font:inherit;font-weight:bold;font-size:15px;cursor:var(--cur-point);box-shadow:2px 2px 0 #000}
#paint-root .rclose:hover{background:#000;color:#fff}
#paint-root .stage canvas.view{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:var(--cur-cross)}
#paint-root .stage canvas.view.hand{cursor:var(--cur-hand)}
#paint-root .stage canvas.view.rot{cursor:var(--cur-spin)}
#paint-root .stage canvas.view.zoom{cursor:var(--cur-zoomin)}
#paint-root .stage canvas.view.pick{cursor:var(--cur-cross)}
#paint-root .dlg p.askmsg{margin:0 0 4px;max-width:320px;line-height:1.35}
#paint-root .stage canvas.view.zoom.out{cursor:var(--cur-zoomout)}
#paint-root .stage canvas.view.move{cursor:var(--cur-move)}
#paint-root .prev{position:absolute;top:10px;right:10px;border:2px solid #000;background:#fff;box-shadow:3px 3px 0 #000;display:none;image-rendering:pixelated}
#paint-root .prev.on{display:block}
#paint-root input,#paint-root textarea{-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}
#paint-root .ptools,#paint-root .pside{display:none}
#paint-root.phone .mbar,#paint-root.phone .tools,#paint-root.phone .pats{display:none}
#paint-root.phone{--e:4px;--b:38px;--g:5px}#paint-root.phone.fs{--e:14px}
#paint-root.phone .ptools,#paint-root.phone .pside{scrollbar-width:none}#paint-root.phone .ptools::-webkit-scrollbar,#paint-root.phone .pside::-webkit-scrollbar{display:none}   /* (no scrollbar: it all fits, and if it ever doesn't it still scrolls) */
#paint-root.phone:not(.reading) .ptools,#paint-root.phone:not(.reading) .pside{display:flex;flex-direction:column;align-items:center;gap:var(--g);flex:none;background:#fff;box-sizing:content-box;width:calc(var(--b) + 10px);padding:calc(4px + var(--e)) 0;overflow:auto}
#paint-root.phone:not(.reading) .ptools{border-right:1px solid #000;padding-left:max(var(--e),env(safe-area-inset-left))}
#paint-root.phone:not(.reading) .pside{border-left:1px solid #000;padding-right:max(var(--e),env(safe-area-inset-right))}
#paint-root .pt{width:var(--b,38px);height:var(--b,38px);flex:none;border:1px solid #000;background:#fff;border-radius:3px;display:flex;align-items:center;justify-content:center;padding:0;color:#000;touch-action:none;-webkit-user-select:none;user-select:none}
#paint-root .pt svg{width:24px;height:24px;stroke:#000;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
#paint-root .pt svg .f{fill:#000;stroke:none}
#paint-root .pt.on,#paint-root .pt.open{background:#000}#paint-root .pt.open .pmore{color:#fff}#paint-root .pt.on svg{stroke:#fff}#paint-root .pt.on svg .f{fill:#fff}
#paint-root .pt canvas{display:block;border:1px solid #000;pointer-events:none}
#paint-root .pt i{display:block;border-radius:50%;background:#000;pointer-events:none}
#paint-root .pcol{background:linear-gradient(var(--fg),var(--fg)) 5px 5px/20px 20px no-repeat,linear-gradient(#000,#000) 4px 4px/22px 22px no-repeat,linear-gradient(var(--bg),var(--bg)) 13px 13px/20px 20px no-repeat,linear-gradient(#000,#000) 12px 12px/22px 22px no-repeat,#fff}   /* (the outside colour in front, the inside one behind) */
#paint-root .pmore{font-size:20px;line-height:1;pointer-events:none}
#paint-root .pgap{flex:1;min-height:0;min-width:0}
#paint-root .pur{display:flex;flex-direction:column;gap:var(--g);flex:none}#paint-root .pur.split{flex-direction:row;gap:3px}#paint-root .pur.split .pt{width:calc((var(--b,38px) - 3px) / 2)}#paint-root .pur.split .pt svg{width:18px;height:18px}   /* (side by side only when the column's too short for both) */
#paint-root .ppop{position:fixed;z-index:80;background:#fff;border:1px solid #000;box-shadow:3px 3px 0 #000;border-radius:3px;padding:3px 0;max-height:calc(100dvh - 12px);overflow:auto;font:13px Monaco,Menlo,Consolas,ui-monospace,monospace;color:#000}
#paint-root .ppop .prow{padding:8px 14px 8px 26px;position:relative;white-space:nowrap}
#paint-root .ppop .prow:active{background:#000;color:#fff}
#paint-root .ppop .prow.ck:before{content:'\\2713';position:absolute;left:9px}
#paint-root .ppop.pgrid2{display:grid;grid-template-columns:repeat(6,30px);gap:4px;padding:6px}
#paint-root .ppop.pgrid2 i{width:30px;height:30px;border:1px solid #000;display:block;touch-action:none}
#paint-root .ppop.pgrid2 i.on{outline:3px solid #000;outline-offset:1px}
#paint-root .ppop.pgrid2 i.onbg{outline:2px dashed #000;outline-offset:1px}
#paint-root .ppop .phint{grid-column:1/-1;font-size:10px;color:#666;text-align:center}
#paint-root .ppop.ppats{display:grid;grid-template-columns:repeat(6,30px);gap:3px;padding:6px;max-width:220px}
#paint-root .ppop.ppats canvas{border:1px solid #000;display:block}
#paint-root .ppop.ppats canvas.on{outline:3px solid #000;outline-offset:1px}
#paint-root .ppop.pbrush{display:grid;grid-template-columns:repeat(6,30px);gap:3px;padding:6px;max-width:220px;max-height:calc(100vh - 16px);overflow-y:auto}
#paint-root .ppop.pbrush canvas{border:1px solid #000;display:block;image-rendering:pixelated;width:30px;height:30px;box-sizing:border-box}
#paint-root .ppop.pbrush canvas.on{outline:3px solid #000;outline-offset:1px}
#paint-root .ppop.pshapes{display:grid;grid-template-columns:repeat(3,38px);gap:5px;padding:6px}
#paint-root .ppop.pshapes .pstyle{grid-column:1/-1;padding:7px 4px 3px;text-align:center}
#paint-root .ppop.ptext{min-width:200px;padding-bottom:6px}
#paint-root .ppop .phead{padding:6px 12px 2px;font-size:10px;color:#777;letter-spacing:.06em}
#paint-root .ppop .psizes{display:flex;flex-wrap:wrap;gap:4px;padding:3px 10px;max-width:210px}
#paint-root .ppop .psz{border:1px solid #000;background:#fff;color:#000;font:12px Monaco,Menlo,Consolas,ui-monospace,monospace;padding:4px 6px;border-radius:3px;min-width:30px}
#paint-root .ppop .psz.on{background:#000;color:#fff}
#paint-root.phone .pager{display:none}
#paint-root .ptop,#paint-root .pnumbox,#paint-root .plink{display:none}
#paint-root.phone.reading .ptop{display:flex;flex-direction:column;gap:var(--g);position:absolute;right:calc(5px + max(var(--e),env(safe-area-inset-right)));bottom:calc(4px + var(--e));z-index:16}   /* (just where the editing column's last three are) */
#paint-root.phone .pnumbox{display:flex;align-items:center;position:absolute;left:50%;transform:translateX(-50%);bottom:calc(12px + var(--e));z-index:16;background:rgba(255,255,255,.85);border:1px solid #000;border-radius:3px;padding:3px 8px;font:13px Monaco,Menlo,Consolas,ui-monospace,monospace}
#paint-root.phone .pnumbox .pglabel{display:flex;align-items:center;gap:2px;padding:0 2px}
#paint-root.phone .pnumbox>button{border:none;background:none;color:#000;font:11px Monaco,Menlo,Consolas,ui-monospace,monospace;padding:7px 10px;margin:-3px 0;cursor:var(--cur-point);touch-action:manipulation}
#paint-root.phone .pnumbox>button:first-child{margin-left:-8px;border-right:1px solid rgba(0,0,0,.2)}#paint-root.phone .pnumbox>button:last-child{margin-right:-8px;border-left:1px solid rgba(0,0,0,.2)}
#paint-root.phone .pnumbox>button:disabled{opacity:.25}#paint-root.phone .pnumbox>button:active:not(:disabled){background:#000;color:#fff}
#paint-root.phone .pnumbox .pgnum{font:inherit;width:2.4em;text-align:center;color:#000;background:transparent;border:none;border-bottom:1.5px dashed rgba(0,0,0,.35);padding:0;outline:none}
#paint-root.phone .pnumbox .pgtot{white-space:pre}
#paint-root.phone .plink{display:none;position:absolute;left:calc(8px + max(var(--e),env(safe-area-inset-left)));bottom:calc(15px + var(--e));z-index:16;font:11px Monaco,Menlo,Consolas,ui-monospace,monospace;color:rgba(0,0,0,.55);text-decoration:none;background:rgba(255,255,255,.7);padding:2px 5px;border-radius:3px}
#paint-root .ppop.pabout{padding:12px 16px;font:13px Monaco,Menlo,Consolas,ui-monospace,monospace;display:flex;flex-direction:column;gap:8px}
#paint-root .ppop.pabout a{color:#000}
#paint-root .ppop.pabout{max-width:min(300px,calc(100vw - 24px))}#paint-root .ppop.pabout .pabd{white-space:pre-wrap;line-height:1.4}
#paint-root .dlg .babt{margin:0 0 6px;font-weight:bold}#paint-root .dlg .babd{margin:0 0 12px;white-space:pre-wrap;line-height:1.45;max-width:340px}#paint-root .dlg .babl{color:#000;font-size:12px}#paint-root .dlg .babf{margin:0 0 12px;font-size:11px;opacity:.6;max-width:340px;white-space:pre-line;line-height:1.5}#paint-root .ppop.pabout .pabf{font-size:11px;opacity:.6;white-space:pre-line;line-height:1.5}
#paint-root .dlg label.blook{display:flex;gap:6px;align-items:flex-start;font-size:12px;margin:2px 0 8px;cursor:var(--cur-point)}#paint-root .dlg label.blook input{margin:1px 0 0}
#paint-root .dlg textarea.babout{display:block;width:100%;box-sizing:border-box;margin:10px 0 4px;font:inherit;font-size:12px;line-height:1.4;border:1px solid #000;border-radius:3px;padding:6px;resize:vertical}
#paint-root.phone:not(.reading) .pager button.pgfull{display:none}
#paint-root.phone:not(.reading) .pager button.pgfull+button{border-left:none}
@media (orientation:portrait){
#paint-root.phone .mid{flex-direction:column}
#paint-root .pur{flex-direction:row}
#paint-root.phone:not(.reading) .ptools,#paint-root.phone:not(.reading) .pside{flex-direction:row;width:auto;height:calc(var(--b) + 10px);padding:0 calc(6px + var(--e));justify-content:flex-start}
#paint-root.phone:not(.reading) .ptools{border-right:none;border-bottom:1px solid #000;padding-top:max(var(--e),env(safe-area-inset-top))}
#paint-root.phone:not(.reading) .pside{border-left:none;border-top:1px solid #000;padding-bottom:max(var(--e),env(safe-area-inset-bottom))}
#paint-root.phone.reading .ptop{flex-direction:row;right:calc(6px + var(--e));bottom:calc(5px + max(var(--e),env(safe-area-inset-bottom)))}   /* (just where the bottom row's last three are) */
#paint-root.phone .pnumbox{bottom:calc(11px + max(var(--e),env(safe-area-inset-bottom)))}
#paint-root.phone.reading .pnumbox{left:calc(8px + max(var(--e),env(safe-area-inset-left)));transform:none}   /* (upright, reading: to the left, clear of the buttons in the corner) */
#paint-root.phone .plink{bottom:calc(15px + max(var(--e),env(safe-area-inset-bottom)))}}
#paint-root .turncard{display:none;position:absolute;inset:0;z-index:70;background:rgba(255,255,255,.82);align-items:center;justify-content:center}
#paint-root .turncard.on{display:flex}
#paint-root .turncard .tc{background:#fff;border:1px solid #000;box-shadow:4px 4px 0 #000;border-radius:3px;padding:18px 22px 14px;text-align:center;max-width:240px}
#paint-root .turncard svg{width:72px;height:72px;display:block;margin:0 auto 6px}
#paint-root .turncard .ph{transform-origin:32px 28px;animation:turnph 3.2s infinite}
@keyframes turnph{0%{transform:rotate(0);opacity:1;animation-timing-function:cubic-bezier(.45,0,.25,1)}18%{transform:rotate(0);animation-timing-function:cubic-bezier(.45,0,.25,1)}52%{transform:rotate(-90deg);opacity:1}80%{transform:rotate(-90deg);opacity:1}90%{transform:rotate(-90deg);opacity:0}91%{transform:rotate(0);opacity:0}100%{transform:rotate(0);opacity:1}}
#paint-root .turncard p{margin:0 0 4px;font:15px/1.35 Monaco,Menlo,Consolas,ui-monospace,monospace}
#paint-root .turncard small{display:block;margin:0 0 12px;font:11px/1.35 Monaco,Menlo,Consolas,ui-monospace,monospace;color:#555}
#paint-root .turncard button{border:none;background:none;font:12px Monaco,Menlo,Consolas,ui-monospace,monospace;color:#555;text-decoration:underline;padding:4px;cursor:var(--cur-point)}
@media (prefers-reduced-motion:reduce){#paint-root .turncard .ph{animation:none}}
#paint-root .menu .menu{display:block;position:absolute;padding:2px 0;left:100%;margin-left:-1px;min-width:150px;max-height:calc(100dvh - 60px);overflow-y:auto}   /* (a menu inside a menu, beside it) */
#paint-root .pats{flex:none;border-top:2px solid #000;background:#fff;padding:5px;display:flex;overflow-x:auto;gap:0}
#paint-root .pgrid{display:grid;grid-auto-flow:column;grid-template-rows:repeat(2,26px);grid-auto-columns:34px;border:2px solid #000;flex:none}
#paint-root .pgrid canvas{width:34px;height:26px;display:block;border:1px solid #000;margin:-1px 0 0 -1px;image-rendering:pixelated;cursor:var(--cur-point)}
#paint-root .pgrid canvas.on{outline:3px solid #000;outline-offset:-4px;position:relative;z-index:2;box-shadow:inset 0 0 0 5px #fff}
#paint-root .tray{position:absolute;top:0;right:0;bottom:0;width:236px;background:#fff;border-left:2px solid #000;z-index:20;display:none;flex-direction:column}
#paint-root .tray.on{display:flex}
#paint-root .tray .th{padding:6px 8px;border-bottom:2px solid #000;font-weight:bold;display:flex;justify-content:space-between;align-items:center}
#paint-root .layers{position:absolute;top:10px;left:10px;z-index:18;width:196px;background:#fff;border:1px solid #000;box-shadow:3px 3px 0 #000;border-radius:3px;overflow:hidden;font-size:12px}
#paint-root.reading .layers,#paint-root .layers.hide{display:none}
#paint-root .layers .lhead{display:flex;align-items:center;border-bottom:1px solid #000;font-weight:bold}
#paint-root .layers .lhead .lttl{flex:1;padding:4px 8px;cursor:var(--cur-hand);-webkit-user-select:none;user-select:none}
#paint-root .layers .lhead .lttl:active{cursor:var(--cur-grab)}
#paint-root .layers .lhead button.lx{border-left:none;border-right:1px solid #000}
#paint-root .layers.flash{animation:lflash .5s}
@keyframes lflash{0%,100%{box-shadow:3px 3px 0 #000}50%{box-shadow:0 0 0 4px #ffd21f,3px 3px 0 #000}}
#paint-root .layers .lgrip{width:12px;font-size:9px;letter-spacing:-2px;opacity:.4;cursor:var(--cur-hand);text-align:center}
#paint-root .layers .lrow.page .lname{font-style:italic}
#paint-root .layers .lrow.drag{position:relative;z-index:2;box-shadow:0 2px 8px rgba(0,0,0,.35);background:#fff;color:#000}
#paint-root .layers .lrow.gapabove{box-shadow:inset 0 3px 0 #000}
#paint-root .layers .lrow.gapbelow{box-shadow:inset 0 -3px 0 #000}
#paint-root .fillbtn{white-space:nowrap;font-size:10px;letter-spacing:-.2px}
#paint-root .layerbtn{margin:8px auto 0;width:84px;height:32px;border:2px solid #000;display:flex;align-items:center;justify-content:center;gap:5px;padding:0 4px;cursor:var(--cur-point);background:#fff;font-size:11px;font-weight:bold;box-sizing:border-box}
#paint-root .layerbtn svg{width:15px;height:13px;flex:none}
#paint-root .layerbtn span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#paint-root .layerbtn.open{background:#000;color:#fff}
#paint-root .layerbtn.open svg path{stroke:#fff}
#paint-root .layerbtn.open svg path:first-child{fill:#000}
#paint-root .layers .lhead button{border:none;border-left:1px solid #000;background:#fff;font:inherit;width:26px;height:24px;cursor:var(--cur-point);padding:0;color:#000}
#paint-root .layers .lhead button:hover:not(:disabled){background:#000;color:#fff}
#paint-root .layers .lhead button:disabled{opacity:.3;cursor:var(--cur-arrow)}
#paint-root .layers .llist{max-height:180px;overflow-y:auto}
#paint-root .layers .lrow{display:flex;align-items:center;gap:2px;padding:2px 4px;cursor:var(--cur-point);border-bottom:1px solid rgba(0,0,0,.15)}
#paint-root .layers .lrow:last-child{border-bottom:none}
#paint-root .layers .lrow.on{background:#000;color:#fff}
#paint-root .layers .lrow.off .lname{opacity:.45}
#paint-root .layers .lic{border:none;background:none;color:inherit;width:24px;height:20px;padding:2px;cursor:var(--cur-point);display:flex;align-items:center;justify-content:center}
#paint-root .layers .lic svg{width:16px;height:12px;display:block}
#paint-root .layers .lname{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:2px 4px;font:inherit;border:none;background:none;color:inherit;outline:none;-webkit-user-select:text;user-select:text}
#paint-root .layers input.lname{background:#fff;color:#000;border:1px solid #000}
#paint-root .bookdlg{min-width:280px}
#paint-root .bookdlg p{margin:0 0 10px}
#paint-root .bookdlg .berr{color:#c00;margin:6px 0 0;min-height:1em}
#paint-root .bookdlg input.shareurl{width:100%;box-sizing:border-box;font:13px ui-monospace,Menlo,Consolas,monospace;border:1px solid #000;border-radius:3px;padding:6px 8px;margin:4px 0;-webkit-user-select:text;user-select:text}
#paint-root .bookdlg p.berr:not(:empty){color:#24307d}
#paint-root .bookdlg input.btitle{width:100%;box-sizing:border-box;font:600 24px Caveat,cursive;color:#24307d;border:none;border-bottom:2px solid #000;padding:4px 2px;outline:none;-webkit-user-select:text;user-select:text}
#paint-root .bookdlg .blist{max-height:50vh;overflow-y:auto;border:1px solid #000;border-radius:3px}
#paint-root .bookdlg .brow{display:flex;align-items:center;gap:8px;padding:6px 10px;cursor:var(--cur-point);border-bottom:1px solid rgba(0,0,0,.15)}
#paint-root .bookdlg .brow:last-child{border-bottom:none}
#paint-root .bookdlg .brow:hover{background:#000;color:#fff}
#paint-root .bookdlg .brow.on .bname{font-weight:bold}
#paint-root .bookdlg .btxt{flex:1;min-width:0;display:flex;flex-direction:column}
#paint-root .bookdlg .bname{font:600 20px Caveat,cursive;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.15}
#paint-root .bookdlg .binfo{font-size:11px;opacity:.6}
#paint-root .bookdlg .bsort{display:flex;align-items:center;gap:6px;margin:0 0 8px;font-size:12px}
#paint-root .bookdlg .bsort span{opacity:.6;margin-right:2px}
#paint-root .bookdlg .bsort button{border:1px solid #000;background:#fff;font:inherit;font-size:12px;padding:2px 8px;border-radius:3px;cursor:var(--cur-point);font-weight:normal}
#paint-root .bookdlg .bsort button.on{background:#000;color:#fff}
#paint-root .bookdlg .bdel{border:none;background:none;cursor:var(--cur-point);font-size:14px;padding:2px 4px;color:inherit}
#paint-root .pdfopts p{margin:0 0 10px;line-height:1.7}
#paint-root .pdfopts input{margin:0 6px 0 0;vertical-align:-1px}
#paint-root .tray .sz span{flex:1;text-align:center;padding:5px 0;cursor:var(--cur-point);border-right:1px solid #000}
#paint-root .tray .sz span:last-child{border:none}
#paint-root .tray .sz span.on{background:#000;color:#fff}
#paint-root .tray .grid{flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(3,1fr);gap:0;align-content:start}
#paint-root .tray .grid div{aspect-ratio:1;border:1px solid #000;margin:-1px 0 0 -1px;display:flex;align-items:center;justify-content:center;cursor:var(--cur-point);background:#fff}
#paint-root .tray .grid div.on{outline:3px solid #000;outline-offset:-4px}
#paint-root .tray .grid i,#paint-root .tray .grid canvas{display:block;background-repeat:no-repeat}
#paint-root .tray .grid div.mine{position:relative}#paint-root .tray .grid div.mine img{max-width:58px;max-height:58px;image-rendering:pixelated}
#paint-root .tray .grid div.mine b{position:absolute;top:1px;right:3px;font-weight:normal;font-size:13px;line-height:1;opacity:.45}#paint-root .tray .grid div.mine b:hover{opacity:1}
#paint-root .modal{position:absolute;inset:0;background:rgba(0,0,0,.35);z-index:60;display:flex;align-items:center;justify-content:center}
#paint-root .dlg{background:#fff;border:1px solid #000;box-shadow:4px 4px 0 #000;padding:14px;max-width:92vw;max-height:calc(100% - 16px);overflow-y:auto;box-sizing:border-box;overscroll-behavior:contain}
#paint-root .dlg h4{margin:0 0 10px;font-size:13px}
#paint-root .dlg .row{display:flex;gap:8px;margin-top:12px;justify-content:flex-end}
#paint-root .dlg button{border:1px solid #000;background:#fff;font:inherit;font-weight:bold;padding:4px 14px;border-radius:3px;cursor:var(--cur-point)}
#paint-root .dlg button:hover{background:#000;color:#fff}
#paint-root .pedit{display:grid;grid-template-columns:repeat(8,26px);gap:0;border:2px solid #000;width:max-content}
#paint-root .pedit i{width:26px;height:26px;border:1px solid #888;background:#fff;display:block;cursor:var(--cur-point)}
#paint-root .pedit i.b{background:#000}
#paint-root .pedit.big i{width:16px;height:16px}
#paint-root .bshapes{display:grid;grid-template-columns:repeat(6,46px);border:2px solid #000;width:max-content}
#paint-root .bshapes div{width:46px;height:46px;border:1px solid #000;margin:-1px 0 0 -1px;display:flex;align-items:center;justify-content:center;cursor:var(--cur-point)}
#paint-root .bshapes div.on{background:#000}
#paint-root .bshapes canvas{image-rendering:pixelated}
#paint-root .bshapes div.on canvas{filter:invert(1)}
#paint-root textarea.txt{position:absolute;z-index:25;background:rgba(255,255,255,.6);border:1px dashed #000;outline:none;resize:none;overflow:hidden;color:#000;padding:0;margin:0;white-space:pre;-webkit-user-select:text;user-select:text}
#paint-root .toast{position:absolute;left:50%;top:2px;min-height:24px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;text-align:center;transform:translateX(-50%);background:#000;color:#fff;padding:4px 12px;line-height:1.35;border-radius:3px;z-index:60;font-size:12px;width:max-content;max-width:min(calc(100vw - 24px),560px);pointer-events:none;opacity:0;transition:opacity .25s}   /* (a long one goes onto more lines, never cut off) */
#paint-root.reading .toast{top:calc(40px + env(safe-area-inset-top))}   /* (below the links in the corners) */
#paint-root .toast.on{opacity:1}#paint-root .flies{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1}#paint-root .flies svg{position:absolute;left:0;top:0;overflow:visible;will-change:transform}
#paint-root .riffle{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:62;background:#fff;color:#000;border:1.5px solid #000;border-radius:4px;padding:10px 18px 12px;min-width:150px;text-align:center;font:12px Monaco,Menlo,Consolas,ui-monospace,monospace;pointer-events:none;opacity:0;transition:opacity .12s}
#paint-root .riffle.on{opacity:1}
#paint-root .riffle b{display:block;font-size:34px;line-height:1.15;font-weight:normal}
#paint-root .riffle i{display:block;position:relative;height:6px;margin-top:8px;border:1px solid #000;border-radius:3px;overflow:hidden}
#paint-root .riffle i::after{content:'';position:absolute;left:0;top:0;bottom:0;width:var(--p,0%);background:#000}
#paint-root{animation:paint-in .35s ease both}
#paint-root.closing{animation:paint-out .3s ease both;pointer-events:none}
@keyframes paint-in{from{opacity:0}to{opacity:1}}
@keyframes paint-out{from{opacity:1}to{opacity:0}}
#paint-root .fgbg{position:relative;width:52px;height:52px;flex:none;margin-right:8px;align-self:center}
#paint-root .fgbg i{position:absolute;width:32px;height:32px;border:2px solid #000;display:block;cursor:var(--cur-point)}
#paint-root .fgbg i.fg{left:0;top:0;z-index:2;box-shadow:0 0 0 2px #fff}
#paint-root .fgbg i.bg{right:0;bottom:0}
#paint-root .fgbg b{position:absolute;right:0;top:0;font-size:12px;line-height:1;cursor:var(--cur-point);padding:1px}
#paint-root .cgrid{display:grid;grid-auto-flow:column;grid-template-rows:repeat(2,26px);grid-auto-columns:26px;border:2px solid #000;flex:none;margin-right:8px}
#paint-root .cgrid i{width:26px;height:26px;display:block;border:1px solid #000;margin:-1px 0 0 -1px;cursor:var(--cur-point);position:relative}
#paint-root .cgrid i.on:after{content:'';position:absolute;inset:5px;border:2px solid #fff;outline:2px solid #000}
#paint-root .cgrid i.onbg:before{content:'';position:absolute;right:2px;bottom:2px;width:6px;height:6px;background:#fff;border:1px solid #000}
#paint-root .pager{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);display:flex;align-items:stretch;background:#fff;border:1px solid #000;box-shadow:3px 3px 0 #000;z-index:15;border-radius:3px;overflow:hidden}
#paint-root .pager{font:14px/1 Monaco,Menlo,Consolas,ui-monospace,monospace}
#paint-root .pager button.pgclose{display:flex;align-items:center;justify-content:center;min-width:42px}
#paint-root .pager button.pgclose svg{width:19px;height:21px;display:block}
#paint-root .pager button.pgclose:hover svg rect:first-child{fill:#000}
#paint-root .pager button{border:none;background:#fff;font:inherit;font-weight:normal;font-size:15px;min-width:40px;height:34px;cursor:var(--cur-point);color:#000;padding:0 8px}
#paint-root .pager button+button,#paint-root .pager span+button,#paint-root .pager button+span{border-left:1px solid #000}
#paint-root .pager button:hover:not(:disabled){background:#000;color:#fff}
#paint-root .pager button:disabled{opacity:.3;cursor:var(--cur-arrow)}
#paint-root .pager span.pglabel{display:flex;align-items:center;padding:0 12px;white-space:nowrap;min-width:84px;justify-content:center;cursor:var(--cur-text);font-size:15px}
#paint-root .pager .pgnum{font:inherit;color:#000;background:transparent;border:none;border-bottom:1.5px dashed rgba(0,0,0,.35);border-radius:0;padding:1px 0;margin:0;text-align:center;outline:none;-webkit-user-select:text;user-select:text}
#paint-root .pager .pgnum:hover{border-bottom-color:#000}
#paint-root .pager .pgnum:focus{border-bottom:1.5px solid #000;background:#fff3a0}
#paint-root .pager .pgtot{white-space:pre}
@media (max-width:720px){#paint-root .tools{width:56px;padding:4px 2px}#paint-root .tgrid{grid-template-columns:repeat(2,24px);width:52px}#paint-root .t{width:24px;height:24px}#paint-root .t svg{width:19px;height:19px}#paint-root .opt,#paint-root .curpat,#paint-root .brushbtn,#paint-root .shapebtn{width:52px}#paint-root .tray{width:170px}#paint-root .mbar{font-size:12px}#paint-root .mbar .m{padding:0 5px}#paint-root .mbar .title{display:none}#paint-root .mbar button.done{padding:0 7px}#paint-root .mbar button.done .lg{display:none}#paint-root .pager button{min-width:34px}#paint-root .pager span{min-width:64px;padding:0 8px}}
`;

const ICONS = {
  lasso: '<path d="M6 11c-2-4 2-7 7-7s8 3 6 7-8 5-11 4" stroke-dasharray="2.5 2.2"/><path d="M8 15c0 3-1 4-3 6"/>',
  marquee: '<rect x="4" y="5" width="16" height="14" stroke-dasharray="2.5 2.2"/>',
  hand: '<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12m0-1.5V5a1.5 1.5 0 0 1 3 0v6m0-4.5a1.5 1.5 0 0 1 3 0V15c0 4-2 6-5 6-3 0-4-1-6-4l-2-3a1.5 1.5 0 0 1 2.5-1.5L8 13"/>',
  text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
  fill: '<path d="M3.6 11.4L11 4l7.6 7.6-6.3 6.3a2.2 2.2 0 0 1-3.1 0L3.6 14.5a2.2 2.2 0 0 1 0-3.1z"/><path d="M8.2 6.8C6.6 5.2 6.8 3 8.6 2.6s3.4 1 3.9 2.9"/>'
    + '<path d="M3.9 11.1h14.4" stroke-width="1.4"/><path d="M18.7 13.2c1.5 2 2.3 3.3 2.3 4.4a2.3 2.3 0 0 1-4.6 0c0-1.1.8-2.4 2.3-4.4z" class="f"/>',
  spray: '<rect x="5" y="10" width="7" height="11"/><path d="M7 10V7h3v3M8.5 7V4"/><circle cx="16" cy="6" r=".8" class="f"/><circle cx="19" cy="9" r=".8" class="f"/><circle cx="17" cy="11" r=".8" class="f"/><circle cx="20" cy="5" r=".8" class="f"/><circle cx="15" cy="9" r=".8" class="f"/>',
  brush: '<path d="M20 4c-5 1-9 5-10 9l3 3c4-1 8-5 7-12z"/><path d="M10 13c-3 0-5 2-5 5 0 1.5-1 2-2 3 4 1 8 0 8-5"/>',
  eraser: '<path d="M4 15l9-9 7 7-5 5H9z"/><path d="M8 11l7 7"/>',
  pencil: '<path d="M4 20l1-4 11-11 3 3L8 19z"/><path d="M14 7l3 3"/>',
  magnifier: '<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/><rect x="8" y="8" width="4" height="4" class="f"/>',
  line: '<path d="M4 20L20 4"/>',
  rect: '<rect x="4" y="6" width="16" height="12"/>',
  rrect: '<rect x="4" y="6" width="16" height="12" rx="5"/>',
  magic: '<path d="M4 20l10.5-10.5"/><path d="M16.8 2.6l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z" class="f"/><path d="M9.5 4.2v2.2M8.4 5.3h2.2M19.6 13v2.2M18.5 14.1h2.2"/>',
  tri: '<path d="M12 4.5l8.6 15H3.4z"/>',
  heart: '<path d="M12 20s-7.6-4.7-7.6-10.2A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.6 2.2C19.6 15.3 12 20 12 20z"/>',
  star: '<path d="M12 3.3l2.6 5.5 6 .8-4.4 4.1 1.1 6-5.3-2.9-5.3 2.9 1.1-6-4.4-4.1 6-.8z"/>',
  eyedrop: '<path class="f" d="M15.5 3.5a3 3 0 0 1 4.2 4.2l-2.4 2.4 1.2 1.2-1.6 1.6-6-6 1.6-1.6 1.2 1.2z"/><path d="M11.89 8.89L15.01 12.01 6.4 20.61 2.15 21.75 3.29 17.5z"/>',   // (the glass: the same on both sides of the dropper, meeting at the tip)
  oval: '<ellipse cx="12" cy="12" rx="8" ry="6"/>',
  stamp: '<circle cx="6.4" cy="6.9" r="3.3"/><circle cx="17.6" cy="6.9" r="3.3"/><circle class="bgf" cx="12" cy="13.6" r="7.6"/>'   // scorsby: the ears tuck behind the head (it's filled in over them)
    + '<circle class="f" cx="9.4" cy="12.6" r="1.25"/><circle class="f" cx="14.6" cy="12.6" r="1.25"/><circle class="f" cx="12" cy="15.3" r="1"/><path d="M9.9 17.1a2.3 2.3 0 0 0 4.2 0"/>',
};
// scorsby's face for the menu bar, in the site icon's colours
const SCORSBY_FACE = '<svg class="face" viewBox="46 60 1819 1646" aria-label="scorsby">'
  + '<circle cx="438" cy="452" r="392" fill="#05060a"/><circle cx="1473" cy="452" r="392" fill="#05060a"/><circle cx="955" cy="969" r="737" fill="#05060a"/>'
  + '<g fill="#00aeef"><circle cx="438" cy="452" r="296"/><circle cx="1473" cy="452" r="296"/><circle cx="955" cy="969" r="641"/></g>'
  + '<circle cx="694" cy="883" r="258" fill="#fff"/><circle cx="1211" cy="883" r="258" fill="#fff"/>'
  + '<circle cx="697" cy="883" r="114" fill="#05060a"/><circle cx="1214" cy="883" r="114" fill="#05060a"/>'
  + '<circle cx="955" cy="1096" r="124" fill="#ec2028"/><path d="M766 1254A191 191 0 0 0 1145 1254" fill="none" stroke="#05060a" stroke-width="84" stroke-linecap="round"/></svg>';
const TOOLS = [
  ['lasso', 'Lasso'], ['marquee', 'Selection'], ['magic', 'Magic select (click: a patch of one colour · Shift: add to it · Alt: that colour everywhere)'], ['hand', 'Grabber'],
  ['text', 'Text'], ['fill', 'Paint bucket (right-click: fill with the inside colour · Shift-click: fill with nothing, back to the paper)'], ['spray', 'Spray can'], ['brush', 'Brush'], ['eraser', 'Eraser'],
  ['magnifier', 'Zoom (click: in, Alt/right-click: out, drag: zoom to a box, double-click icon: fit)'],
  ['eyedrop', 'Eyedropper (click: outside colour, right-click: inside colour; Alt-click with a drawing tool does it too)'],
  ['line', 'Line'], ['shapes', 'Shapes'], ['stamp', 'Stickers'],
];
// the shapes, in the shapes button's panel (drag a box; Shift: a square / circle / equilateral / even one)
const SHAPES = [['rect', 'Rectangle'], ['rrect', 'Rounded rectangle'], ['oval', 'Oval'], ['tri', 'Triangle'], ['heart', 'Heart'], ['star', 'Star']];
const SHAPE_IDS = SHAPES.map(([id]) => id), isShape = (t) => SHAPE_IDS.includes(t);

const PATS = ['0000000000000000', 'ffffffffffffffff', 'aa55aa55aa55aa55', '8800220088002200', '8822882288228822', 'dd77dd77dd77dd77',
  'eeddbb77eeddbb77', '1122448811224488', '8844221188442211', 'ff000000ff000000', 'ff00ff00ff00ff00', 'ffff0000ffff0000',
  '8888888888888888', 'aaaaaaaaaaaaaaaa', 'cccccccccccccccc', 'f0f0f0f00f0f0f0f', 'ff808080ff080808', '8142241818244281',
  '55ff55ff55ff55ff', 'aa00aa00aa00aa00', '8000000008000000', '8040201008040201', '0102040810204080', '7e4242427e000000',
  '183c7effff7e3c18', 'ff818181818181ff', '6666666666666666', 'e0e0e0e0e0e0e0e0', '3c7effffffff7e3c', '0066ff66660066ff',
  '9966669999666699', 'ffaaffaaffaaffaa', '0ff0f00f0ff0f00f', '4400110044001100', 'fe82fa8ababeaa00', '8040200000020408',
  '81c3e7ffe7c38100', 'dfdfdfd8dfdfdf8d',
  // 16 x 16 ones (16 rows of 16 bits): room for shapes an 8 x 8 tile can't hold
  '018001800240024004200420081008101008100820042004400240028001ffff',   // triangles
  '00000180018003c003c007e007e00ff00ff01ff81ff83ffc3ffc7ffe7ffeffff',   // solid triangles
  '0180018001800e70700e800180018001800180018001700e0e70018001800180',   // honeycomb
  '818003c226600c381818302c6206c083c0836206302c18180c38266003c28180',   // argyle
  '003c00ff81e3e381ff003c0000000000003c00ff81e3e381ff003c0000000000',   // bold waves
  '007ec1c17e0000000fe03838e00f0000fe00838300c6007ce03f38380fe00000',   // wood grain
  '80018001c00340026006300c1c3807e00180018003c0024006600c30381ce007',   // fish scales
  '08081c1c36366363c1c180800000000008081c1c36366363c1c1808000000000',   // chevrons
  'c08181c0036006300c18180c30066003c08181c0036006300c18180c30066003',   // herringbone
  '0054fe540054fe540054fe5400540000540054fe540054fe540054fe54000000',   // basketweave
  '000018003c007e007e003c001800000000000018003c007e007e003c00180000',   // big polka dots
  '00003c0066004200420066003c0000000000003c0066004200420066003c0000',   // rings
  '0000444428281010282844440000000000004444282810102828444400000000',   // cross-stitch
  '0000100010087c003800280000000000001c0030002000200830001d00000000',   // stars and moons
  '000036007f007f003e001c000800000000000036007f007f003e001c00080000',   // hearts
  '00000000381c7c3e7ffe3ffc1ff83ffc3dbc3dbc3e7c3bdc1c380ff007e00000',   // scorsby faces
].map(h => h.length === 64 ? Uint16Array.from(h.match(/..../g).map(x => parseInt(x, 16))) : Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16))));   // (a pattern is 8 rows of 8 bits, or 16 of 16)
const LWIDTHS = [1, 2, 4, 6, 10].map(k);
const SPRAYR = [14, 22, 32, 48, 72].map(k);
const BSCALE = [0.4, 0.7, 1, 1.8, 3];   // brush size multiplier per line-width row (the middle row is the shape's own size)

function mkShape(type, w, h) {
  const b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let on = 1;
    if (type === 'o') { const dx = (x + .5 - w / 2) / (w / 2), dy = (y + .5 - h / 2) / (h / 2); on = dx * dx + dy * dy <= 1.02 ? 1 : 0; }
    else if (type === '/') on = Math.abs((w - 1 - x) - y) <= K * 0.6 ? 1 : 0;
    else if (type === '\\') on = Math.abs(x - y) <= K * 0.6 ? 1 : 0;
    b[y * w + x] = on;
  }
  return { type, w, h, bits: b };
}
const BSHAPES = [['o', 3, 3], ['o', 6, 6], ['o', 10, 10], ['o', 18, 18], ['o', 30, 30], ['o', 48, 48],
  ['s', 4, 4], ['s', 10, 10], ['s', 20, 20], ['s', 36, 36], ['s', 24, 4], ['s', 4, 24],
  ['/', 22, 22], ['\\', 22, 22], ['s', 40, 6], ['s', 6, 40], ['/', 12, 12], ['\\', 12, 12]].map(([t, w, h]) => mkShape(t, k(w), k(h)));

// the text tool's fonts. each comes with the book (fonts/, under its own open licence), so it's the same on every device;
// the last part, where there is one, is a font that can't come with it (its licence): offered only where it's installed
const FONTS = [['Sans', '"DejaVu Sans", Verdana, sans-serif'], ['Serif', 'Gelasio, Georgia, serif'], ['Typewriter', '"Courier Prime", "Courier New", monospace'],
  ['Marker', '"Permanent Marker", "Marker Felt", cursive'], ['Chunky', '"Archivo Black", "Arial Black", sans-serif'], ['Comic', '"Comic Neue", "Comic Sans MS", cursive'],
  ['Scheme', 'Scheme, "Scheme Rg", sans-serif', 'Scheme'], ['IBM Plex Mono', '"IBM Plex Mono", monospace'], ['Attic', 'Attic, Georgia, serif', 'Attic']];
const fontHere = (() => {   // a font only this device has: is it here? (its letters come out a different width from the fallbacks')
  const seen = new Map(), c = document.createElement('canvas').getContext('2d'), w = (f) => { c.font = '40px ' + f; return c.measureText('mmmmwwwwlliiQQ@@0123 abc').width; };
  return (fam) => { if (!seen.has(fam)) seen.set(fam, w(`"${fam}", monospace`) !== w('monospace') || w(`"${fam}", serif`) !== w('serif')); return seen.get(fam); };
})();
const fontOffered = (i) => !FONTS[i][2] || fontHere(FONTS[i][2]);
const SIZES = [12, 14, 18, 24, 30, 36, 48, 60, 72, 96, 120];   // shown as-is in the Size menu, drawn at K times (Other… for any from 6 to 999)

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
// the editor's own words in lowercase: menus, dialog titles and buttons, the panels' names, tooltips. they're written here
// in ordinary case, and turned lowercase as they're shown: LOWER = false puts them all back as they're written.
// and the keys' names in capitals (SHIFT, ESC, ENTER): KEY_CAPS = false writes them as they're written here (Shift, Esc).
const LOWER = true, KEY_CAPS = true;
const KEYS = /^(Shift|Enter|Esc|Return|Ctrl|Alt|Option|Cmd|Tab|Space|Backspace)$/i;
const keyCaps = (s) => !KEY_CAPS || typeof s !== 'string' || /^\s*</.test(s) ? s : s.replace(/[A-Za-z]+/g, (w) => /^[A-Z]/.test(w) && KEYS.test(w) ? w.toUpperCase() : w);
const ui = (s) => typeof s !== 'string' || /^\s*</.test(s) ? s : keyCaps(!LOWER ? s : s.replace(/[A-Za-z]+/g, (w) => /^(PNG|PDF)$/.test(w) || KEYS.test(w) ? w : w.toLowerCase()));   // (PNG and PDF stay)
const tip = (s) => typeof s !== 'string' ? s : !LOWER ? keyCaps(s) : keyCaps(s).replace(/^[A-Z](?=[a-z ])/, (c) => c.toLowerCase()).replace(/Layers/g, 'layers');   // (and the panel by its name as shown)   // (lowered: a sentence's first letter)

// choosing a book's cover colours: the kaleidoscope's ground and its flecks, from the palette, with a little live cover
const PICK_CSS = `.cpick{margin:12px 0 4px;font-size:12px}.cpick canvas{display:block;width:100%;height:84px;border:2px solid #000;border-radius:3px;margin:0 0 8px;background:#000}
.cpick .crow{display:flex;align-items:center;gap:6px;margin:4px 0}.cpick .crow span{width:44px;flex:none;opacity:.7}.cpick .sw{display:flex;flex-wrap:wrap;gap:2px}
.cpick .tints{display:flex;flex-wrap:wrap;gap:5px}.cpick .tints i{width:34px;height:24px;border:1px solid #000;border-radius:3px;cursor:var(--cur-point);display:block;box-sizing:border-box;
background-image:linear-gradient(90deg,transparent 7px,#ec8088 7px,#ec8088 8px,transparent 8px),repeating-linear-gradient(180deg,transparent 0 6px,#aac4e8 6px 7px)}
.cpick .tints i.on{outline:2px solid #000;outline-offset:1px}.cpick .later{margin:10px 0 0;opacity:.6;font-size:11px}
.cpick .sw i{width:13px;height:13px;border:1px solid #000;box-sizing:border-box;cursor:var(--cur-point);display:block}.cpick .sw i.on{outline:2px solid #000;outline-offset:1px}`;
function paperPicker(init, onPick) {   // the paper's tint: little ruled swatches (onPick: as each is chosen)
  coverPicker.css();
  let t = TINTS.some(([id]) => id === init) ? init : 'white';
  const w = el('div', 'cpick'), row = el('div', 'crow'), sw = el('div', 'tints'); row.append(el('span', null, 'paper'), sw); w.appendChild(row);
  for (const [id, name, [r, g, b]] of TINTS) { const d = el('i'); d.title = name; d.style.backgroundColor = `rgb(${r},${g},${b})`; d.addEventListener('click', () => { t = id; sync(); if (onPick) onPick(id); }); d.dataset.t = id; sw.appendChild(d); }
  const sync = () => [...sw.children].forEach(d => d.classList.toggle('on', d.dataset.t === t)); sync();
  return { el: w, get: () => t };
}
function coverPicker(init) {
  coverPicker.css();
  let [a, b] = Array.isArray(init) && init.length === 2 ? init : [1, 0];
  const w = el('div', 'cpick'), cv = el('canvas'); w.appendChild(cv);
  const rows = [['cover', () => a, (v) => { a = v; }], ['flecks', () => b, (v) => { b = v; }]].map(([label, get, set]) => {
    const row = el('div', 'crow'), sw = el('div', 'sw'); row.append(el('span', null, label), sw);
    PALETTE.forEach((hex, i) => { if (i === WHITE || i >= CARD) return; const d = el('i'); d.style.background = hex; d.title = hex; d.addEventListener('click', () => { set(i); sync(); }); sw.appendChild(d); });
    w.appendChild(row); return [sw, get];
  });
  const sync = () => rows.forEach(([sw, get]) => [...sw.children].forEach((d, i) => d.classList.toggle('on', i === get())));
  sync();
  const m = marble(cv, 'marble.webp');
  if (m) { const step = (t) => { if (!w.isConnected && t > 1000) return; const dpr = Math.min(2, window.devicePixelRatio || 1), cw = Math.round((cv.clientWidth || 260) * dpr), ch = Math.round((cv.clientHeight || 84) * dpr); if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; } m.draw(t / 1000, a, b, ch * 1.6, 0.5); requestAnimationFrame(step); }; requestAnimationFrame(step); }
  else cv.style.display = 'none';
  return { el: w, get: () => [a, b] };
}
coverPicker.css = () => { if (!document.getElementById('cpick-css')) { const st = el('style'); st.id = 'cpick-css'; st.textContent = PICK_CSS; document.head.appendChild(st); } };
function open(opts) {
  if (document.getElementById('paint-root')) return;
  if (!document.getElementById('paint-css')) { const s = el('style'); s.id = 'paint-css'; s.textContent = CSS; document.head.appendChild(s); }

  /* ---------- state ---------- */
  const basePx = new Uint8Array(W * H), baseCommitted = new Uint8Array(W * H), baseBW = new Uint8Array(W * H);
  let px = basePx, committed = baseCommitted;   // the layer being drawn on (and its last committed state, for undo)
  // layers: the spread's layers, bottom to top, with the page among them (baseMeta.at of them sit below it).
  // The layer objects are shared with book.js ({id, name, visible, locked, px}); a layer nobody has drawn on
  // yet has no pixels (px null) and costs nothing. The page's visibility / lock / place live in baseMeta.
  let upper = [], baseMeta = { visible: true, locked: false, at: 0 }, active = 0;
  let pageMine = false;   // (scorsby's book: the page looks locked, but anyone who tries the lock finds it opens, for them, this visit)
  const pageLayer = { id: 'page', base: true, px: basePx, get name() { return cur && cur.cover ? 'cover' : (opts.pageName || 'page'); }, get visible() { return baseMeta.visible !== false; }, set visible(v) { baseMeta.visible = v; }, get locked() { return (!!baseMeta.locked && !(cur && cur.pageOpen) && !pageMine) || (opts.owner === false && !!opts.pageLockedForVisitors) || !!(cur && cur.cover); }, set locked(v) { baseMeta.locked = v; } };
  const pageAt = () => Math.max(0, Math.min(upper.length, baseMeta.at || 0));
  const allLayers = () => { const k = pageAt(); return [...upper.slice(0, k), pageLayer, ...upper.slice(k)]; };
  const OWNER = opts.owner !== false, MAX_LAYERS = 6;   // (layers besides the page)
  const ADD_OK = opts.canAddSpread !== undefined ? !!opts.canAddSpread : OWNER;   // (who adds spreads: the owner, or in scorsby's book anyone)
  const canRename = (L) => !L.base && (OWNER || (!!opts.onRenameLayer && !L.locked));   // (in scorsby's book anyone renames a layer that isn't locked)
  // online, nobody but the owner erases a big piece of other people's drawing in one go (delete, cut, moving it away, filling
  // with nothing, a huge eraser): about a tenth of a page at most. their own drawing, as much as they like. (the hearth says the same)
  const ERASE_CAP = Math.round(PW * H * 0.1), ERASE_WHY = 'that’s a lot of other people’s drawing to change at once. try a smaller bit.';   // (erasing it, flipping or turning it, moving it, painting over it: any change to it counts)
  // a visitor's hiding is their own: kept in this browser, it changes nothing for anyone else
  let myView = {}; try { myView = JSON.parse(localStorage.getItem('composition-my-view') || '{}'); } catch (e) {}
  const viewKey = (L) => (opts.bookId || 'scorsby') + ':' + L.id;
  const shown = (L) => viewKey(L) in myView ? myView[viewKey(L)] : L.visible;   // (hiding a layer is only ever for you: the owner's too)
  function setMyView(L, v) { myView[viewKey(L)] = v; try { localStorage.setItem('composition-my-view', JSON.stringify(myView)); } catch (e) {} }
  const curLayer = () => allLayers()[active] || pageLayer;
  function setOrder(order) {   // a new stack order (bottom to top, the page included), kept in the shared array
    const ls = order.filter(L => !L.base); upper.length = 0; upper.push(...ls); baseMeta.at = order.indexOf(pageLayer);
  }
  const blankV = () => curLayer().base ? 0 : CLEAR;   // what erasing leaves: white on the page, see-through on a layer
  const isInk = (v) => curLayer().base ? v !== 0 : v !== CLEAR;
  const dirtyLayers = new Set();
  const buf = document.createElement('canvas'); buf.width = W; buf.height = H;
  const bctx = buf.getContext('2d'); const imgData = bctx.createImageData(W, H); const idat = imgData.data, id32 = new Uint32Array(idat.buffer);
  for (let i = 3; i < idat.length; i += 4) idat[i] = 255;
  let cur = null;                   // {key, title, canDelete} of the spread on screen
  let tool = 'brush', lw = 0, bshape = 2, patIdx = 1, shapeStyle = 0, fillAll = true;   // (fill finds its edges in all the layers you can see, on any screen)
  let gradOn = false, rainbowOn = false, rainFg = null;   // (the bucket's dithered gradient; the brush's rainbow, and its colour right now)
  // how shaky your hand is (Goodies): lines, shapes, the brush and the eraser. 0 steady (to begin with), 1 a little, 2 lots
  let wobble = 0; try { wobble = Math.max(0, Math.min(2, +localStorage.getItem('composition-wobble') || 0)); } catch (e) {}
  let wobPh = [0, 0, 0];
  const RAINBOW = [4, 5, 6, 8, 10, 12, 14, 16];   // red, orange, yellow, green, sky, blue, purple, pink
  let fg = 1, bg = WHITE;           // palette indices
  const pats = PATS.map(p => p.slice());
  let font = Math.max(0, FONTS.findIndex(f => f[0] === 'IBM Plex Mono')), fontPx = 36, styleBold = false, styleItalic = false, styleOutline = false, onLines = true, gridOn = true;
  let stickerSel = 0, stickerFill = true; const stickerScale = 1;   // (stickerFill: what a sticker's lines close in is filled with the inside colour, as a paper sticker is; off: just its lines)
  const stickerFillC = () => stickerFill ? bg : null;   // stickers come at their own size; resize / turn them once they're down
  let sel = null, clip = null;
  let undoS = [], redoS = [], dirty = false, saveTimer = null;
  let ebb = null, dbb = null;       // edit bbox, display bbox
  let view = { z: 0.5, x: 0, y: 0, r: 0 }, prevView = null, fitted = true;   // fitted: showing the whole spread in its usual spot (kept so while turning or resizing)   // x, y: where the level spread's corner would be; r: its turn (radians) about its centre
  let hover = null, g = null, spaceDown = false, rDown = false, turn = null, reading = true;
  // turn: {dir, a: outgoing image, b: incoming image, p: 0..1, mode: 'auto' | 'drag' | 'settle' | 'hold', from, to, t0, dur}
  const ptrs = new Map();
  let sprayTimer = null, destroyed = false, antsRaf = 0, needRender = true;
  const PAD_B = 58;                 // room under the page for the pager
  const PAGER_H = 38;               // the pager's height, borders included

  /* ---------- DOM ---------- */
  const root = el('div'); root.id = 'paint-root'; root.className = 'reading'; if (opts.instant) root.style.animation = 'none';
  if (LOWER || KEY_CAPS) {   // (tooltips are set in many places: each one is lowered as it's set)
    const low = (e) => { const t = e.getAttribute('title'); if (t && tip(t) !== t) e.setAttribute('title', tip(t)); };
    new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'attributes') low(m.target); else for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.hasAttribute('title')) low(n); n.querySelectorAll('[title]').forEach(low); } } })
      .observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
  }
  const mbar = el('div', 'mbar'); const mid = el('div', 'mid'); const tools = el('div', 'tools'); const stage = el('div', 'stage');
  const view_c = el('canvas', 'view'); const prev = el('canvas', 'prev'); prev.width = 120; prev.height = 120;
  const patsBar = el('div', 'pats'); const tray = el('div', 'tray'); const toast = el('div', 'toast'), riffleEl = el('div', 'riffle');
  riffleEl.innerHTML = '<b></b><span></span><i></i>';
  const desk = el('canvas', 'desk'); const deskGL = marble(desk, opts.marble || 'marble.webp');
  let deskOn = true; try { deskOn = localStorage.getItem('composition-desk') !== 'off'; } catch (e) {}
  if (!deskOn) desk.style.display = 'none';   // (off: the stage's own grey shows)
  const rclose = el('button', 'pgclose', '<svg viewBox="0 0 20 22" aria-hidden="true"><rect x="3.5" y="2" width="13" height="18" rx="1.6" fill="#fff" stroke="currentColor" stroke-width="1.7"/><path d="M3.5 2.6v16.8" stroke="currentColor" stroke-width="3.4"/><rect x="7.5" y="5.5" width="6.5" height="3.6" rx=".6" fill="currentColor"/></svg>');
  rclose.title = 'Close the book'; rclose.setAttribute('aria-label', 'Close the book'); rclose.addEventListener('click', () => closeBook());
  // fullscreen: a button left of the top bar's close button, and one at the start of the page bar. not offered where the browser can't (iPhone)
  const FS_IN = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
  const FS_OUT = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';
  const fsOk = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled), fsBtns = [];
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function toggleFull() {
    const d = document, e = d.documentElement;
    if (isFull()) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else { const f = e.requestFullscreen || e.webkitRequestFullscreen; if (f) { const q = f.call(e); if (q && q.catch) q.catch(() => {}); } }
  }
  // a phone (not a tablet): a touch screen whose short side is small
  const isPhone = phoneNow;
  function syncFull() { const on = isFull(); root.classList.toggle('fs', on); fsBtns.forEach(b => { b.innerHTML = on ? FS_OUT : FS_IN; b.title = on ? 'Leave fullscreen' : 'Fullscreen'; b.setAttribute('aria-label', b.title); }); }
  function fsButton(cls) { const b = el('button', cls); if (!fsOk) b.style.display = 'none'; b.addEventListener('click', toggleFull); fsBtns.push(b); syncFull(); return b; }
  document.addEventListener('fullscreenchange', syncFull); document.addEventListener('webkitfullscreenchange', syncFull);
  const pgFull = fsButton('pgfull');
  const pager = el('div', 'pager'), layersEl = el('div', 'layers hide'), layerBtn = el('div', 'layerbtn'); layerBtn.title = 'Layers';
  const pgPrev = el('button', null, '◀'), pgLabel = el('span', 'pglabel'), pgNum = el('input', 'pgnum'), pgTot = el('span', 'pgtot'), pgNext = el('button', null, '▶'), pgAdd = el('button', 'ed', '+'), pgMode = el('button', null, '✎ draw');
  pgPrev.title = 'Previous spread (←)'; pgNext.title = 'Next spread (→)'; pgAdd.title = 'Add a blank spread after this one'; pgMode.title = 'Show or hide the drawing tools (E)'; pgMode.addEventListener('click', () => setReading(!reading));
  pgPrev.addEventListener('click', () => opts.onNav(-1)); pgNext.addEventListener('click', () => opts.onNav(1)); pgAdd.addEventListener('click', () => newAfter());
  pgNum.type = 'text'; pgNum.inputMode = 'numeric'; pgNum.autocomplete = 'off'; pgNum.title = 'Type a spread number and press Enter';
  pgLabel.append(pgNum, pgTot); pgLabel.addEventListener('click', () => pgNum.focus());
  pgNum.addEventListener('focus', () => pgNum.select());
  pgNum.addEventListener('input', () => { pgNum.value = pgNum.value.replace(/\D/g, '').slice(0, 4); });
  pgNum.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const n = parseInt(pgNum.value, 10); pgNum.blur(); if (n >= 0 && opts.onGoto) opts.onGoto(n); }   // (0: the cover)
    else if (e.key === 'Escape') pgNum.blur();
  });
  pgNum.addEventListener('blur', () => { pgNum.value = pgNum.dataset.v || ''; });
  function setPageNum(sp) {
    spreadsNow = sp.total || spreadsNow; if (sp.num != null) numNow = sp.num; const full = !!opts.maxSpreads && spreadsNow >= opts.maxSpreads;
    pgAdd.disabled = full; pgAdd.title = full ? `a book can have ${opts.maxSpreads} spreads` : 'Add a blank spread after this one';
    if (sp.num != null) { pgNum.dataset.v = pgNum.value = sp.num; pgNum.style.width = (String(sp.total || sp.num).length + 0.4) + 'ch'; pgTot.textContent = ' / ' + (sp.total || '?'); pgNum.style.display = ''; }
    else { pgNum.style.display = 'none'; pgTot.textContent = sp.label || cur.title; }
  }
  pager.append(pgFull, rclose, pgPrev, pgLabel, pgNext, pgAdd, pgMode); if (!ADD_OK) pgAdd.style.display = 'none'; pager.addEventListener('pointerdown', e => e.stopPropagation());
  stage.append(desk, view_c, prev, tray, pager, layersEl); mid.append(tools, stage); root.append(mbar, mid, patsBar, toast, riffleEl);   // (and on phones, the slim toolbar either side: see below)
  document.body.appendChild(root);
  setTimeout(() => { if (!destroyed) { document.body.classList.add('book-open'); document.body.classList.toggle('book-reading', !!reading); } }, 0);
  const vctx = view_c.getContext('2d');

  const showToast = (m) => { toast.textContent = tip(m); toast.classList.add('on'); clearTimeout(showToast.t); showToast.t = setTimeout(() => toast.classList.remove('on'), 1800 + Math.max(0, String(m).length - 40) * 45); };   // (a long one stays up long enough to read)

  /* ---------- pixel plumbing ---------- */
  const bbAdd = (b, x, y) => { if (!b) return { x0: x, y0: y, x1: x, y1: y }; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; return b; };
  function set(x, y, v) {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x; if (px[i] === v) return; px[i] = v;
    ebb = bbAdd(ebb, x, y); dbb = bbAdd(dbb, x, y); if (wetTimer) wbb = bbAdd(wbb, x, y);
  }
  // wet ink: a stroke still being drawn goes out as it's made (about 8 times a second), so everyone else watches it
  // appear. It's never kept: the finished stroke replaces it. DRY in it: back to how it was (a shape's preview moving on)
  const DRY = 253;
  let wbb = null, wetTimer = 0, wetSent = false;
  function wetStart() { if (!opts.onWet || wetTimer) return; wbb = null; wetSent = false; wetTimer = setInterval(wetSend, 125); }
  function wetSend() {
    if (!wbb || !opts.onWet) return;
    const b = wbb; wbb = null;
    const x = b.x0, y = b.y0, w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1, vals = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) { const r = (y + j) * W + x; for (let i = 0, k = j * w; i < w; i++, k++) vals[k] = px[r + i] !== committed[r + i] ? px[r + i] : DRY; }
    opts.onWet({ layer: layerKey(curLayer()), x, y, w, h, vals }); wetSent = true;
  }
  function wetStop() { const was = wetSent; clearInterval(wetTimer); wetTimer = 0; wbb = null; wetSent = false; return was; }
  const patBit = (p, cx, cy) => { const n = p.length; return (p[cy & (n - 1)] >> (n - 1 - (cx & (n - 1)))) & 1; };   // (a pattern's cell: 8 or 16 square)
  const patAt = (x, y) => patBit(pats[patIdx], (x / PK) | 0, (y / PK) | 0);
  const patCol = (x, y) => patAt(x, y) ? (rainFg ?? fg) : bg === WHITE ? 0 : bg;   // (gaps in white: the paper)
  const put = (x, y) => set(x, y, patCol(x, y));
  function paintRegion(x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W - 1, x1); y1 = Math.min(H - 1, y1);
    if (x1 < x0 || y1 < y0) return;
    const cover = !!(cur && cur.cover);   // (the cover: see-through where nothing's drawn, so the cover itself shows behind)
    const P = paperOn && !cover ? paper() : null, vis = allLayers().filter(L => shown(L) && (L.base || L.px || wet.has(L))), baseShown = vis.some(L => L.base), onlyPage = !cover && vis.length === 1 && vis[0].base && !wet.size;
    for (let y = y0; y <= y1; y++) {
      const i0 = y * W + x0, e = y * W + x1;
      if (onlyPage) {   // the usual case: just the page
        let i = i0;
        if (P) { id32.set(P.subarray(i, e + 1), i); for (; i <= e; i++) { const v = basePx[i]; if (v) id32[i] = v >= CARD ? col32(v, i) : PAL32[v]; } }   // the paper in one copy, then the ink
        else for (; i <= e; i++) { const v = basePx[i]; id32[i] = v >= CARD ? col32(v, i) : PAL32[v]; }
        continue;
      }
      if (P) id32.set(P.subarray(i0, e + 1), i0); else id32.fill(cover ? 0 : PAL32[0], i0, e + 1);
      if (!cover && baseShown) for (let i = i0; i <= e; i++) { const v = basePx[i]; if (v >= CARD) id32[i] = col32(v, i); }   // (card is ground, like the paper: what's drawn below the page shows on it)
      const cardOn = !cover && baseShown, ground = (i) => { const b = cardOn ? basePx[i] : 0; return b >= CARD ? col32(b, i) : P ? P[i] : PAL32[0]; };   // (a layer's paper-white: the ground, which on card is the card)
      for (const L of vis) {   // bottom to top
        const wv = wet.get(L);
        if (L.base) { if (wv) { for (let i = i0; i <= e; i++) { const q = wv[i], v = q !== SAME ? q : basePx[i]; if (v && v !== CLEAR && v < CARD) id32[i] = PAL32[v]; } } else for (let i = i0; i <= e; i++) { const v = basePx[i]; if (v && v < CARD) id32[i] = PAL32[v]; } continue; }
        const a = L.px;
        if (wv) { for (let i = i0; i <= e; i++) { const q = wv[i], v = q !== SAME ? q : a ? a[i] : CLEAR; if (v !== CLEAR) id32[i] = v ? PAL32[v] : ground(i); } continue; }
        for (let i = i0; i <= e; i++) { const v = a[i]; if (v !== CLEAR) id32[i] = v ? PAL32[v] : ground(i); }
      }
    }
    if (sel && sel.data) {
      const onPage = curLayer().base, sx0 = Math.max(x0, sel.x), sy0 = Math.max(y0, sel.y), sx1 = Math.min(x1, sel.x + sel.w - 1), sy1 = Math.min(y1, sel.y + sel.h - 1);
      for (let y = sy0; y <= sy1; y++) for (let x = sx0; x <= sx1; x++) {
        const k = (y - sel.y) * sel.w + (x - sel.x); if (sel.mask && !sel.mask[k]) continue;
        const i = y * W + x, v = sel.data[k]; if (v === CLEAR || (!v && onPage)) continue;
        id32[i] = P && !v ? P[i] : PAL32[v];
      }
    }
    bctx.putImageData(imgData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }
  function flush() { if (dbb) { paintRegion(dbb.x0, dbb.y0, dbb.x1, dbb.y1); dbb = null; needRender = true; kick(); } }
  const dirtyRect = (x, y, w, h) => { dbb = bbAdd(dbb, x, y); dbb = bbAdd(dbb, x + w - 1, y + h - 1); };

  function beginEdit() { ebb = null; ownPx(); wetStart(); }
  function endEdit() {
    const wet = wetStop();
    if (!ebb) { if (wet) opts.onWet(null); return; }   // (nothing came of it: everyone's wet ink of it dries away)
    const x = ebb.x0, y = ebb.y0, w = ebb.x1 - ebb.x0 + 1, h = ebb.y1 - ebb.y0 + 1;
    const before = new Uint8Array(w * h), after = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) { const r = (y + j) * W + x; before.set(committed.subarray(r, r + w), j * w); after.set(px.subarray(r, r + w), j * w); }
    const L0 = curLayer(), track = opts.online && !L0.base;
    if (track && !OWNER) {   // too much of other people's drawing gone at once: it's put back as it was
      const mine = L0.mine; let gone = 0;
      for (let j = 0; j < h; j++) for (let i = 0, p = (y + j) * W + x, k = j * w; i < w; i++, p++, k++) if (before[k] !== CLEAR && after[k] !== before[k] && !(mine && (mine[p >> 3] & (1 << (p & 7))))) gone++;   // (someone else's drawing, changed)
      if (gone > ERASE_CAP) {
        for (let j = 0; j < h; j++) { const r = (y + j) * W + x; px.set(committed.subarray(r, r + w), r); }
        dirtyRect(x, y, w, h); flush(); ebb = null; if (wet) opts.onWet(null); showToast(ERASE_WHY); return;
      }
    }
    for (let j = 0; j < h; j++) { const r = (y + j) * W + x; committed.set(px.subarray(r, r + w), r); }
    if (track) {   // (what you've drawn here yourself: yours to erase, however much)
      const mine = L0.mine || (L0.mine = new Uint8Array((W * H + 7) >> 3));
      for (let j = 0; j < h; j++) for (let i = 0, p = (y + j) * W + x, k = j * w; i < w; i++, p++, k++) if (after[k] !== before[k] && after[k] !== CLEAR) mine[p >> 3] |= 1 << (p & 7);
    }
    undoS.push({ x, y, w, h, before, after, L: curLayer() });
    if (opts.onStroke) { const vals = new Uint8Array(w * h); let any = false; for (let k = 0; k < vals.length; k++) { if (after[k] !== before[k]) { vals[k] = after[k]; any = true; } else vals[k] = SAME; } if (any) opts.onStroke({ layer: layerKey(curLayer()), x, y, w, h, vals }); else if (wet) opts.onWet(null); }
    let bytes = undoS.reduce((t, r) => t + r.before.length * 2, 0);
    while (undoS.length > 1 && (undoS.length > 60 || bytes > 400e6)) { bytes -= undoS[0].before.length * 2; undoS.shift(); }
    redoS.length = 0; ebb = null; touched(); if (opts.onEdit) opts.onEdit();   // (one more edit in this book)
  }
  function touched(L) { dirtyLayers.add(L || curLayer()); dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(autosave, 1500); }
  function autosave() {
    if (destroyed || !dirty || !cur) return;
    if (g || txtEl || (sel && sel.data)) { saveTimer = setTimeout(autosave, 1500); return; } // mid-gesture or something floating
    saveNow();
  }
  function saveNow() {
    clearTimeout(saveTimer); if (!dirty || !cur) return Promise.resolve();
    dirty = false;
    if (opts.online) { dirtyLayers.clear(); return Promise.resolve(); }   // (every stroke has gone to the room already)
    const key = cur.key, todo = [...dirtyLayers]; dirtyLayers.clear();
    const jobs = todo.filter(L => !L.base && L.px && upper.includes(L)).map((L) => {
      const snapL = L.px.slice();
      return Promise.resolve(opts.onSaveLayer && opts.onSaveLayer(key, L, snapL, () => [layerCanvas(snapL, 0), layerCanvas(snapL, 1)]));
    });
    if (!todo.some(L => L.base)) {   // only layers changed
      setStatus('saving…', 'busy');
      return Promise.all(jobs).then((rs) => { const t = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); const f = rs.some(r => r && r.files); setStatus(f || opts.saveTarget === 'files' ? '✓ saved the layer · ' + t : '⚠ saved in this browser only · ' + t + ' — run serve.py to save into the files', f || opts.saveTarget === 'files' ? 'ok' : 'warn'); })
        .catch(e => { console.warn('save failed', e); setStatus('⚠ save failed: ' + e.message, 'warn'); });
    }
    const diff = computeDiff(), snap = basePx.slice();
    // which pages changed compared with their files; drawn as real colours (white is white, no paper)
    const changed = [false, false];
    if (diff) for (let y = 0; y < H && !(changed[0] && changed[1]); y++) { const r = y * W; for (let x = 0; x < W; x++) if (diff[r + x]) { changed[x < PW ? 0 : 1] = true; x = x < PW ? PW - 1 : W; } }
    const pages = () => changed.map((c, half) => c ? pageCanvas(snap, half) : null);
    setStatus('saving…', 'busy');
    return Promise.resolve(opts.onSave(key, diff, pages)).then((res) => {
      res = res || {};
      if (res.files && cur && cur.key === key) baseBW.set(snap);    // the files hold this now; later edits stay as a diff
      const t = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      if (res.files) setStatus('✓ saved ' + res.files.map(f => f.split('/').pop()).join(' + ') + ' · ' + t, 'ok');
      else if (res.error) setStatus('⚠ couldn’t write the page file, kept in this browser (' + res.error + ')', 'warn');
      else if (opts.saveTarget === 'files') setStatus('✓ saved · ' + t, 'ok');
      else setStatus('⚠ saved in this browser only · ' + t + ' — run serve.py to save into the files', 'warn');
    }).then(() => Promise.all(jobs)).catch(e => { console.warn('save failed', e); setStatus('⚠ save failed: ' + e.message, 'warn'); });
  }
  function setStatus(text, kind) { statusEl.textContent = text; statusEl.className = 'status ' + (kind || ''); statusEl.title = text; }
  function pageCanvas(src, half) {
    const c = document.createElement('canvas'); c.width = PW; c.height = H;
    const x = c.getContext('2d'), id = x.createImageData(PW, H), d = id.data, x0 = half * PW;
    for (let y = 0; y < H; y++) { let i = y * W + x0, o = y * PW * 4; for (let xx = 0; xx < PW; xx++, i++, o += 4) { const v = src[i]; d[o] = PR[v]; d[o + 1] = PG[v]; d[o + 2] = PB[v]; d[o + 3] = 255; } }
    x.putImageData(id, 0, 0); return c;
  }
  function layerCanvas(src, half) {   // one page of a layer: its colours where it has paint, see-through elsewhere
    const c = document.createElement('canvas'); c.width = PW; c.height = H;
    const x = c.getContext('2d'), id = x.createImageData(PW, H), d = id.data, x0 = half * PW;
    for (let y = 0; y < H; y++) { let i = y * W + x0, o = y * PW * 4; for (let xx = 0; xx < PW; xx++, i++, o += 4) { const v = src[i]; if (v === CLEAR) continue; d[o] = PR[v]; d[o + 1] = PG[v]; d[o + 2] = PB[v]; d[o + 3] = 255; } }
    x.putImageData(id, 0, 0); return c;
  }
  function restoreEbb() {   // revert uncommitted pixels (used for shape previews)
    if (!ebb) return;
    const x = ebb.x0, w = ebb.x1 - ebb.x0 + 1;
    for (let y = ebb.y0; y <= ebb.y1; y++) { const r = y * W + x; px.set(committed.subarray(r, r + w), r); }
    dirtyRect(x, ebb.y0, w, ebb.y1 - ebb.y0 + 1); if (wetTimer) { wbb = bbAdd(wbb, ebb.x0, ebb.y0); wbb = bbAdd(wbb, ebb.x1, ebb.y1); } ebb = null;
  }
  // online, undo takes back only what's still as you left it: a pixel someone else has drawn over since stays theirs
  function applyRect(r, data, expect) {
    const L = r.L || pageLayer; if (!L.base && !L.px) return;
    const a = L.base ? basePx : L.px, cm = L.base ? baseCommitted : (L.committed || (L.committed = L.px.slice()));
    const vals = opts.onStroke ? new Uint8Array(r.w * r.h).fill(SAME) : null; let any = false;
    for (let j = 0; j < r.h; j++) {
      const o = (r.y + j) * W + r.x, k0 = j * r.w;
      if (!opts.online) { a.set(data.subarray(k0, k0 + r.w), o); cm.set(data.subarray(k0, k0 + r.w), o); continue; }
      for (let i = 0; i < r.w; i++) { const k = k0 + i, v = data[k]; if (a[o + i] !== expect[k] || v === expect[k]) continue; a[o + i] = v; cm[o + i] = v; vals[k] = v; any = true; }
    }
    dirtyRect(r.x, r.y, r.w, r.h); flush();
    if (any && opts.onStroke) opts.onStroke({ layer: layerKey(L), x: r.x, y: r.y, w: r.w, h: r.h, vals });
  }
  function undo() {
    if (sel && sel.data) { cancelLift(); return; }
    clearSel(); const r = undoS.pop(); if (!r) return; applyRect(r, r.before, r.after); redoS.push(r); touched(r.L); if (opts.onEdit) opts.onEdit();
  }
  function redo() { clearSel(); const r = redoS.pop(); if (!r) return; applyRect(r, r.after, r.before); undoS.push(r); touched(r.L); if (opts.onEdit) opts.onEdit(); }
  const layerKey = (L) => L.base ? 'page' : L.id;
  // someone else's stroke (or a band of a layer, arriving): straight into the layer. what you're drawing right now stays on top
  function applyRemote(layerId, x, y, w, h, vals) {
    const L = layerId === 'page' ? pageLayer : upper.find(l => l.id === layerId); if (!L) return false;
    if (!L.base && !L.px) { const wasBlank = L === curLayer() && px === blankPx; L.px = new Uint8Array(W * H).fill(CLEAR); L.committed = L.px.slice(); if (wasBlank) { setActiveRaw(); } }
    const a = L.base ? basePx : L.px, cm = L.base ? baseCommitted : (L.committed || (L.committed = L.px.slice())), mine = a === px && ebb;
    x = Math.max(0, x); y = Math.max(0, y); const x1 = Math.min(W, x + w), y1 = Math.min(H, y + h);
    for (let yy = y; yy < y1; yy++) {
      let o = yy * W + x, k = (yy - y) * w;
      for (let xx = x; xx < x1; xx++, o++, k++) { const v = vals[k]; if (v === SAME) continue; if (!mine || a[o] === cm[o]) a[o] = v; cm[o] = v; }
    }
    if (L.base && baseBW) for (let yy = y; yy < y1; yy++) { const o = yy * W; baseBW.set(basePx.subarray(o + x, o + x1), o + x); }   // (online the page is never "edited": nothing to save)
    dirtyRect(x, y, x1 - x, y1 - y); flush(); return true;
  }
  const wet = new Map(), wetBy = new Map();   // layer -> its wet ink (SAME: none); person -> {t, at: layer -> box}
  function applyWet(uid, layerId, x, y, w, h, vals) {
    const L = layerId === 'page' ? pageLayer : upper.find(l => l.id === layerId); if (!L || vals.length !== w * h) return;
    let wv = wet.get(L); if (!wv) { wv = new Uint8Array(W * H).fill(SAME); wet.set(L, wv); }
    let me = wetBy.get(uid); if (!me) { me = { at: new Map() }; wetBy.set(uid, me); }
    clearTimeout(me.t); me.t = setTimeout(() => clearWet(uid), 4000);   // (gone quiet mid-stroke: it dries away)
    x = Math.max(0, x); y = Math.max(0, y); const x1 = Math.min(W, x + w), y1 = Math.min(H, y + h); if (x1 <= x || y1 <= y) return;
    for (let yy = y; yy < y1; yy++) { let o = yy * W + x, k = (yy - y) * w; for (let xx = x; xx < x1; xx++, o++, k++) { const v = vals[k]; if (v === SAME) continue; wv[o] = v === DRY ? SAME : (v < PALETTE.length || v === CLEAR ? v : SAME); } }
    let b = me.at.get(L); b = bbAdd(b, x, y); b = bbAdd(b, x1 - 1, y1 - 1); me.at.set(L, b);
    dirtyRect(x, y, x1 - x, y1 - y); flush();
  }
  function clearWet(uid) {
    const me = wetBy.get(uid); if (!me) return; wetBy.delete(uid); clearTimeout(me.t);
    for (const [L, b] of me.at) { const wv = wet.get(L); if (!wv) continue; for (let y = b.y0; y <= b.y1; y++) wv.fill(SAME, y * W + b.x0, y * W + b.x1 + 1); dirtyRect(b.x0, b.y0, b.x1 - b.x0 + 1, b.y1 - b.y0 + 1); }
    if (!wetBy.size) wet.clear();   // (nobody mid-stroke: let it all go)
    flush();
  }
  function stackArrived() {   // the stack changed elsewhere (the book's owner, on another device): show it
    const all = allLayers(); if (active >= all.length) active = all.length - 1;
    setActiveRaw(); buildLayersPanel(); paintRegion(0, 0, W - 1, H - 1); needRender = true; kick();
  }

  /* ---------- selection ---------- */
  function clearSel() { sel = null; needRender = true; kick(); }
  function cancelLift() { // abandon floating selection, restore what was under it
    if (ebb) { const x = ebb.x0, w = ebb.x1 - ebb.x0 + 1; for (let y = ebb.y0; y <= ebb.y1; y++) px.set(committed.subarray(y * W + x, y * W + x + w), y * W + x); dirtyRect(x, ebb.y0, w, ebb.y1 - ebb.y0 + 1); }
    ebb = null; if (sel) { dirtyRect(sel.x, sel.y, sel.w, sel.h); } sel = null; flush();
  }
  function liftSel(copy) {
    if (!sel || sel.data) return;
    beginEdit();
    const d = new Uint8Array(sel.w * sel.h);
    for (let j = 0; j < sel.h; j++) for (let i = 0; i < sel.w; i++) {
      const k = j * sel.w + i; if (sel.mask && !sel.mask[k]) continue;
      const x = sel.x + i, y = sel.y + j; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      d[k] = px[y * W + x]; if (!copy) set(x, y, blankV());
    }
    sel.data = d; flush();
  }
  function commitSel() {
    if (!sel || !sel.data) return;
    const s = sel;
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const k = j * s.w + i; if (s.mask && !s.mask[k]) continue; const v = s.data[k]; if (curLayer().base && (v === CLEAR || v === 0)) continue; set(s.x + i, s.y + j, v); }   // (on the page, the paper is see-through)
    s.data = null; s.tf = null; endEdit(); dirtyRect(s.x, s.y, s.w, s.h); flush();
  }
  function dropSel() { commitSel(); clearSel(); }
  function stampSel() {   // a copy of the floating selection, left where it is (it keeps floating)
    const s = sel, onPage = curLayer().base;
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const k = j * s.w + i; if (s.mask && !s.mask[k]) continue; const v = s.data[k]; if (v === CLEAR || (onPage && v === 0)) continue; set(s.x + i, s.y + j, v); }
  }
  function newFloat(x, y, w, h, data, mask) {
    commitSel(); beginEdit(); sel = { x, y, w, h, data, mask }; dirtyRect(x, y, w, h); flush();
  }
  // A selection can be resized and turned before it's put down: a square at its corner resizes it, a knob above
  // it turns it (Shift: 15-degree steps). sel.tf remembers what it's drawn from (the sticker, or the pixels as first
  // lifted) and its size and angle, so it's always redrawn from the original, never from a copy of a copy.
  // The box and handles turn with it.
  function tfBox() {   // the selection's box, turned with it: centre and half-sizes in page pixels, and its angle
    const cx = sel.x + sel.w / 2, cy = sel.y + sel.h / 2, t = sel.tf;
    if (t && sel.data) return { cx, cy, hw: t.bw * t.scale / 2, hh: t.bh * (t.sy ?? t.scale) / 2, a: t.ang };   // (scale: across, sy: down)
    return { cx, cy, hw: sel.w / 2, hh: sel.h / 2, a: 0 };
  }
  let ptrKind = 'mouse', rotCorner = 0;
  // ---------- cursors: one for every tool and thing you can do, drawn here (black, with a white edge so they show on anything)
  const curCache = new Map();
  function mkCursor(inner, hx, hy, deg = 0, fallback = 'crosshair') {
    const key = inner + '|' + hx + '|' + hy + '|' + deg; let c = curCache.get(key);
    if (!c) {
      const g = deg ? `<g transform="rotate(${deg} 12 12)">` : '<g>';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${g}<g fill="#fff" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round">${inner}</g><g stroke="#000" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${inner}</g></g></svg>`;
      c = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hx} ${hy}, ${fallback}`; curCache.set(key, c);
    }
    return c;
  }
  const CUR = {   // the pictures (24 x 24) and where each one points
    cross: ['<path fill="none" d="M12 3v6M12 15v6M3 12h6M15 12h6"/>', 12, 12],
    brush: ['<path fill="#fff" d="M21.5 2.5l-8 8.6-2.2-2.2 8.6-8z"/><path fill="#000" d="M10.6 9.6l3.8 3.8c-.6 2.6-2.4 4.6-5 5.6-2.1.8-4.6.8-7 .5 1.7-1.2 2.4-2.4 2.6-4 .3-2.6 2.8-5.4 5.6-5.9z"/>', 2, 20],
    eraser: ['<path fill="#fff" d="M2.5 15.5l9-9 7 7-9 9h-4z"/><path fill="#000" d="M11.5 6.5l3-3 7 7-3 3z"/><path fill="none" d="M5.5 22.5h8"/>', 6, 18],
    spray: ['<path fill="#fff" d="M11 9h8v13h-8z"/><path fill="#000" d="M12.5 5.5h5V9h-5z"/><path fill="none" d="M14 5.5V3.5h4"/><circle fill="#000" stroke="none" cx="4" cy="4" r="1"/><circle fill="#000" stroke="none" cx="7.5" cy="3" r="1"/><circle fill="#000" stroke="none" cx="3" cy="8" r="1"/><circle fill="#000" stroke="none" cx="7" cy="7" r="1"/>', 5, 5],
    fill: ['<g transform="matrix(-1 0 0 1 24 0)"><path fill="#fff" d="M3.6 11.4L11 4l7.6 7.6-6.3 6.3a2.2 2.2 0 0 1-3.1 0L3.6 14.5a2.2 2.2 0 0 1 0-3.1z"/><path fill="none" d="M8.2 6.8C6.6 5.2 6.8 3 8.6 2.6s3.4 1 3.9 2.9M3.9 11.1h14.4"/><path fill="#000" d="M18.7 13.2c1.5 2 2.3 3.3 2.3 4.4a2.3 2.3 0 0 1-4.6 0c0-1.1.8-2.4 2.3-4.4z"/></g>', 5, 20],   // (the toolbar's bucket, mirrored: it pours to the left)
    eyedrop: ['<path fill="#000" d="M15.5 3.5a3 3 0 0 1 4.2 4.2l-2.4 2.4 1.2 1.2-1.6 1.6-6-6 1.6-1.6 1.2 1.2z"/><path fill="#fff" d="M11.89 8.89L15.01 12.01 6.4 20.61 2.15 21.75 3.29 17.5z"/>', 2, 22],
    magic: ['<path fill="#fff" d="M9 11.5l2.5-2.5 11 11-2.5 2.5z"/><path fill="#000" stroke="none" d="M6 1l1.2 3.3L10.5 5.5 7.2 6.7 6 10 4.8 6.7 1.5 5.5 4.8 4.3z"/>', 6, 6],
    lasso: ['<ellipse fill="none" cx="13" cy="8" rx="8.5" ry="5.5"/><path fill="none" d="M7 12.5c-1.5 1.5-1.5 3.5 0 4.5s1.5 3-1 4.5L3 22.5"/>', 3, 22],
    text: ['<path fill="none" d="M8 3.5c2 0 4 .5 4 2.5 0-2 2-2.5 4-2.5M8 20.5c2 0 4-.5 4-2.5 0 2 2 2.5 4 2.5M12 6v12M9.5 12h5"/>', 12, 12],
    hand: ['<path fill="#fff" d="M7 13.5V6a1.6 1.6 0 0 1 3.2 0v5V4.2a1.6 1.6 0 0 1 3.2 0V11V5.4a1.6 1.6 0 0 1 3.2 0V12V8.2a1.6 1.6 0 0 1 3.2 0V15c0 4.2-2.6 7.5-7 7.5-3.2 0-4.8-1.6-6.4-4.2l-2.6-4.4a1.6 1.6 0 0 1 2.7-1.7z"/>', 12, 12],
    grab: ['<path fill="#fff" d="M6.5 11.5V10a1.6 1.6 0 0 1 3.2 0v.5-1.4a1.6 1.6 0 0 1 3.2 0v1.4-.9a1.6 1.6 0 0 1 3.2 0v1.4-.4a1.6 1.6 0 0 1 3.2 0V15c0 4-2.6 7-6.8 7-3 0-4.6-1.3-6-3.5L4 15a1.6 1.6 0 0 1 2.5-1.9z"/>', 12, 12],
    zoomin: ['<circle fill="#fff" cx="9.5" cy="9.5" r="6.5"/><path fill="none" d="M14.5 14.5l7 7M6.5 9.5h6M9.5 6.5v6"/>', 9, 9],
    zoomout: ['<circle fill="#fff" cx="9.5" cy="9.5" r="6.5"/><path fill="none" d="M14.5 14.5l7 7M6.5 9.5h6"/>', 9, 9],
    move: ['<path fill="none" d="M12 2.5v19M2.5 12h19M9 5.5l3-3 3 3M9 18.5l3 3 3-3M5.5 9l-3 3 3 3M18.5 9l3 3-3 3"/>', 12, 12],
    scale: ['<path fill="none" d="M5 5l14 14M5 5h5.5M5 5v5.5M19 19h-5.5M19 19v-5.5"/>', 12, 12],
    turn: ['<path fill="none" d="M6 15a8 8 0 0 1 9-9"/><path fill="none" d="M12 3l3.5 3L12 9M3.5 12L6 15.5 9 13"/>', 12, 12],
    spin: ['<path fill="none" d="M19 12a7 7 0 1 1-2.1-5"/><path fill="none" d="M17.5 2.5v5h-5"/>', 12, 12],
    stamp: ['<path fill="#fff" d="M9 3.5h6v6.5l4 2.5v3H5v-3l4-2.5z"/><path fill="none" d="M4.5 19.5h15"/>', 12, 20],
  };
  // other people's pointers (online): uid -> {x, y, tool, color, t}
  const remote = new Map(), remoteImgs = new Map(), READ_CURSOR_QUIET = true;   // (READ_CURSOR_QUIET = false: others' cursors full size while reading too)
  function remoteImg(tool) {
    const k = tool === 'read' ? 'arrow' : tool === 'shape' ? 'cross' : (TOOL_CURSOR[tool] || 'cross'); let im = remoteImgs.get(k);
    if (!im) {
      const css = k === 'arrow' ? getComputedStyle(document.documentElement).getPropertyValue('--cur-arrow') : cursorOf(k), m = /url\("(.*?)"\)\s+(\d+)\s+(\d+)/.exec(css || '');
      im = { img: new Image(), hx: m ? +m[2] : 0, hy: m ? +m[3] : 0, ready: false }; if (m) { im.img.onload = () => { im.ready = true; needRender = true; kick(); }; im.img.src = m[1]; }
      remoteImgs.set(k, im);
    }
    return im;
  }
  function setRemoteCursor(uid, c) {   // c: {x, y, tool, color}, or null (gone)
    const was = remote.get(uid);   // (where it's drawn glides to where they are: updates come a dozen times a second, unevenly)
    const now = performance.now();
    if (!c) remote.delete(uid);
    else if (!was) remote.set(uid, { ...c, fx: c.x, fy: c.y, tx: c.x, ty: c.y, x: c.x, y: c.y, t: now, dur: 1 });
    else remote.set(uid, { ...c, fx: was.x, fy: was.y, tx: c.x, ty: c.y, x: was.x, y: was.y, t: now, dur: Math.max(60, Math.min(260, now - was.t)) });
    needRender = true; kick();
  }
  const cursorOf = (k, deg = 0) => { const [inner, hx, hy] = CUR[k]; return mkCursor(inner, hx, hy, deg, k === 'text' ? 'text' : k === 'move' ? 'move' : 'crosshair'); };
  const TOOL_CURSOR = { brush: 'brush', eraser: 'eraser', spray: 'spray', fill: 'fill', eyedrop: 'eyedrop', magic: 'magic', lasso: 'lasso', marquee: 'cross', text: 'text', hand: 'hand', magnifier: 'zoomin', line: 'cross', stamp: 'stamp' };
  let altDown = false, shiftDown = false, lastMoveEv = null;
  function cursorNow(e, p) {   // what the pointer should look like here, now
    if (reading) return '';
    if (g && g.type === 'pan') return cursorOf('grab');
    if (g && g.type === 'rot') return cursorOf('spin');
    if (rDown) return cursorOf('spin');
    if (spaceDown || (!g && tool === 'hand')) return cursorOf('hand');
    if (g && g.type === 'move') return cursorOf('move');
    if (g && (g.type === 'tfscale' || g.type === 'tfrot')) return view_c.style.cursor;   // (keeps the one it started with)
    if (!g && e && p && ['lasso', 'marquee', 'stamp', 'magic'].includes(tool)) {
      const hd = handleAt(e, p);
      if (hd) return hd === 'scale' ? scaleCursor() : rotCursor();
      if (sel && (tool !== 'stamp' || sel.data) && hitSel(p) && (tool !== 'magic' || sel.data || !sel.mask || sel.mask[(p.y - sel.y) * sel.w + (p.x - sel.x)])) return cursorOf('move');
    }
    if (tool === 'magnifier') return cursorOf((e ? e.altKey : altDown) ? 'zoomout' : 'zoomin');
    if (tool === 'fill' && (e ? e.shiftKey : shiftDown)) return cursorOf('eraser');   // (Shift-click: fill with nothing)
    if (isShape(tool)) return cursorOf('cross');
    if (e && e.altKey && ['brush', 'spray', 'fill', 'line'].concat(isShape(tool) ? [tool] : []).includes(tool)) return cursorOf('eyedrop');
    return cursorOf(TOOL_CURSOR[tool] || 'cross');
  }
  function refreshCursor() { updateCursor(lastMoveEv ? new PointerEvent('pointermove', { clientX: lastMoveEv.clientX, clientY: lastMoveEv.clientY, altKey: altDown, shiftKey: shiftDown }) : null); }
  function updateCursor(e) {
    e = e || lastMoveEv; const p = e && hover;
    const c = cursorNow(e, p); if (view_c.style.cursor !== c) view_c.style.cursor = c;
  }
   // the last pointer used: a touch screen gets the turning knob (there's no cursor to show the corners turn)
  function selHandles() {   // in screen pixels on the level spread (the drawing turns them with the page)
    if (!sel || reading) return null;
    if (tool === 'stamp' ? !(sel.tf && sel.data) : !(tool === 'lasso' || tool === 'marquee' || tool === 'magic')) return null;
    const b = tfBox(), c = Math.cos(b.a), n = Math.sin(b.a), at = (u, v) => ({ x: view.x + (b.cx + u * c - v * n) * view.z, y: view.y + (b.cy + u * n + v * c) * view.z });
    return { poly: [at(-b.hw, -b.hh), at(b.hw, -b.hh), at(b.hw, b.hh), at(-b.hw, b.hh)], s: at(b.hw, b.hh), top: at(0, -b.hh), k: ptrKind === 'touch' ? at(0, -b.hh - 26 / view.z) : null, hw: b.hw * view.z, hh: b.hh * view.z, a: b.a };
  }
  function handleAt(e, p) {
    const hs = selHandles(); if (!hs) return null;
    const r = view_c.getBoundingClientRect(), q = scr2img(e.clientX - r.left, e.clientY - r.top);
    if (hs.k && Math.hypot(q.ux - hs.k.x, q.uy - hs.k.y) < 13) return 'rot';
    const reach = ptrKind === 'touch' ? 18 : 9, at = hs.poly.findIndex(k => Math.hypot(q.ux - k.x, q.uy - k.y) < reach);
    if (at >= 0) { rotCorner = at; return 'scale'; }
    // just outside a corner (as in Photoshop): turn it
    const cx = (hs.poly[0].x + hs.poly[2].x) / 2, cy = (hs.poly[0].y + hs.poly[2].y) / 2, c = Math.cos(hs.a), n = Math.sin(hs.a);
    const u = (q.ux - cx) * c + (q.uy - cy) * n, v = -(q.ux - cx) * n + (q.uy - cy) * c;
    const near = hs.poly.findIndex(k => Math.hypot(q.ux - k.x, q.uy - k.y) < 30);
    if ((Math.abs(u) > hs.hw || Math.abs(v) > hs.hh) && near >= 0) { rotCorner = near; return 'rot'; }
    return null;
  }
  function startTransform(kind, e, p) {
    if (!sel.data) liftSel(e.altKey);   // (Alt: transform a copy, leaving the original)
    if (!sel.tf) sel.tf = { kind: 'pixels', src: { w: sel.w, h: sel.h, data: sel.data.slice(), mask: sel.mask ? sel.mask.slice() : null }, bw: sel.w, bh: sel.h, scale: 1, sy: 1, ang: 0 };
    const cx = sel.x + sel.w / 2, cy = sel.y + sel.h / 2, t = sel.tf, c = Math.cos(t.ang), n = Math.sin(t.ang), dx = p.fx - cx, dy = p.fy - cy;
    return kind === 'scale' ? { type: 'tfscale', cx, cy, d0: Math.max(1, Math.hypot(dx, dy)), s0: t.scale, sy0: t.sy ?? t.scale, u0: dx * c + dy * n, v0: -dx * n + dy * c }
      : { type: 'tfrot', cx, cy, a0: Math.atan2(p.fy - cy, p.fx - cx), ang0: sel.tf.ang };
  }
  function transformPixels(src, kx, ky, a) {   // lifted pixels at kx by ky times the size, turned by a; each one sampled crisp (no blending)
    const w0 = src.w * kx, h0 = src.h * ky, cs = Math.cos(a), sn = Math.sin(a), ac = Math.abs(cs), as = Math.abs(sn);
    const w = Math.max(1, Math.ceil(w0 * ac + h0 * as - 1e-6)), h = Math.max(1, Math.ceil(w0 * as + h0 * ac - 1e-6));
    const d = new Uint8Array(w * h), m = new Uint8Array(w * h), hx = w / 2, hy = h / 2, ox = src.w / 2, oy = src.h / 2, ix = 1 / kx, iy = 1 / ky;
    for (let y = 0; y < h; y++) {
      const dy = y + .5 - hy;
      for (let x = 0; x < w; x++) {
        const dx = x + .5 - hx, u = Math.floor((dx * cs + dy * sn) * ix + ox), v = Math.floor((-dx * sn + dy * cs) * iy + oy);
        if (u < 0 || v < 0 || u >= src.w || v >= src.h) continue;
        const i = v * src.w + u; if (src.mask && !src.mask[i]) continue;
        const o = y * w + x; d[o] = src.data[i]; m[o] = 1;
      }
    }
    return { w, h, data: d, mask: m };
  }
  function retransform(cx, cy) {   // redraw the floating selection at its new size / angle, about the same centre
    const t = sel.tf, b = t.kind === 'sticker' ? stickerBitmap(t.i, t.scale, t.ang, t.col, t.fill) : transformPixels(t.src, t.scale, t.sy ?? t.scale, t.ang); if (!b) return;
    dirtyRect(sel.x, sel.y, sel.w, sel.h);
    Object.assign(sel, { w: b.w, h: b.h, data: b.data, mask: b.mask, x: Math.round(cx - b.w / 2), y: Math.round(cy - b.h / 2) });
    dirtyRect(sel.x, sel.y, sel.w, sel.h); flush();
  }
  let retfRaf = 0, retfArgs = null;   // a big selection is redrawn at most once a frame while you drag
  function queueRetransform(cx, cy) { retfArgs = [cx, cy]; if (!retfRaf) retfRaf = requestAnimationFrame(() => { retfRaf = 0; if (sel && sel.tf && sel.data) retransform(...retfArgs); }); }
  function flushRetransform() { if (retfRaf) { cancelAnimationFrame(retfRaf); retfRaf = 0; if (sel && sel.tf && sel.data) retransform(...retfArgs); } }
  // inside the selection (turned, if it's been turned)
  const hitSel = (p) => {
    if (!sel) return false;
    const b = tfBox(); if (!b.a) return p.x >= sel.x && p.y >= sel.y && p.x < sel.x + sel.w && p.y < sel.y + sel.h;
    const dx = p.fx - b.cx, dy = p.fy - b.cy, c = Math.cos(b.a), n = Math.sin(b.a);
    return Math.abs(dx * c + dy * n) <= b.hw && Math.abs(-dx * n + dy * c) <= b.hh;
  };

  function selOrAll(fnSel, fnAll) {
    if (sel) { if (!sel.data) liftSel(false); sel.tf = null; fnSel(sel); dirtyRect(sel.x, sel.y, sel.w, sel.h); flush(); }
    else if (fnAll) { commitSel(); beginEdit(); fnAll(); endEdit(); flush(); }
  }
  // a selection that's been resized or turned keeps that: the change goes into what it's drawn from, then it's redrawn
  function srcOfTf() {
    const t = sel.tf; if (t.kind !== 'sticker') return t;
    const b = stickerBitmap(t.i, t.scale, 0, t.col, t.fill); if (!b) return null;   // (a sticker becomes plain pixels at its size)
    sel.tf = { kind: 'pixels', src: { w: b.w, h: b.h, data: b.data, mask: b.mask }, bw: b.w, bh: b.h, scale: 1, sy: 1, ang: t.ang }; return sel.tf;
  }
  function changeTf(fn) {
    const t = srcOfTf(); if (!t) return false;
    fn(t); retransform(sel.x + sel.w / 2, sel.y + sel.h / 2); return true;
  }
  const flipped = (src, horiz) => {
    const d = new Uint8Array(src.data.length), m = src.mask ? new Uint8Array(src.mask.length) : null;
    for (let j = 0; j < src.h; j++) for (let i = 0; i < src.w; i++) { const a = j * src.w + i, b = horiz ? j * src.w + (src.w - 1 - i) : (src.h - 1 - j) * src.w + i; d[b] = src.data[a]; if (m) m[b] = src.mask[a]; }
    return { w: src.w, h: src.h, data: d, mask: m };
  };
  function flipSel(horiz) {
    if (sel && sel.tf && sel.data && changeTf((t) => { t.src = flipped(t.src, horiz); t.ang = -t.ang; })) return;
    selOrAll((s) => {
      const d = new Uint8Array(s.data.length), m = s.mask ? new Uint8Array(s.mask.length) : null;
      for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const a = j * s.w + i, b = horiz ? j * s.w + (s.w - 1 - i) : (s.h - 1 - j) * s.w + i; d[b] = s.data[a]; if (m) m[b] = s.mask[a]; }
      s.data = d; s.mask = m;
    }, () => {
      const o = px.slice();
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) set(x, y, horiz ? o[y * W + (W - 1 - x)] : o[(H - 1 - y) * W + x]);
    });
  }
  function rotateSel() {
    if (!sel) { showToast('select something to rotate'); return; }
    if (sel.tf && sel.data && changeTf((t) => { t.ang += Math.PI / 2; })) return;
    if (!sel.data) liftSel(false);
    const s = sel, cx = s.x + s.w / 2, cy = s.y + s.h / 2, nw = s.h, nh = s.w;
    const d = new Uint8Array(nw * nh), m = s.mask ? new Uint8Array(nw * nh) : null;
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const a = j * s.w + i, b = i * nw + (s.h - 1 - j); d[b] = s.data[a]; if (m) m[b] = s.mask[a]; }
    dirtyRect(s.x, s.y, s.w, s.h);
    s.x = Math.round(cx - nw / 2); s.y = Math.round(cy - nh / 2); s.w = nw; s.h = nh; s.data = d; s.mask = m; dirtyRect(s.x, s.y, s.w, s.h); flush();
  }
  function invertSel() {   // each colour becomes the palette colour nearest its opposite (see-through stays see-through)
    if (!sel) { showToast('select something to invert'); return; }
    const inv = (v) => v === CLEAR ? v : INV[v];
    if (sel.tf && sel.data && changeTf((t) => { const d = t.src.data.slice(); for (let k = 0; k < d.length; k++) if (!t.src.mask || t.src.mask[k]) d[k] = inv(d[k]); t.src = { ...t.src, data: d }; })) return;
    selOrAll((s) => { for (let k = 0; k < s.data.length; k++) if (!s.mask || s.mask[k]) s.data[k] = inv(s.data[k]); });
  }
  function clearSelPixels() {
    if (!sel) return;
    if (!sel.data) liftSel(false);
    dirtyRect(sel.x, sel.y, sel.w, sel.h); sel.data = null; endEdit(); sel = null; flush();
  }
  function copySel() {
    if (!sel) { showToast('nothing selected'); return false; }
    const s = sel; let d = s.data;
    if (!d) { d = new Uint8Array(s.w * s.h); for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const x = s.x + i, y = s.y + j; if (x >= 0 && y >= 0 && x < W && y < H && (!s.mask || s.mask[j * s.w + i])) d[j * s.w + i] = px[y * W + x]; } }
    clip = { w: s.w, h: s.h, x: s.x, y: s.y, data: d.slice(), mask: s.mask ? s.mask.slice() : null, res: H }; keep.set('clip', clip); return true;   // (x, y: where it came from, for paste in place)
  }
  keep.get('clip').then((c) => { if (c && c.data && !clip) clip = atSize(c); });   // (what you copied last time, in any book)
  // a selection's pixels, just what shows (not the paper, nor see-through), trimmed to them: for a stamp
  function selInk() {
    const s = sel, onPage = curLayer().base; let d = s.data;
    if (!d) { d = new Uint8Array(s.w * s.h).fill(CLEAR); for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const x = s.x + i, y = s.y + j; if (x >= 0 && y >= 0 && x < W && y < H) d[j * s.w + i] = px[y * W + x]; } }
    const on = (k) => (!s.mask || s.mask[k]) && d[k] !== CLEAR && !(onPage && (d[k] === 0 || d[k] >= CARD));
    let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) if (on(j * s.w + i)) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; }
    if (x1 < 0) return null;
    const w = x1 - x0 + 1, h = y1 - y0 + 1, data = new Uint8Array(w * h), mask = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (j + y0) * s.w + i + x0; if (on(k)) { data[j * w + i] = d[k]; mask[j * w + i] = 1; } }
    return { w, h, data, mask };
  }
  function stampThumb(o) {   // a small picture of a stamp for the tray (its own colours, nothing behind)
    const s = Math.min(1, 116 / o.w, 116 / o.h), tw = Math.max(1, Math.round(o.w * s)), th = Math.max(1, Math.round(o.h * s));
    const c = document.createElement('canvas'); c.width = tw; c.height = th; const x = c.getContext('2d'), id = x.createImageData(tw, th), d32 = new Uint32Array(id.data.buffer);
    for (let y = 0; y < th; y++) for (let xx = 0; xx < tw; xx++) { const k = Math.min(o.h - 1, (y / s) | 0) * o.w + Math.min(o.w - 1, (xx / s) | 0); if (o.mask[k]) d32[y * tw + xx] = o.data[k] ? PAL32[o.data[k]] : 0xffffffff; }
    x.putImageData(id, 0, 0); return c.toDataURL('image/png');
  }
  let myStamps = [], myStampPick = null;   // your own stamps (newest first); myStampPick: the one picked, if it's one of yours
  keep.get('stamps').then((l) => { if (Array.isArray(l)) { myStamps = l; buildTray(); } });
  function saveStamp() {
    if (!sel) { showToast('select something first'); return; }
    const o = selInk(); if (!o) { showToast('nothing drawn there to make a stamp of'); return; }
    if (o.w * o.h > 4e6) { showToast('that’s too big for a stamp'); return; }
    const st = { id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), ...o, res: H, thumb: stampThumb(o) };
    myStamps = [st, ...myStamps].slice(0, 40); keep.set('stamps', myStamps);
    buildTray(); tray.classList.add('on'); showToast('saved as a stamp: it’s at the top of Stickers');
  }
  function dropStamp(id) { myStamps = myStamps.filter(s => s.id !== id); if (myStampPick === id) myStampPick = null; keep.set('stamps', myStamps); buildTray(); }
  function cutSel() { if (copySel()) clearSelPixels(); }
  function pasteClip(inPlace) {   // (in place: exactly where it was copied from; otherwise the middle of what you're looking at)
    if (!clip) { showToast('clipboard is empty'); return; }
    const c = viewCenter(), here = inPlace && clip.x != null; setTool('marquee', true);
    newFloat(here ? clip.x : Math.round(c.x - clip.w / 2), here ? clip.y : Math.round(c.y - clip.h / 2), clip.w, clip.h, clip.data.slice(), clip.mask ? clip.mask.slice() : null);
  }
  function selectAll() { commitSel(); sel = { x: 0, y: 0, w: W, h: H, data: null, mask: null }; setTool('marquee', true); needRender = true; kick(); }

  /* ---------- coordinate / view ---------- */
  const sw = () => stage.clientWidth, sh = () => stage.clientHeight;
  // screen <-> page. The spread turns about its centre on screen (the pivot), so a screen point is first
  // turned back about the pivot (giving where it would be on the level spread), then scaled into page pixels.
  const pivot = () => ({ x: view.x + W * view.z / 2, y: view.y + H * view.z / 2 });
  function scr2img(sx, sy) {
    const c = pivot(), cs = Math.cos(view.r), sn = Math.sin(view.r), dx = sx - c.x, dy = sy - c.y;
    const ux = c.x + dx * cs + dy * sn, uy = c.y - dx * sn + dy * cs;   // turned back by -r
    return { fx: (ux - view.x) / view.z, fy: (uy - view.y) / view.z, ux, uy };
  }
  function img2scr(ix, iy) {
    const c = pivot(), dx = view.x + ix * view.z - c.x, dy = view.y + iy * view.z - c.y, cs = Math.cos(view.r), sn = Math.sin(view.r);
    return { x: c.x + dx * cs - dy * sn, y: c.y + dx * sn + dy * cs };
  }
  function anchor(ix, iy, sx, sy) {   // move the spread so page point (ix, iy) sits at screen (sx, sy), keeping its zoom and turn
    const z = view.z, cs = Math.cos(view.r), sn = Math.sin(view.r), dx = (ix - W / 2) * z, dy = (iy - H / 2) * z;
    view.x = sx - W * z / 2 - (dx * cs - dy * sn); view.y = sy - H * z / 2 - (dx * sn + dy * cs);
  }
  const toImg = (e) => { const r = view_c.getBoundingClientRect(), q = scr2img(e.clientX - r.left, e.clientY - r.top); return { x: Math.floor(q.fx), y: Math.floor(q.fy), fx: q.fx, fy: q.fy }; };
  const viewCenter = () => { const q = scr2img(sw() / 2, sh() / 2); return { x: Math.max(0, Math.min(W, q.fx)), y: Math.max(0, Math.min(H, q.fy)) }; };
  // the zoom at which the spread, turned by r, just fits the window
  const padB = () => phoneNow() ? 0 : PAD_B, pagerH = () => phoneNow() ? 0 : PAGER_H, sideGap = () => phoneNow() ? 12 : 24;
  const fitZRot = (r) => { const c = Math.abs(Math.cos(r)), n = Math.abs(Math.sin(r)); return Math.min((sw() - sideGap()) / (W * c + H * n), (sh() - padB() - 12) / (W * n + H * c)); };
  const fitZ = () => fitZRot(0);
  // a fitted spread sits with equal space above it, between it and the pager, and under the pager
  const gap = () => Math.max(6, (sh() - H * fitZ() - pagerH()) / 3);
  function clampView() {
    const vw = sw(), vh = sh() - padB(), iw = W * view.z, ih = H * view.z, gp = gap();
    const pb = root.classList.contains('phone') && innerHeight > innerWidth ? 6 : gp;   // (an upright phone: pinned to the bottom)
    if (pager.style.bottom !== pb + 'px') pager.style.bottom = pb + 'px';
    const cs = Math.abs(Math.cos(view.r)), sn = Math.abs(Math.sin(view.r)), ew = iw * cs + ih * sn, eh = iw * sn + ih * cs;   // the box it covers, turned
    // put it wherever you like, as long as a little of it (80px) stays in the window
    const m = 80; let cx = view.x + iw / 2, cy = view.y + ih / 2;
    cx = Math.min(sw() - m + ew / 2, Math.max(m - ew / 2, cx));
    cy = Math.min(sh() - m + eh / 2, Math.max(m - eh / 2, cy));
    view.x = cx - iw / 2; view.y = cy - ih / 2;
  }
  // fit: the whole spread in the window, in its usual spot (centred, even gaps round the pager). level: straighten it too
  function fit(level = true) {
    if (level) view.r = 0; const z = fitZRot(view.r); view.z = z; prevView = null; fitted = true;
    const iw = W * z, ih = H * z, eh = iw * Math.abs(Math.sin(view.r)) + ih * Math.abs(Math.cos(view.r));
    view.x = sw() / 2 - iw / 2; view.y = Math.max(6 + eh / 2, gap() + H * fitZ() / 2) - ih / 2;
    if (phoneNow()) view.y = Math.max(6, (sh() - ih) / 2);   // (a phone: in the middle)
    clampView(); needRender = true; kick();
  }
  // turning: a book that's fitted to the window stays wholly in view as it turns (shrinking just enough);
  // zoomed in, it turns about the pointer at the same zoom
  function rotateAt(r, sx, sy) {
    if (fitted) { view.r = r; view.z = fitZRot(r); clampView(); needRender = true; kick(); return; }
    const q = scr2img(sx, sy); view.r = r; anchor(q.fx, q.fy, sx, sy); clampView(); needRender = true; kick();
  }
  // let go within 3 degrees of square and it settles there
  function snapRot() {
    let r = Math.atan2(Math.sin(view.r), Math.cos(view.r)); const q = Math.round(r / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(r - q) < 3 * Math.PI / 180) r = q;
    if (r !== view.r) { const c2 = pivot(); rotateAt(r, c2.x, c2.y); }   // (about its centre, so nothing else moves)
  }
  function zoomAt(z, cx, cy) { z = Math.max(0.03, Math.min(32, z)); fitted = false; const q = scr2img(cx, cy); view.z = z; anchor(q.fx, q.fy, cx, cy); clampView(); needRender = true; kick(); }
  function zoomGesture(gg, e) {
    const r = view_c.getBoundingClientRect();
    if (gg.b && !gg.out) {   // a box: fit it to the window
      const x0 = Math.min(gg.a.fx, gg.b.fx), x1 = Math.max(gg.a.fx, gg.b.fx), y0 = Math.min(gg.a.fy, gg.b.fy), y1 = Math.max(gg.a.fy, gg.b.fy);
      const z = Math.max(0.03, Math.min(32, Math.min(sw() / Math.max(8, x1 - x0), sh() / Math.max(8, y1 - y0)) * 0.92));
      view.z = z; fitted = false; anchor((x0 + x1) / 2, (y0 + y1) / 2, sw() / 2, sh() / 2); prevView = null; clampView(); needRender = true; kick(); return;
    }
    const steps = [0.03, 0.05, 0.08, 0.12, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32];   // like any paint program
    const z = gg.out ? (steps.filter(s => s < view.z * 0.99).pop() || steps[0]) : (steps.find(s => s > view.z * 1.01) || 32);
    zoomAt(z, e.clientX - r.left, e.clientY - r.top);
  }
  function fatbits(at) {
    if (view.z >= 6) { if (prevView) { view = prevView; prevView = null; fitted = false; clampView(); needRender = true; kick(); } else fit(); return; }
    prevView = { ...view };
    const c = at ? { x: at.fx, y: at.fy } : viewCenter(); view.z = 8; fitted = false; anchor(c.x, c.y, sw() / 2, sh() / 2); clampView(); needRender = true; kick();
  }

  /* ---------- rendering ---------- */
  function resizeView() {
    const dpr = window.devicePixelRatio || 1; view_c.width = Math.max(1, sw() * dpr); view_c.height = Math.max(1, sh() * dpr);
    vctx.setTransform(dpr, 0, 0, dpr, 0, 0); needRender = true; kick();
  }
  let coverTick = 0;
  let remoteMoving = false;
  function kick() { if (!antsRaf && !destroyed) antsRaf = requestAnimationFrame(frame); }
  function frame(t) {
    antsRaf = 0; if (destroyed) return;
    render(t);
    if (sel || g || turn) antsRaf = requestAnimationFrame(frame);
    else if (remoteMoving) { needRender = true; antsRaf = requestAnimationFrame(frame); }   // (someone's pointer still gliding)
    else if (cur && cur.cover && !pending) { clearTimeout(coverTick); coverTick = setTimeout(kick, 40); }   // (the cover's kaleidoscope moves: ~25 frames a second)
  }
  // how much smaller than the real pages a page turn can be drawn without looking soft
  function turnScale() { return Math.max(minScale(), Math.floor(1 / (view.z * (window.devicePixelRatio || 1)))); }
  const sharpEnough = (c) => c && c.width >= Math.ceil(W / turnScale()) - 1;
  const turnPool = [null, null, null]; let turnPoolI = 0;   // (three canvases, used in turn, for the pictures a page turn flips: never a new one each turn)
  function smallCopy(src) {
    const s = turnScale(); let c = turnPool[turnPoolI]; if (!c) c = turnPool[turnPoolI] = document.createElement('canvas'); turnPoolI = (turnPoolI + 1) % turnPool.length;
    c.width = Math.ceil(W / s); c.height = Math.ceil(H / s);
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    if (src === buf && cur && cur.cover && opts.coverArt) opts.coverArt(x, 0, 0, c.width, c.height, performance.now() / 1000);
    x.drawImage(src, 0, 0, c.width, c.height); return c;
  }
  function drawTurn(c, tn) {   // the flipbook: a page lifting off the gutter, drawn as perspective strips
    const pw = W * view.z, ph = H * view.z, half = pw / 2, gx = view.x + half, cy = view.y + ph / 2, d = tn.dir;
    const L = d > 0 ? tn.a : tn.b, Rt = d > 0 ? tn.b : tn.a;   // what lies flat underneath
    c.drawImage(L, 0, 0, L.width / 2, L.height, view.x, view.y, half, ph); c.drawImage(Rt, Rt.width / 2, 0, Rt.width / 2, Rt.height, gx, view.y, half, ph);
    const th = Math.max(0, Math.min(1, tn.p)) * Math.PI, cos = Math.cos(th), sin = Math.sin(th), front = th < Math.PI / 2;
    // the shadow the flap throws on the page it is about to cover
    const shSide = front ? d : -d;
    c.save(); const sg = c.createLinearGradient(gx, 0, gx + shSide * half, 0); sg.addColorStop(0, `rgba(0,0,0,${0.28 * sin})`); sg.addColorStop(Math.min(1, Math.abs(cos) + 0.12), 'rgba(0,0,0,0)');
    c.fillStyle = sg; c.fillRect(Math.min(gx, gx + shSide * half), view.y, half, ph); c.restore();
    c.restore(); c.save();   // the lifting page may rise past the page outline, so it isn't clipped to the rounded corners
    // the page bends as it goes, paper not board: turned by a tap its far edge trails behind; pulled by a finger, the edge
    // you're holding leads. (none at either end, so it lifts off and lands flat)
    const P = half * 3.2, N = 96;
    const motion = tn.mode === 'drag' ? -0.55 : (tn.to != null && tn.from != null && tn.to < tn.from ? -1 : 1) * 0.95;
    const bend = motion * Math.sin(th);
    const pts = []; let x = 0, z = 0;
    for (let i = 0; i <= N; i++) {
      const u = i / N; pts.push({ u, x, z });
      const phi = Math.max(0, Math.min(Math.PI, th + bend * (0.5 - (u + 0.5 / N)) * 1.6)); x += Math.cos(phi) * half / N; z += Math.sin(phi) * half / N;
    }
    const strips = [];
    for (let i = 0; i < N; i++) {
      const A = pts[i], B = pts[i + 1], kA = P / (P - A.z * 0.9), kB = P / (P - B.z * 0.9), k = (kA + kB) / 2;
      const XA = gx + d * A.x * kA, XB = gx + d * B.x * kB, out = (XB - XA) * d > 0;   // (the side you see: the front while it still runs outward)
      strips.push({ u0: A.u, u1: B.u, x0: Math.min(XA, XB), w: Math.abs(XB - XA) + 0.6, hgt: ph * k, z: (A.z + B.z) / 2, front: out, c: (B.x - A.x) / (half / N) });
    }
    strips.sort((a, b) => a.z - b.z);   // farthest first, so a fold drawn over itself shows the nearer part
    for (const st of strips) {
      // front shows the outgoing page's turning half, back shows the incoming page's other half
      const src = st.front ? tn.a : tn.b, sw2 = src.width / 2, fromRight = (d > 0) === st.front, s0 = fromRight ? sw2 + st.u0 * sw2 : sw2 - st.u1 * sw2;
      c.drawImage(src, s0, 0, sw2 / N, src.height, st.x0, cy - st.hgt / 2, st.w, st.hgt);
      const cs = Math.max(-1, Math.min(1, st.c)), shade = st.front ? 0.22 * (1 - cs) * (0.4 + st.u0) : 0.18 * (1 + cs) * (1.2 - st.u0);
      if (shade > 0.01) { c.fillStyle = `rgba(0,0,0,${shade})`; c.fillRect(st.x0, cy - st.hgt / 2, st.w, st.hgt); }
    }
  }
  let blankPic = null;   // plain paper, for a page pulled before the next spread's picture has come
  function blankFor(s) { const k = s + (paperOn ? 'p' + paperTint : ''); if (!blankPic || blankPic.k !== k) blankPic = { k, c: previewCanvas(new Uint8Array(W * H), null, s) }; return blankPic.c; }
  setTimeout(() => { if (!destroyed) try { blankFor(turnScale()); } catch (e) {} }, 3000);   // (made ahead, while nothing's happening)
  let shadowFrom = opts.instant ? Infinity : null;   // (opening from the closed book: no shadow until it has landed)
  function reveal() { shadowFrom = null; needRender = true; kick(); updateCursor(); }
  function render(t) {
    const c = vctx; c.save(); c.clearRect(0, 0, sw(), sh());
    if (reading) { c.fillStyle = '#fff'; c.fillRect(0, 0, sw(), sh()); } else if (!deskGL || !deskOn) { c.fillStyle = '#7a7a7a'; c.fillRect(0, 0, sw(), sh()); }
    if (view.r) { const pc = pivot(); c.translate(pc.x, pc.y); c.rotate(view.r); c.translate(-pc.x, -pc.y); }
    const pw = W * view.z, ph = H * view.z;
    const cr = CORNER * view.z, spread = (ox, oy) => { c.beginPath(); c.roundRect(view.x + ox, view.y + oy, pw, ph, cr); };
    if (reading) {
      let k = 1;
      if (shadowFrom === Infinity) k = 0;
      else if (shadowFrom !== null) { k = Math.max(0, Math.min(1, (performance.now() - shadowFrom) / 600)); if (k < 1) requestAnimationFrame(() => { needRender = true; kick(); }); else shadowFrom = null; k = k * k * (3 - 2 * k); }
      c.save(); c.shadowColor = `rgba(0,0,0,${(0.22 * k).toFixed(3)})`; c.shadowBlur = 26; c.shadowOffsetY = 10 * k; c.fillStyle = '#fff'; spread(0, 0); c.fill(); c.restore();
    }
    else { c.fillStyle = '#000'; spread(4, 4); c.fill(); }
    c.save(); spread(0, 0); c.clip();   // the pages themselves, with rounded outer corners
    c.imageSmoothingEnabled = view.z < 1; c.imageSmoothingQuality = 'high';   // (shrunk carefully, like the pictures a turn shows, so nothing jumps when it lands)
    if (turn) {
      if (turn.mode === 'auto' || turn.mode === 'settle') {
        if (turn.t0 == null) turn.t0 = performance.now();
        const k = Math.min(1, (performance.now() - turn.t0) / turn.dur), e = 1 - Math.pow(1 - k, 2.2);   // moves the moment you click, settles softly
        turn.p = turn.from + (turn.to - turn.from) * e;
        if (k >= 1) { if (turn.to === 0) turn = null; else if (turn.onDone) { const f = turn.onDone; turn.onDone = null; turn.mode = 'hold'; f(); } else turn = null; }
      }
      if (turn && turn.b) { drawTurn(c, turn); c.restore(); c.restore(); return; }
    }
    if (cur && cur.cover && opts.coverArt) opts.coverArt(c, view.x, view.y, pw, ph, (t || performance.now()) / 1000);   // the cover, alive, under its layers
    c.drawImage(buf, view.x, view.y, pw, ph); c.restore();
    if (gridOn && view.z >= 6) {
      c.strokeStyle = 'rgba(0,0,0,.18)'; c.lineWidth = 1; c.beginPath();
      const cn = [[0, 0], [sw(), 0], [0, sh()], [sw(), sh()]].map(([a, b]) => scr2img(a, b));   // the page area the window shows
      const x0 = Math.max(0, Math.floor(Math.min(...cn.map(q => q.fx)))), x1 = Math.min(W, Math.ceil(Math.max(...cn.map(q => q.fx))));
      const y0 = Math.max(0, Math.floor(Math.min(...cn.map(q => q.fy)))), y1 = Math.min(H, Math.ceil(Math.max(...cn.map(q => q.fy))));
      for (let x = x0; x <= x1; x++) { const X = Math.round(view.x + x * view.z) + .5; c.moveTo(X, view.y + y0 * view.z); c.lineTo(X, view.y + y1 * view.z); }
      for (let y = y0; y <= y1; y++) { const Y = Math.round(view.y + y * view.z) + .5; c.moveTo(view.x + x0 * view.z, Y); c.lineTo(view.x + x1 * view.z, Y); }
      c.stroke();
    }
    if (g && g.type === 'lasso' && g.pts.length > 1) {
      const off = ((t || 0) / 60) % 8; c.beginPath(); g.pts.forEach((q, i) => { const X = view.x + q[0] * view.z, Y = view.y + q[1] * view.z; if (i) c.lineTo(X, Y); else c.moveTo(X, Y); });
      c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.stroke(); c.strokeStyle = '#000'; c.setLineDash([4, 4]); c.lineDashOffset = -off; c.stroke(); c.setLineDash([]);
    } else if (g && g.type === 'gradfill' && g.b) {
      const X0 = view.x + (g.a.x + .5) * view.z, Y0 = view.y + (g.a.y + .5) * view.z, X1 = view.x + (g.b.x + .5) * view.z, Y1 = view.y + (g.b.y + .5) * view.z;
      c.lineWidth = 3; c.strokeStyle = '#fff'; c.beginPath(); c.moveTo(X0, Y0); c.lineTo(X1, Y1); c.stroke();
      c.lineWidth = 1.5; c.strokeStyle = '#000'; c.setLineDash([5, 4]); c.stroke(); c.setLineDash([]);
      c.fillStyle = PALETTE[fg]; c.beginPath(); c.arc(X0, Y0, 5, 0, 6.283); c.fill(); c.stroke();
      c.fillStyle = PALETTE[bg]; c.beginPath(); c.arc(X1, Y1, 5, 0, 6.283); c.fill(); c.stroke();
    } else if (g && g.type === 'zoom' && g.b) {
      const X = view.x + Math.min(g.a.fx, g.b.fx) * view.z, Y = view.y + Math.min(g.a.fy, g.b.fy) * view.z, w = Math.abs(g.b.fx - g.a.fx) * view.z, h = Math.abs(g.b.fy - g.a.fy) * view.z;
      c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.setLineDash([]); c.strokeRect(X + .5, Y + .5, w, h);
      c.strokeStyle = '#000'; c.setLineDash([4, 4]); c.strokeRect(X + .5, Y + .5, w, h); c.setLineDash([]);
    } else if (sel && sel.magic && !sel.tf && sel.mask) {   // the magic select's ants, along the edge
      // (one cell for every screen pixel or so when zoomed out, so the edge doesn't vanish; never a picture over 4096 wide)
      const fz = Math.max(2 ** Math.floor(Math.log2(Math.max(1, 1 / view.z))), Math.ceil(Math.max(sel.w, sel.h) / 4096)), ec = magicEdges(fz, Math.floor((t || 0) / 300) % 2);
      c.save(); c.imageSmoothingEnabled = false; c.drawImage(ec, view.x + sel.x * view.z, view.y + sel.y * view.z, ec.width * fz * view.z, ec.height * fz * view.z); c.restore();
      const hs = selHandles(), b = tfBox();
      if (hs) {
        c.lineWidth = 1.5; c.strokeStyle = '#000'; c.fillStyle = '#fff';
        if (hs.k) { c.beginPath(); c.moveTo(hs.top.x, hs.top.y); c.lineTo(hs.k.x, hs.k.y); c.stroke(); c.beginPath(); c.arc(hs.k.x, hs.k.y, 6, 0, 6.283); c.fill(); c.stroke(); }
      }
    } else if (sel) {
      const off = ((t || 0) / 60) % 8, b = tfBox(), bc = Math.cos(b.a), bn = Math.sin(b.a);
      const at = (u, v) => [view.x + (b.cx + u * bc - v * bn) * view.z, view.y + (b.cy + u * bn + v * bc) * view.z];
      const box = () => { c.beginPath(); [at(-b.hw, -b.hh), at(b.hw, -b.hh), at(b.hw, b.hh), at(-b.hw, b.hh)].forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); };
      c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.setLineDash([]); box(); c.stroke();
      c.strokeStyle = '#000'; c.setLineDash([4, 4]); c.lineDashOffset = -off; box(); c.stroke(); c.setLineDash([]);
      const hs = selHandles();
      if (hs) {
        c.lineWidth = 1.5; c.strokeStyle = '#000'; c.fillStyle = '#fff';
        if (hs.k) { c.beginPath(); c.moveTo(hs.top.x, hs.top.y); c.lineTo(hs.k.x, hs.k.y); c.stroke(); c.beginPath(); c.arc(hs.k.x, hs.k.y, 6, 0, 6.283); c.fill(); c.stroke(); }
      }
    }
    remoteMoving = false;
    if (remote.size) {
      const now = performance.now();
      for (const [, rc] of remote) {   // (still: it stays where it is, with nothing sent)
        const f = Math.min(1, (now - rc.t) / rc.dur); rc.x = rc.fx + (rc.tx - rc.fx) * f; rc.y = rc.fy + (rc.ty - rc.fy) * f;
        if (f < 1) remoteMoving = true;
        const X = view.x + rc.x * view.z, Y = view.y + rc.y * view.z, im = remoteImg(rc.tool), hoverScr = hover ? { x: view.x + hover.fx * view.z, y: view.y + hover.fy * view.z } : null;
        c.save(); c.translate(X, Y); c.rotate(-view.r);   // (upright on screen, whichever way the page is turned)
        if (reading && READ_CURSOR_QUIET) { c.globalAlpha = 0.55; c.scale(0.72, 0.72); }   // (while reading: smaller and fainter, company more than pointing)
        if (im.ready) c.drawImage(im.img, -im.hx, -im.hy, 24, 24);
        c.beginPath(); c.arc(im.ready ? 24 - im.hx : 8, im.ready ? 24 - im.hy : 8, 5, 0, 6.283); c.fillStyle = rc.color; c.fill(); c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.stroke(); c.lineWidth = 1; c.strokeStyle = '#000'; c.beginPath(); c.arc(im.ready ? 24 - im.hx : 8, im.ready ? 24 - im.hy : 8, 6.2, 0, 6.283); c.stroke();
        if (rc.name && hoverScr && Math.hypot(hoverScr.x - X, hoverScr.y - Y) < 22) {   // (pointing at them: who they are)
          c.font = '12px Monaco, Menlo, Consolas, monospace'; const tw = c.measureText(rc.name).width, lx = 26, ly = 6;
          c.fillStyle = '#fff'; c.fillRect(lx, ly, tw + 12, 20); c.strokeStyle = '#000'; c.lineWidth = 1; c.strokeRect(lx + .5, ly + .5, tw + 11, 19);
          c.fillStyle = rc.color; c.fillRect(lx + 1, ly + 1, 3, 18); c.fillStyle = '#000'; c.textBaseline = 'middle'; c.fillText(rc.name, lx + 8, ly + 10.5);
        }
        c.restore();
      }
    }
    if (hover && !g && !reading && ['brush', 'eraser', 'spray', 'pencil'].includes(tool)) {
      c.strokeStyle = '#f00'; c.lineWidth = 1;
      if (tool === 'brush' || tool === 'eraser') { const s = brushShape(); if (s.type === 'o') { c.beginPath(); c.ellipse(view.x + hover.x * view.z, view.y + hover.y * view.z, s.w * view.z / 2, s.h * view.z / 2, 0, 0, 6.283); c.stroke(); } else c.strokeRect(view.x + (hover.x - (s.w >> 1)) * view.z + .5, view.y + (hover.y - (s.h >> 1)) * view.z + .5, s.w * view.z, s.h * view.z); }
      else if (tool === 'spray') { c.beginPath(); c.arc(view.x + hover.fx * view.z, view.y + hover.fy * view.z, SPRAYR[lw] * view.z, 0, 6.283); c.stroke(); }
      else { const s = LWIDTHS[lw]; if (s > 1 || view.z >= 3) c.strokeRect(view.x + (hover.x - (s >> 1)) * view.z + .5, view.y + (hover.y - (s >> 1)) * view.z + .5, s * view.z, s * view.z); }
    }
    c.restore();
    if (view.z >= 4) { // fatbits actual-size window
      prev.classList.add('on'); const p = prev.getContext('2d'); const cc = viewCenter();
      p.imageSmoothingEnabled = false; p.fillStyle = '#fff'; p.fillRect(0, 0, 120, 120);
      p.drawImage(buf, Math.round(cc.x) - 60, Math.round(cc.y) - 60, 120, 120, 0, 0, 120, 120);
      p.strokeStyle = '#f00'; const vw = Math.min(118, sw() / view.z), vh = Math.min(118, sh() / view.z); p.strokeRect(60 - vw / 2, 60 - vh / 2, vw, vh);
    } else prev.classList.remove('on');
  }

  /* ---------- drawing primitives ---------- */
  function bresenham(x0, y0, x1, y1, fn) {
    let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
    for (;;) { fn(x0, y0); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
  }
  function stampShape(s, cx, cy, mode) { // mode: 'pat' or value
    const ox = cx - (s.w >> 1), oy = cy - (s.h >> 1);
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) if (s.bits[j * s.w + i]) { const x = ox + i, y = oy + j; if (mode === 'pat') put(x, y); else set(x, y, mode); }
  }
  function shapeEdge(s) {   // the shape's outline: its pixels with a neighbour (of 8) outside it
    if (s.edge) return s.edge;
    const out = [], at = (i, j) => i >= 0 && j >= 0 && i < s.w && j < s.h && s.bits[j * s.w + i];
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) {
      if (!s.bits[j * s.w + i]) continue;
      if (!at(i - 1, j) || !at(i + 1, j) || !at(i, j - 1) || !at(i, j + 1) || !at(i - 1, j - 1) || !at(i + 1, j - 1) || !at(i - 1, j + 1) || !at(i + 1, j + 1)) out.push(i, j);
    }
    return (s.edge = Int16Array.from(out));
  }
  function stampEdge(s, cx, cy, mode) {
    const ox = cx - (s.w >> 1), oy = cy - (s.h >> 1), e = shapeEdge(s);
    if (mode === 'pat') for (let k = 0; k < e.length; k += 2) put(ox + e[k], oy + e[k + 1]);
    else for (let k = 0; k < e.length; k += 2) set(ox + e[k], oy + e[k + 1], mode);
  }
  // a stroke from (x0, y0) to (x1, y1): the whole shape at the start (unless it's already there), then its outline along the way
  function stampPath(s, x0, y0, x1, y1, mode, startDone) {
    if (!startDone) stampShape(s, x0, y0, mode);
    if (s.w * s.h <= 9 || rainFg != null) { bresenham(x0, y0, x1, y1, (x, y) => stampShape(s, x, y, mode)); return; }   // tiny brushes (and the rainbow, whose colour keeps changing): the whole shape every step
    bresenham(x0, y0, x1, y1, (x, y) => stampEdge(s, x, y, mode));
  }
  const lineShape = () => (LWIDTHS[lw] === 1 ? BSHAPES[0] && mkShape('s', 1, 1) : mkShape('o', LWIDTHS[lw], LWIDTHS[lw]));
  let _ls = null, _lsw = -1; const lshape = () => { if (_lsw !== lw) { _ls = lineShape(); _lsw = lw; } return _ls; };
  const strokeLine = (x0, y0, x1, y1, mode) => stampPath(lshape(), x0, y0, x1, y1, mode);
  let _bs = null, _bsk = ''; const brushShape = () => { const k = bshape + ':' + lw; if (k !== _bsk) { const b = BSHAPES[bshape], f = BSCALE[lw]; _bs = f === 1 ? b : mkShape(b.type, Math.max(1, Math.round(b.w * f)), Math.max(1, Math.round(b.h * f))); _bsk = k; } return _bs; };

  // filling inside a selection stays inside it (the selection's edge is a wall); filling outside one lets it go
  let fillErase = false, fillGrad = null;   // (fillGrad: {a, b}, the gradient's start and end)
  const BAYER8 = (() => { const m = [0]; for (let n = 1; n < 8; n *= 2) { const o = []; for (let y = 0; y < 2 * n; y++) for (let x = 0; x < 2 * n; x++) o.push(4 * m[(y % n) * n + (x % n)] + [0, 2, 3, 1][(y >= n) * 2 + (x >= n)]); m.length = 0; m.push(...o); } return m; })();   // ordered dither, 0..63   // (Shift with the bucket: the area is filled with nothing: the paper on the page, see-through on a layer)
  function fillAt(p, swap, erase, grad) {   // (swap: right-click, the inside and outside colours trade places)
    if (erase) { fillErase = true; try { fillAt(p, false); } finally { fillErase = false; } return; }
    if (grad) { fillGrad = grad; try { fillAt(p, swap); } finally { fillGrad = null; } return; }
    if (swap) { const t = fg; fg = bg; bg = t; try { fillAt(p, false); } finally { const u = fg; fg = bg; bg = u; } return; }
    if (sel && sel.data) commitSel();   // (a floating selection is put down first; its outline stays)
    const s = sel && !sel.preview ? sel : null;
    const inside = s && p.x >= s.x && p.y >= s.y && p.x < s.x + s.w && p.y < s.y + s.h && (!s.mask || s.mask[(p.y - s.y) * s.w + (p.x - s.x)]);
    if (!inside) clearSel();
    beginEdit(); floodFill(p.x, p.y, inside ? { x: s.x, y: s.y, w: s.w, h: s.h, mask: s.mask } : null); endEdit(); flush();
    if (inside) { needRender = true; kick(); }
  }
  function floodFill(sx, sy, clip) {   // scanline fill; pages are big, so no per-pixel arrays
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return;
    // the area is found in this layer, or (all layers) in the spread as you see it; the paint goes on this layer
    const src = fillAll ? flatten(basePx, null, baseMeta, upper) : px;
    const target = src[sy * W + sx], vis = new Uint8Array(W * H);
    if (clip) {   // outside the selection counts as already done
      vis.fill(1);
      for (let j = 0; j < clip.h; j++) { const y = clip.y + j; if (y < 0 || y >= H) continue; for (let i = 0; i < clip.w; i++) { const x = clip.x + i; if (x >= 0 && x < W && (!clip.mask || clip.mask[j * clip.w + i])) vis[y * W + x] = 0; } }
    }
    let stack = new Int32Array(4096), sp = 0, runs = new Int32Array(3 * 4096), nr3 = 0;   // (runs: y, x0, x1 of the area, painted after it's found)
    const push = (x, y) => { if (sp + 2 > stack.length) { const n = new Int32Array(stack.length * 2); n.set(stack); stack = n; } stack[sp++] = x; stack[sp++] = y; };
    push(sx, sy);
    while (sp) {
      const y = stack[--sp]; let x = stack[--sp]; const row = y * W;
      if (vis[row + x] || src[row + x] !== target) continue;
      let x0 = x; while (x0 > 0 && !vis[row + x0 - 1] && src[row + x0 - 1] === target) x0--;
      let x1 = x; while (x1 < W - 1 && !vis[row + x1 + 1] && src[row + x1 + 1] === target) x1++;
      for (let xx = x0; xx <= x1; xx++) vis[row + xx] = 1;
      for (const ny of [y - 1, y + 1]) {
        if (ny < 0 || ny >= H) continue; const nr = ny * W; let inRun = false;
        for (let xx = x0; xx <= x1; xx++) {
          const ok = !vis[nr + xx] && src[nr + xx] === target;
          if (ok && !inRun) { push(xx, ny); inRun = true; } else if (!ok) inRun = false;
        }
      }
      if (nr3 + 3 > runs.length) { const n = new Int32Array(runs.length * 2); n.set(runs); runs = n; }
      runs[nr3++] = y; runs[nr3++] = x0; runs[nr3++] = x1;
    }
    // paint it: nothing (Shift), a dithered gradient, or the pattern
    let col = (x, y) => patCol(x, y);
    if (fillErase) { const v = blankV(); col = () => v; }
    else if (fillGrad) {
      let { a, b } = fillGrad;
      if (!b || Math.hypot(b.x - a.x, b.y - a.y) < 4 * K) {   // (a click: top to bottom of the area)
        let ya = H, yb = -1; for (let k = 0; k < nr3; k += 3) { if (runs[k] < ya) ya = runs[k]; if (runs[k] > yb) yb = runs[k]; }
        a = { x: a.x, y: ya }; b = { x: a.x, y: Math.max(ya + 1, yb) };
      }
      const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, inside = bg === WHITE ? 0 : bg;
      col = (x, y) => {   // 0 at the start (the pattern) to 1 at the end (the inside colour), dithered in chunky cells like the patterns
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)), cx = (x / PK) | 0, cy = (y / PK) | 0;
        return t * 64 > BAYER8[(cy & 7) * 8 + (cx & 7)] + 0.5 ? inside : patCol(x, y);   // (the pattern, dissolving into the inside colour)
      };
    }
    for (let k = 0; k < nr3; k += 3) { const y = runs[k]; for (let xx = runs[k + 1]; xx <= runs[k + 2]; xx++) set(xx, y, col(xx, y)); }
  }


  function wobblyLine(x0, y0, x1, y1) {   // a line drawn by a slightly unsteady hand: it starts and ends where you put it, and wanders between
    const len = Math.hypot(x1 - x0, y1 - y0); if (len < 2) { strokeLine(x0, y0, x1, y1, fg); return; }
    const amp = [0, 2.2, 5][wobble] * K, nx = -(y1 - y0) / len, ny = (x1 - x0) / len, n = Math.max(2, Math.ceil(len / (3 * K)));
    const L1 = 60 * K, L2 = 23 * K, L3 = 9 * K;
    let px0 = x0, py0 = y0;
    for (let i = 1; i <= n; i++) {
      const t = i / n, sd = t * len, env = Math.sin(Math.PI * t);
      const off = amp * env * (0.55 * Math.sin(6.2832 * sd / L1 + wobPh[0]) + 0.3 * Math.sin(6.2832 * sd / L2 + wobPh[1]) + 0.15 * Math.sin(6.2832 * sd / L3 + wobPh[2]));
      const X = Math.round(x0 + (x1 - x0) * t + nx * off), Y = Math.round(y0 + (y1 - y0) * t + ny * off);
      stampPath(lshape(), px0, py0, X, Y, fg, i > 1); px0 = X; py0 = Y;
    }
  }
  function setWobble(v) { wobble = v; try { localStorage.setItem('composition-wobble', String(v)); } catch (e) {} refreshMenus(); }
  function shapeDraw(kind, a, b, shift) {
    let x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    if (shift && kind !== 'line') { const m = Math.max(x1 - x0, y1 - y0); x1 = a.x <= b.x ? x0 + m : x1; x0 = a.x <= b.x ? x0 : x1 - m; y1 = a.y <= b.y ? y0 + m : y1; y0 = a.y <= b.y ? y0 : y1 - m; }
    if (kind === 'line') {
      let ex = b.x, ey = b.y;
      if (shift) { const dx = b.x - a.x, dy = b.y - a.y, ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy); ex = Math.round(a.x + Math.cos(ang) * len); ey = Math.round(a.y + Math.sin(ang) * len); }
      if (wobble) wobblyLine(a.x, a.y, ex, ey); else strokeLine(a.x, a.y, ex, ey, fg); return;
    }
    if (shift && kind === 'tri') { const h2 = Math.round((x1 - x0) * Math.sqrt(3) / 2); if (a.y <= b.y) y1 = y0 + h2; else y0 = y1 - h2; }   // (equilateral)
    const w = x1 - x0, h = y1 - y0; if (w < 1 && h < 1) return;
    if (wobble) { polyShape(wobblePoly(shapeOutline(kind, x0, y0, x1, y1))); return; }   // (a wobbly hand: every shape as its outline, nudged)
    if (kind === 'tri' || kind === 'heart' || kind === 'star') { polyShape(shapePoly(kind, x0, y0, w, h)); return; }
    const inside = (y) => { // returns [xa, xb] inclusive at row y
      if (kind === 'rect') return [x0, x1];
      if (kind === 'oval') { const ry = h / 2, rx = w / 2, dy = (y + .5 - (y0 + ry)) / ry; if (Math.abs(dy) > 1) return null; const hw = rx * Math.sqrt(1 - dy * dy); return [Math.round(x0 + rx - hw), Math.round(x0 + rx + hw)]; }
      const r = Math.min(Math.min(w, h) * 0.25, 70 * K); let inset = 0;
      if (y < y0 + r) inset = r - Math.sqrt(Math.max(0, r * r - (y0 + r - y - .5) ** 2)); else if (y > y1 - r) inset = r - Math.sqrt(Math.max(0, r * r - (y - (y1 - r) + .5) ** 2));
      return [Math.round(x0 + inset), Math.round(x1 - inset)];
    };
    if (shapeStyle > 0) for (let y = y0; y <= y1; y++) { const r = inside(y); if (!r) continue; for (let x = r[0]; x <= r[1]; x++) set(x, y, bg); }   // filled with the inside colour
    if (shapeStyle < 2) {
      const mode = fg, s = lshape();   // outlined in the outside colour
      const L = (xa, ya, xb, yb) => stampPath(s, xa, ya, xb, yb, mode);
      if (kind === 'rect') { L(x0, y0, x1, y0); L(x1, y0, x1, y1); L(x1, y1, x0, y1); L(x0, y1, x0, y0); }
      else if (kind === 'oval') {
        const rx = w / 2, ry = h / 2, cx = x0 + rx, cy = y0 + ry, n = Math.max(48, Math.round((rx + ry) * 3)); let px_ = null;
        for (let k = 0; k <= n; k++) { const t = k / n * 6.2832, x = Math.round(cx + rx * Math.cos(t)), y = Math.round(cy + ry * Math.sin(t)); if (px_) stampPath(s, px_[0], px_[1], x, y, mode, k > 1); px_ = [x, y]; }
      } else {
        const r = Math.min(Math.min(w, h) * 0.25, 70 * K), n = 48; let last = null;
        const pts = []; const arc = (cx, cy, a0) => { for (let k = 0; k <= n; k++) { const a = a0 + k / n * Math.PI / 2; pts.push([Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a))]); } };
        arc(x1 - r, y0 + r, -Math.PI / 2); arc(x1 - r, y1 - r, 0); arc(x0 + r, y1 - r, Math.PI / 2); arc(x0 + r, y0 + r, Math.PI); pts.push(pts[0]);
        for (const p of pts) { if (last) stampPath(s, last[0], last[1], p[0], p[1], mode, last !== pts[0]); last = p; }
      }
    }
  }

  function shapeOutline(kind, x0, y0, x1, y1) {   // any shape's outline as points round it (for wobbling)
    const w = x1 - x0, h = y1 - y0;
    if (kind === 'rect') return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    if (kind === 'oval') { const rx = w / 2, ry = h / 2, cx = x0 + rx, cy = y0 + ry, n = Math.max(48, Math.round((rx + ry) / 2)); return Array.from({ length: n }, (_, k) => { const t = k / n * 6.2832; return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)]; }); }
    if (kind === 'rrect') {
      const rr = Math.min(Math.min(w, h) * 0.25, 70 * K), n = 16, pts = [];
      const arc = (cx, cy, a0) => { for (let k = 0; k <= n; k++) { const a = a0 + k / n * Math.PI / 2; pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]); } };
      arc(x1 - rr, y0 + rr, -Math.PI / 2); arc(x1 - rr, y1 - rr, 0); arc(x0 + rr, y1 - rr, Math.PI / 2); arc(x0 + rr, y0 + rr, Math.PI); return pts;
    }
    return shapePoly(kind, x0, y0, w, h);
  }
  function wobblePoly(pts) {   // an outline nudged in and out by an unsteady hand; the wobble comes back round to meet itself
    const d = []; let P = 0;
    for (let i = 0; i < pts.length; i++) {   // (points every few pixels along it)
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length], l = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(l / (3 * K)));
      for (let k = 0; k < n; k++) d.push([ax + (bx - ax) * k / n, ay + (by - ay) * k / n, P + l * k / n]);
      P += l;
    }
    if (P < 4) return pts;
    const amp = [0, 2.2, 5][wobble] * K, c = (L) => Math.max(1, Math.round(P / L));
    const k1 = c(60 * K), k2 = c(23 * K), k3 = c(9 * K);
    return d.map(([x, y, sd], i) => {
      const [px, py] = d[(i - 1 + d.length) % d.length], [nx, ny] = d[(i + 1) % d.length], tx = nx - px, ty = ny - py, tl = Math.hypot(tx, ty) || 1;
      const u = 6.2832 * sd / P, off = amp * (0.55 * Math.sin(k1 * u + wobPh[0]) + 0.3 * Math.sin(k2 * u + wobPh[1]) + 0.15 * Math.sin(k3 * u + wobPh[2]));
      return [x - ty / tl * off, y + tx / tl * off];
    });
  }
  function shapePoly(kind, x0, y0, w, h) {   // the outline as points, fitted to the box
    let pts;
    if (kind === 'tri') return [[x0 + w / 2, y0], [x0 + w, y0 + h], [x0, y0 + h]];
    if (kind === 'star') pts = Array.from({ length: 10 }, (_, k) => { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? 0.382 : 1; return [Math.cos(a) * rr, Math.sin(a) * rr]; });
    else { const n = Math.max(72, Math.min(720, Math.round((w + h) / 3))); pts = Array.from({ length: n }, (_, k) => { const t = k / n * 2 * Math.PI, s = Math.sin(t); return [16 * s * s * s, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]; }); }
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), ax = Math.min(...xs), bx = Math.max(...xs), ay = Math.min(...ys), by = Math.max(...ys);
    return pts.map(([x, y]) => [x0 + (x - ax) / (bx - ax) * w, y0 + (y - ay) / (by - ay) * h]);
  }
  function polyShape(pts) {
    if (shapeStyle > 0) {   // filled with the inside colour: each row between the edges it crosses
      const ys = pts.map(q => q[1]), ya = Math.ceil(Math.min(...ys)), yb = Math.floor(Math.max(...ys));
      for (let y = ya; y <= yb; y++) {
        const cut = [];
        for (let i = 0; i < pts.length; i++) {
          const [xa, y0_] = pts[i], [xb, y1_] = pts[(i + 1) % pts.length];
          if ((y0_ <= y && y < y1_) || (y1_ <= y && y < y0_)) cut.push(xa + (y - y0_) * (xb - xa) / (y1_ - y0_));
        }
        cut.sort((u, v) => u - v);
        for (let k = 0; k + 1 < cut.length; k += 2) for (let x = Math.ceil(cut[k] - 0.5); x <= Math.floor(cut[k + 1] + 0.5); x++) set(x, y, bg);
      }
    }
    if (shapeStyle < 2) {   // outlined in the outside colour
      const s = lshape(), q = pts.map(([x, y]) => [Math.round(x), Math.round(y)]); q.push(q[0]);
      for (let i = 1; i < q.length; i++) stampPath(s, q[i - 1][0], q[i - 1][1], q[i][0], q[i][1], fg, i > 1);
    }
  }

  /* ---------- text & stickers ---------- */
  // text on the notebook's lines: each line of it sits on a ruled line, and a new line goes one rule down (two, for big text)
  const RULE = PAPER_SPACING * H, ruleAt = (j) => (PAPER_FIRST + j * PAPER_SPACING) * H - k(2) / 2;   // (the spacing; the top of rule j)
  const lined = () => onLines && paperOn && cur && !cur.cover;
  const lineStep = (size) => RULE * Math.max(1, Math.round(size * 1.18 / RULE));
  let fmC = null;
  function fontMetrics(fnt, size) { const c = fmC || (fmC = document.createElement('canvas').getContext('2d')); c.font = fnt; const m = c.measureText('Hgjy'), h = c.measureText('H'); return { asc: m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || size * 0.8, desc: m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || size * 0.22, cap: h.actualBoundingBoxAscent || size * 0.7 }; }
  const textFont = (size) => `${styleItalic ? 'italic ' : ''}${styleBold ? 'bold ' : ''}${size}px ${FONTS[font][1]}`;
  const warmFont = () => { try { if (document.fonts) document.fonts.load(textFont(40)).catch(() => {}); } catch (e) {} };   // (the book's own fonts load when they're picked)
  function baselineNear(y) {   // where you tapped: the space between two rules nearest it; the baseline puts the letters in its middle
    const size = fontPx * K, j = Math.max(0, Math.round((y + RULE / 2 - (PAPER_FIRST * H - k(2) / 2)) / RULE));
    return ruleAt(j) - RULE / 2 + fontMetrics(textFont(size), size).cap / 2;
  }
  function renderTextBitmap(str) {
    if (lined()) return renderLined(str);
    const size = fontPx * K, fam = FONTS[font][1], lines = str.split('\n'), lh = Math.round(size * 1.18);
    const c = document.createElement('canvas'), x = c.getContext('2d'); const fnt = `${styleItalic ? 'italic ' : ''}${styleBold ? 'bold ' : ''}${size}px ${fam}`;
    x.font = fnt; let tw = 0; for (const l of lines) tw = Math.max(tw, Math.ceil(x.measureText(l).width));
    const pad = Math.max(3, Math.round(size * 0.08)) + 0, w = tw + pad * 2 + 4, h = lh * lines.length + pad * 2;
    c.width = w; c.height = h; x.font = fnt; x.textBaseline = 'top'; x.fillStyle = '#000'; x.strokeStyle = '#000';
    lines.forEach((l, i) => { if (styleOutline) { x.lineWidth = Math.max(1.5, size / 22); x.strokeText(l, pad, pad + i * lh); } else x.fillText(l, pad, pad + i * lh); });
    return bitmapFromAlpha(x.getImageData(0, 0, w, h), w, h, false);
  }
  function renderLined(str) {
    const size = fontPx * K, lines = str.split('\n'), lh = lineStep(size), fnt = `${styleItalic ? 'italic ' : ''}${styleBold ? 'bold ' : ''}${size}px ${FONTS[font][1]}`;
    const { asc, desc } = fontMetrics(fnt, size), c = document.createElement('canvas'), x = c.getContext('2d'); x.font = fnt;
    let tw = 0; for (const l of lines) tw = Math.max(tw, Math.ceil(x.measureText(l).width));
    const pad = Math.max(3, Math.round(size * 0.08)), w = tw + pad * 2 + 4, base = Math.ceil(pad + asc), h = Math.ceil(base + (lines.length - 1) * lh + desc + pad);
    c.width = w; c.height = h; x.font = fnt; x.textBaseline = 'alphabetic'; x.fillStyle = '#000'; x.strokeStyle = '#000';
    lines.forEach((l, i) => { const y = base + i * lh; if (styleOutline) { x.lineWidth = Math.max(1.5, size / 22); x.strokeText(l, pad, y); } else x.fillText(l, pad, y); });
    const b = bitmapFromAlpha(x.getImageData(0, 0, w, h), w, h, false); b.base = base; return b;
  }
  function bitmapFromAlpha(id, w, h, halo) {
    const d = new Uint8Array(w * h), m = new Uint8Array(w * h);
    const ink = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) { ink[i] = id.data[i * 4 + 3] > 110 ? 1 : 0; d[i] = ink[i] ? fg : 0; }
    if (halo) {   // grow the ink by r px in two passes (rows, then columns) using running sums: fast at any size
      const r = k(3), tmp = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) { let c = 0; const o = y * w; for (let x = 0; x < w + r; x++) { if (x < w) c += ink[o + x]; if (x - 2 * r - 1 >= 0) c -= ink[o + x - 2 * r - 1]; const t = x - r; if (t >= 0 && t < w) tmp[o + t] = c > 0 ? 1 : 0; } }
      for (let x = 0; x < w; x++) { let c = 0; for (let y = 0; y < h + r; y++) { if (y < h) c += tmp[y * w + x]; if (y - 2 * r - 1 >= 0) c -= tmp[(y - 2 * r - 1) * w + x]; const t = y - r; if (t >= 0 && t < h) m[t * w + x] = c > 0 ? 1 : 0; } }
    } else m.set(ink);
    return { w, h, data: d, mask: m };
  }
  function stickerBitmap(i, scale, ang = 0, col = fg, fillc = stickerFillC()) {   // drawn fresh from the sticker sheet at any size and angle, so resizing never blurs it
    const st = opts.stickers; if (!st) return null; const it = st.items[i]; scale *= K;
    const w0 = it.w * scale, h0 = it.h * scale, cs = Math.abs(Math.cos(ang)), sn = Math.abs(Math.sin(ang));
    const w = Math.max(4, Math.ceil(w0 * cs + h0 * sn)), h = Math.max(4, Math.ceil(w0 * sn + h0 * cs));
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.translate(w / 2, h / 2); x.rotate(ang); x.drawImage(st.img, it.x, it.y, it.w, it.h, -w0 / 2, -h0 / 2, w0, h0); const id = x.getImageData(0, 0, w, h).data;
    const d = new Uint8Array(w * h), m = new Uint8Array(w * h);
    // just the ink: the sheet's white backing isn't stamped, so a sticker sits on the page as drawn, with no white outline
    for (let k = 0; k < w * h; k++) { if (id[k * 4 + 3] >= 128 && (id[k * 4] * .3 + id[k * 4 + 1] * .59 + id[k * 4 + 2] * .11) < 175) { m[k] = 1; d[k] = col; } }
    if (fillc != null) {   // filled: what's reached from outside stays clear; whatever the lines close in takes the inside colour
      const wall = m.slice();   // (the lines a pixel thicker first, so a hairline gap in a drawn outline doesn't let the outside in)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { if (x > 0) wall[y * w + x - 1] = 1; if (x < w - 1) wall[y * w + x + 1] = 1; if (y > 0) wall[(y - 1) * w + x] = 1; if (y < h - 1) wall[(y + 1) * w + x] = 1; }
      const out = new Uint8Array(w * h), q = new Int32Array(w * h); let qn = 0;
      const seed = (k) => { if (!wall[k] && !out[k]) { out[k] = 1; q[qn++] = k; } };
      for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); } for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
      for (let qi = 0; qi < qn; qi++) { const k = q[qi], x = k % w; if (x > 0) seed(k - 1); if (x < w - 1) seed(k + 1); if (k >= w) seed(k - w); if (k < w * (h - 1)) seed(k + w); }
      const out2 = out.slice();   // (and back out by that pixel, so the outside comes right up to the lines: no rim of fill around the sticker)
      for (let k = 0; k < w * h; k++) if (out[k]) { const x = k % w; if (x > 0 && !m[k - 1]) out2[k - 1] = 1; if (x < w - 1 && !m[k + 1]) out2[k + 1] = 1; if (k >= w && !m[k - w]) out2[k - w] = 1; if (k < w * (h - 1) && !m[k + w]) out2[k + w] = 1; }
      for (let k = 0; k < w * h; k++) if (!m[k] && !out2[k]) { m[k] = 1; d[k] = fillc; }
    }
    return { w, h, data: d, mask: m };
  }
  let txtEl = null;
  // the text size: any from 6 to 999. Ctrl+Shift+> and < (Cmd on a Mac) step to the next size in the menu
  const sizeKey = (e) => (e.ctrlKey || e.metaKey) && e.shiftKey ? (e.key === '>' || e.key === '.' ? 1 : e.key === '<' || e.key === ',' ? -1 : 0) : 0;
  function stepSize(d) {
    const all = [...new Set([...SIZES, fontPx])].sort((a, b) => a - b), i = all.indexOf(fontPx);
    fontPx = all[Math.max(0, Math.min(all.length - 1, i + d))]; refreshMenus(); showToast('text size ' + fontPx);
  }
  function sizeDialog() {   // Text > Size > Other…: a size of your own
    const w = el('div', 'bookdlg'), inp = el('input'); inp.type = 'number'; inp.min = 6; inp.max = 999; inp.step = 1; inp.value = fontPx; inp.className = 'shareurl'; inp.style.width = '120px';
    const note = el('p', 'berr'); w.append(el('p', null, 'text size (6 to 999):'), inp, note);
    const ok = () => { const v = Math.round(+inp.value); if (!(v >= 6 && v <= 999)) { note.textContent = 'a size from 6 to 999'; return false; } fontPx = v; refreshMenus(); return true; };
    const m = dialog('Text Size', w, [['Cancel', () => true], ['OK', ok]]);
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); if (ok()) m.remove(); } else if (e.key === 'Escape') m.remove(); });
    inp.addEventListener('input', () => { note.textContent = ''; });
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  // the text as it's typed goes out as wet ink too, so everyone watches it being written (and while it sits there, put down but
  // not yet let go). It's never kept: the finished text replaces it, as a finished stroke does
  let txtWet = null;   // { bb: the box last sent, t: the heartbeat, last: when it last went }
  const textAt = (b, p, onRules) => b.base !== undefined && onRules ? [Math.round(p.fx), Math.round(baselineNear(p.fy) - b.base)] : [Math.round(p.fx), Math.round(p.fy)];
  function textWetSend(b, x0, y0) {   // (b: the text's bitmap at x0, y0; null: only what was sent before, dried)
    if (!opts.onWet) return; const L = curLayer(); if (!txtWet || L.locked || !shown(L)) return;
    let bx0 = W, by0 = H, bx1 = -1, by1 = -1; const add = (x, y, w, h) => { bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x + w - 1); by1 = Math.max(by1, y + h - 1); };
    if (txtWet.bb) add(...txtWet.bb); if (b) add(x0, y0, b.w, b.h);
    bx0 = Math.max(0, bx0); by0 = Math.max(0, by0); bx1 = Math.min(W - 1, bx1); by1 = Math.min(H - 1, by1); if (bx1 < bx0 || by1 < by0) return;
    const w = bx1 - bx0 + 1, h = by1 - by0 + 1, vals = new Uint8Array(w * h).fill(DRY);
    if (b) for (let j = 0; j < b.h; j++) { const y = y0 + j - by0; if (y < 0 || y >= h) continue; for (let i = 0; i < b.w; i++) { const x = x0 + i - bx0; if (x < 0 || x >= w || !b.mask[j * b.w + i]) continue; vals[y * w + x] = b.data[j * b.w + i]; } }
    opts.onWet({ layer: layerKey(L), x: bx0, y: by0, w, h, vals }); txtWet.bb = b ? [x0, y0, b.w, b.h] : null; txtWet.sent = !!b; txtWet.last = performance.now();
  }
  function textWetFrom(v, p, onRules) {   // (as typed: drawn in its font once that's here, never in a stand-in)
    const fnt = textFont(Math.round(fontPx * K)); if (document.fonts && !document.fonts.check(fnt)) { document.fonts.load(fnt).catch(() => {}); return; }
    if (!v.trim()) { if (txtWet && txtWet.bb) textWetSend(null); return; }
    const b = renderTextBitmap(v), [x0, y0] = textAt(b, p, onRules); textWetSend(b, x0, y0);
  }
  function textWetStop(dry) { if (!txtWet) return; clearInterval(txtWet.t); const was = txtWet.sent; txtWet = null; if (dry && was && opts.onWet) opts.onWet(null); }
  function openText(p) {
    closeText(false);
    const ta = el('textarea', 'txt'); ta.rows = 1; ta.spellcheck = false; ta.placeholder = '';
    const onRules = lined();   // (on the lines: its baseline found from where you tapped, with the size and font as they are then)
    const tp = img2scr(p.fx, p.fy); ta.style.cssText = `left:${tp.x}px;top:${tp.y}px;transform:rotate(${view.r}rad);transform-origin:0 0;line-height:1.18`;
    const fit = () => {   // (its font at the size now: the size can change while typing)
      const size = fontPx * K * view.z, n = ta.value.split('\n'), fnt = `${styleItalic ? 'italic ' : ''}${styleBold ? 'bold ' : ''}${size}px ${FONTS[font][1]}`;
      ta.style.font = fnt; ta.style.minWidth = size * 4 + 'px'; ta.style.width = Math.max(size * 4, ...n.map(l => l.length * size * .62)) + 'px';
      if (onRules) {   // each line of the box one rule tall, its first baseline on the rule
        const lh = lineStep(fontPx * K) * view.z, { asc, desc } = fontMetrics(fnt, size), top = img2scr(p.fx, baselineNear(p.fy));
        ta.style.lineHeight = lh + 'px'; ta.style.height = n.length * lh + 'px';
        const up = (lh - (asc + desc)) / 2 + asc; ta.style.left = (top.x + Math.sin(view.r) * up) + 'px'; ta.style.top = (top.y - Math.cos(view.r) * up) + 'px';
      } else { ta.style.lineHeight = '1.18'; ta.style.height = Math.max(size * 1.3, n.length * size * 1.18 + size * .2) + 'px'; }
    };
    fit(); ta.addEventListener('input', fit);
    if (opts.onWet) {   // (a beat at most every tenth of a second while typing, and every two seconds while it waits, so it doesn't dry away)
      textWetStop(true); txtWet = { bb: null, sent: false, last: 0, due: false };
      const go = () => { if (!txtEl || txtEl.ta !== ta) return; txtWet.due = false; textWetFrom(ta.value, p, onRules); };
      ta.addEventListener('input', () => { if (!txtWet || txtWet.due) return; txtWet.due = true; setTimeout(go, Math.max(0, 100 - (performance.now() - txtWet.last))); });
      txtWet.t = setInterval(() => { if (txtWet && performance.now() - txtWet.last > 1800) go(); }, 500);
    }
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (sizeKey(e)) { e.preventDefault(); stepSize(sizeKey(e)); fit(); return; }   // (Ctrl+Shift+> / <: bigger, smaller)
      if (e.key === 'Escape') { closeText(true); } else if (e.key === 'Enter' && !e.shiftKey && !COARSE) { e.preventDefault(); closeText(false); }   // (on a phone, Return is a new line: tapping off the text puts it down)
    });
    ta.addEventListener('blur', () => setTimeout(() => closeText(false), 0));
    stage.appendChild(ta); txtEl = { ta, p, onRules }; setTimeout(() => ta.focus(), 0);
  }
  function closeText(cancel) {
    if (!txtEl) return; const { ta, p, onRules } = txtEl; txtEl = null; const v = ta.value; ta.remove();
    if (cancel || !v.trim()) { textWetStop(true); return; }
    const place = () => {
      const b = renderTextBitmap(v), [x0, y0] = textAt(b, p, onRules);   // (its first line on the rule, when it's on the lines)
      newFloat(x0, y0, b.w, b.h, b.data, b.mask);
      if (txtWet) {   // put down but not let go: it stays wet for everyone while it sits there; moved, it dries (it goes out once it's let go)
        const fl = sel; textWetSend(b, x0, y0); clearInterval(txtWet.t);
        txtWet.t = setInterval(() => { if (!txtWet) return; if (sel !== fl || sel.x !== x0 || sel.y !== y0 || !sel.data) { textWetStop(sel === fl); return; } if (performance.now() - txtWet.last > 1800) textWetSend(b, x0, y0); }, 500);
      }
    };
    const fnt = textFont(Math.round(fontPx * K));   // (its font not here yet: written once it is, never in a stand-in)
    if (document.fonts && !document.fonts.check(fnt)) document.fonts.load(fnt).then(place, place); else place();
  }

  /* ---------- tools UI ---------- */
  const toolBtns = {};
  const tgrid = el('div', 'tgrid');
  let lastShape = 'rect';
  const shapeIcon = () => `<svg viewBox="0 0 24 24">${ICONS[lastShape]}<path d="M23 23h-4l4-4z" class="f"/></svg>`;   // (the corner: there are more in its panel)
  TOOLS.forEach(([id, name]) => {
    const b = el('div', 't', id === 'shapes' ? shapeIcon() : `<svg viewBox="0 0 24 24">${ICONS[id]}</svg>`); b.title = name; b.dataset.tool = id; tgrid.appendChild(b); toolBtns[id] = b;
    if (id === 'shapes') { b.addEventListener('click', () => { if (!isShape(tool)) { setTool(lastShape); openShapes(); } else if (shapePop.classList.contains('hide')) openShapes(); else closeShapes(); }); return; }
    b.addEventListener('click', () => { setTool(id); if (id === 'stamp') tray.classList.add('on'); });
    b.addEventListener('dblclick', () => { if (id === 'brush' || id === 'eraser') brushDialog(); else if (id === 'magnifier') fit(); });
  });
  // the shapes panel: opens beside the shapes button, closes when one is picked or you click elsewhere
  const shapePop = el('div', 'shapepop hide');
  SHAPES.forEach(([id, name]) => { const b = el('div', 't', `<svg viewBox="0 0 24 24">${ICONS[id]}</svg>`); b.title = name + (id === 'tri' ? ' (Shift: equilateral)' : ''); b.dataset.shape = id; b.addEventListener('click', () => { setTool(id); closeShapes(); }); shapePop.appendChild(b); });
  root.appendChild(shapePop);
  function openShapes() { const r = toolBtns.shapes.getBoundingClientRect(); shapePop.style.left = (r.right + 6) + 'px'; shapePop.style.top = (r.top - 2) + 'px'; shapePop.classList.remove('hide'); syncUI(); }
  function closeShapes() { shapePop.classList.add('hide'); }
  const optBox = el('div', 'opt');
  const lwEls = LWIDTHS.map((w, i) => { const d = el('div', 'lw', `<i style="height:${Math.min(w, 11)}px"></i>`); d.title = 'line width ' + w; d.addEventListener('click', () => { lw = i; syncUI(); }); optBox.appendChild(d); return d; });
  const brushBtn = el('div', 'brushbtn'); const brushPrev = el('canvas'); brushPrev.width = 60; brushPrev.height = 30; brushBtn.appendChild(brushPrev); brushBtn.title = 'Brush & eraser shape'; brushBtn.addEventListener('click', brushDialog);
  const shapeBtn = el('div', 'shapebtn'); shapeBtn.title = 'Shape style: outline / filled / filled, no border'; shapeBtn.addEventListener('click', () => { if (tool === 'stamp') { stickerFill = !stickerFill; if (sel && sel.tf && sel.tf.kind === 'sticker') { sel.tf.fill = stickerFillC(); retransform(sel.x + sel.w / 2, sel.y + sel.h / 2); dirtyRect(sel.x, sel.y, sel.w, sel.h); flush(); } } else shapeStyle = (shapeStyle + 1) % 3; syncUI(); });
  const curPat = el('canvas', 'curpat'); curPat.width = 42; curPat.height = 23; curPat.title = 'Current pattern (double-click to edit)';
  const fillBtn = el('div', 'shapebtn fillbtn'); fillBtn.title = 'Fill finds its edges in: this layer only / all the layers you can see'; fillBtn.addEventListener('click', () => { fillAll = !fillAll; syncUI(); });
  const gradBtn = el('div', 'shapebtn fillbtn'); gradBtn.title = 'Gradient (on: drag from where the pattern is full to where it has faded into the inside colour; a click fades top to bottom)'; gradBtn.addEventListener('click', () => { gradOn = !gradOn; syncUI(); });
  const rainBtn = el('div', 'shapebtn fillbtn'); rainBtn.title = 'Rainbow (on: the brush goes through the colours as you draw)'; rainBtn.addEventListener('click', () => { rainbowOn = !rainbowOn; syncUI(); });
  tools.append(tgrid, optBox, brushBtn, shapeBtn, fillBtn, gradBtn, rainBtn, curPat, layerBtn);

  const patCanv = []; let patVer = 0;
  const pgrid = el('div', 'pgrid');
  function drawPat(c, i, scale) { const x = c.getContext('2d'); const w = c.width, h = c.height; const id = x.createImageData(w, h); for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) { const v = patBit(pats[i], xx / scale | 0, yy / scale | 0), o = (yy * w + xx) * 4; const ci = v ? fg : bg; id.data[o] = PR[ci]; id.data[o + 1] = PG[ci]; id.data[o + 2] = PB[ci]; id.data[o + 3] = 255; } x.putImageData(id, 0, 0); }
  pats.forEach((p, i) => { const c = el('canvas'); c.width = 32; c.height = 24; drawPat(c, i, 1); c.title = 'Pattern ' + (i + 1) + ' (click: draw and fill with it · double-click: edit it)'; c.addEventListener('click', () => { patIdx = i; syncUI(); }); c.addEventListener('dblclick', () => patternDialog(i)); pgrid.appendChild(c); patCanv.push(c); });
  const fgbg = el('div', 'fgbg'), fgEl = el('i', 'fg'), bgEl = el('i', 'bg'), swapEl = el('b', null, '⇄');
  fgEl.title = 'Outside colour: drawing, lines and shape outlines'; bgEl.title = 'Inside colour: shape fills and the gaps in patterns'; swapEl.title = 'Swap colours (X)';
  swapEl.addEventListener('click', swapColors); fgbg.append(bgEl, fgEl, swapEl);
  const SWATCHES = PALETTE.map((_, i) => i).filter(i => i !== WHITE && i < CARD); SWATCHES[0] = WHITE;   // (the white swatch paints white; the eraser gives back the paper)
  const cgrid = el('div', 'cgrid'), colEls = SWATCHES.map((i) => {
    const c = el('i'); c.style.background = PALETTE[i]; c.title = 'Colour (click: the outside colour · right-click or Shift-click: the inside colour)';
    c.addEventListener('click', (e) => { if (e.shiftKey) bg = i; else fg = i; syncUI(); });
    c.addEventListener('contextmenu', (e) => { e.preventDefault(); bg = i; syncUI(); });
    cgrid.appendChild(c); return c;
  });
  function swapColors() { const t = fg; fg = bg; bg = t; syncUI(); }
  patsBar.append(fgbg, cgrid, pgrid);

  function syncUI() {
    Object.entries(toolBtns).forEach(([id, b]) => b.classList.toggle('on', id === tool || (id === 'shapes' && isShape(tool))));
    if (toolBtns.shapes && toolBtns.shapes.dataset.icon !== lastShape) { toolBtns.shapes.innerHTML = shapeIcon(); toolBtns.shapes.dataset.icon = lastShape; }
    shapePop.querySelectorAll('.t').forEach(b => b.classList.toggle('on', b.dataset.shape === tool));
    lwEls.forEach((d, i) => d.classList.toggle('on', i === lw));
    if (syncUI.fg !== fg || syncUI.bg !== bg || syncUI.pv !== patVer) { patCanv.forEach((c, i) => drawPat(c, i, 1)); syncUI.fg = fg; syncUI.bg = bg; syncUI.pv = patVer; }
    patCanv.forEach((c, i) => c.classList.toggle('on', i === patIdx));
    drawPat(curPat, patIdx, 1);
    fgEl.style.background = PALETTE[fg]; bgEl.style.background = PALETTE[bg];
    colEls.forEach((c, k) => { const i = SWATCHES[k]; c.classList.toggle('on', i === fg); c.classList.toggle('onbg', i === bg && i !== fg); });
    const bp = brushPrev.getContext('2d'); bp.clearRect(0, 0, 60, 30); const s = brushShape(); const sc = Math.min(1, 26 / s.w, 26 / s.h);
    const id = bp.createImageData(60, 30); for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) if (s.bits[j * s.w + i]) { const X = Math.floor(30 - s.w * sc / 2 + i * sc), Y = Math.floor(15 - s.h * sc / 2 + j * sc), o = (Y * 60 + X) * 4; if (X >= 0 && X < 60 && Y >= 0 && Y < 30) { id.data[o + 3] = 255; } }
    bp.putImageData(id, 0, 0);
    paintTrayIcons();
    shapeBtn.textContent = tool === 'stamp' ? (stickerFill ? '▣ filled' : '▭ outline') : ['▭ outline', '▣ filled', '■ no border'][shapeStyle]; shapeBtn.title = tool === 'stamp' ? 'Sticker style: filled with the inside colour / just the outline' : 'Shape style: outline / filled / filled, no border';
    fillBtn.textContent = fillAll ? '◩ all layers' : '◧ this layer'; fillBtn.style.display = tool === 'fill' || tool === 'magic' ? '' : 'none'; shapeBtn.style.display = tool === 'fill' || tool === 'magic' || tool === 'brush' ? 'none' : '';
    gradBtn.textContent = gradOn ? '◉ gradient' : '○ gradient'; gradBtn.style.display = tool === 'fill' ? '' : 'none';
    rainBtn.textContent = rainbowOn ? '◉ rainbow' : '○ rainbow'; rainBtn.style.display = tool === 'brush' ? '' : 'none';
    view_c.classList.toggle('hand', tool === 'hand'); view_c.classList.toggle('zoom', tool === 'magnifier'); view_c.classList.toggle('pick', tool === 'eyedrop');
    if (phoneReady) syncPhone();
    refreshMenus();
  }
  function setTool(t, quiet) {
    setTimeout(() => updateCursor(), 0);
    if (t !== 'stamp') tray.classList.remove('on');
    const selTool = (x) => x === 'lasso' || x === 'marquee' || x === 'magic';
    if (tool !== t) {
      if (!(sel && selTool(t) && selTool(tool))) { commitSel(); if (sel && !selTool(t) && !['stamp', 'text', 'fill', 'eyedrop'].includes(t)) clearSel(); }   // (fill can go into the selection)
      closeText(false);
    }
    if (isShape(t)) lastShape = t;
    tool = t; syncUI(); if (!quiet && t === 'stamp') tray.classList.add('on');
  }

  /* ---------- dialogs ---------- */
  function dialog(title, content, buttons) {
    const m = el('div', 'modal'), d = el('div', 'dlg'), row = el('div', 'row'); d.appendChild(el('h4', null, ui(title))); d.appendChild(content);
    buttons.forEach(([label, fn]) => { const b = el('button', null, ui(label)); b.addEventListener('click', () => { if (fn() !== false) m.remove(); }); row.appendChild(b); });
    d.appendChild(row); m.appendChild(d); root.appendChild(m); m.addEventListener('pointerdown', e => e.stopPropagation()); return m;
  }
  const canMake = () => !opts.canMakeBook || opts.canMakeBook();   // (a book of your own waits till you've read scorsby's to the end)
  function tell(title, lines, okLabel) { const w = el('div'); for (const t of lines) { const p = el('p', 'askmsg'); tip(String(t)).split(/\*\*(.+?)\*\*/).forEach((x, k) => x && p.appendChild(k % 2 ? el('b', null, x) : document.createTextNode(x))); w.appendChild(p); } dialog(title, w, [[okLabel || 'OK', () => true]]); }   // (**words** are bold)
  function ask(title, msg, okLabel, fn) { const p = el('p', 'askmsg'); p.textContent = tip(msg); dialog(title, p, [['Cancel', () => true], [okLabel, () => { fn(); return true; }]]); }
  function patternDialog(i) {
    const n = pats[i].length, w = el('div', 'pedit'); const cells = []; const rows = Array.from(pats[i]);
    if (n === 16) { w.style.gridTemplateColumns = 'repeat(16,16px)'; w.classList.add('big'); }   // (the 16 x 16 ones: smaller cells)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const c = el('i'), b = 1 << (n - 1 - x); if (rows[y] & b) c.classList.add('b'); c.addEventListener('pointerdown', (e) => { e.preventDefault(); c.classList.toggle('b'); rows[y] = c.classList.contains('b') ? rows[y] | b : rows[y] & ~b; }); cells.push(c); w.appendChild(c); }
    dialog('Edit pattern', w, [['Cancel', () => true], ['OK', () => { pats[i] = n === 16 ? Uint16Array.from(rows) : Uint8Array.from(rows); patVer++; drawPat(patCanv[i], i, 1); patIdx = i; syncUI(); return true; }]]);
  }
  function brushDialog() {
    const w = el('div', 'bshapes');
    BSHAPES.forEach((s, i) => { const d = el('div'); if (i === bshape) d.classList.add('on'); const c = el('canvas'); const sc = Math.max(1, Math.floor(36 / Math.max(s.w, s.h))); c.width = s.w * sc; c.height = s.h * sc; const x = c.getContext('2d'); x.fillStyle = '#000'; for (let j = 0; j < s.h; j++) for (let k = 0; k < s.w; k++) if (s.bits[j * s.w + k]) x.fillRect(k * sc, j * sc, sc, sc); c.style.maxWidth = '38px'; c.style.maxHeight = '38px'; d.appendChild(c); d.addEventListener('click', () => { bshape = i; if (tool !== 'eraser') setTool('brush'); syncUI(); m.remove(); }); w.appendChild(d); });
    const m = dialog('Brush shape', w, [['Cancel', () => true]]);
  }

  /* ---------- layers ---------- */
  const IC = {
    eye: '<svg viewBox="0 0 20 14"><path d="M1.5 7S5 1.5 10 1.5 18.5 7 18.5 7 15 12.5 10 12.5 1.5 7 1.5 7z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="7" r="2.6" fill="currentColor"/></svg>',
    eyeOff: '<svg viewBox="0 0 20 14"><path d="M1.5 7S5 1.5 10 1.5 18.5 7 18.5 7 15 12.5 10 12.5 1.5 7 1.5 7z" fill="none" stroke="currentColor" stroke-width="1.6" opacity=".35"/><path d="M3 13L17 1" stroke="currentColor" stroke-width="1.6"/></svg>',
    lock: '<svg viewBox="0 0 14 16"><rect x="1.5" y="7" width="11" height="8" rx="1.5" fill="currentColor"/><path d="M4 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    unlock: '<svg viewBox="0 0 14 16"><rect x="1.5" y="7" width="11" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".35"/><path d="M4 7V5a3 3 0 0 1 6-.5" fill="none" stroke="currentColor" stroke-width="1.4" opacity=".35"/></svg>',
  };
  function layersChanged() { if (opts.onLayersMeta && cur) opts.onLayersMeta(cur.key); paintRegion(0, 0, W - 1, H - 1); needRender = true; kick(); buildLayersPanel(); }
  // point the drawing tools at the active layer. a layer nobody has drawn on has no pixels: until something is drawn
  // the tools look at a blank stand-in (shared, never written), and the first edit gives the layer its own (ownPx)
  let blankPx = null, blankCommitted = null;
  function setActiveRaw() {
    const L = curLayer();
    if (!L.base && !L.px) { if (!blankPx) { blankPx = new Uint8Array(W * H).fill(CLEAR); blankCommitted = blankPx.slice(); } px = blankPx; committed = blankCommitted; return; }
    px = L.base ? basePx : L.px; committed = L.base ? baseCommitted : (L.committed || (L.committed = L.px.slice()));
  }
  function ownPx() {
    const L = curLayer(); if (L.base || L.px || px !== blankPx) return;
    L.px = blankPx; L.committed = blankCommitted; blankPx = blankCommitted = null;
  }
  function setActive(i) {
    const n = allLayers().length; i = Math.max(0, Math.min(n - 1, i)); if (i === active) { buildLayersPanel(); return; }
    settle(); active = i; setActiveRaw(); buildLayersPanel();
  }
  function addLayer() {
    if (!OWNER) return;
    if (upper.length >= MAX_LAYERS) { showToast(`a spread can have ${MAX_LAYERS} layers besides the page`); return; }
    settle();
    const names = new Set(upper.map(L => L.name)); let k = upper.length + 1; while (names.has('layer ' + k)) k++;
    const L = { id: Math.random().toString(36).slice(2, 9), name: 'layer ' + k, visible: true, locked: false, px: null };
    const order = allLayers(); order.splice(active + 1, 0, L); setOrder(order);   // just above the layer you're on
    active = active + 1; setActiveRaw(); layersChanged();
  }
  function deleteLayer() {
    if (!OWNER) return;
    const L = curLayer(); if (L.base) { showToast('the page itself can’t be deleted'); return; }
    ask('Delete Layer', `Delete “${L.name}” from every spread in the book? Whatever’s drawn on it, on any page, goes with it.`, 'Delete', () => {
      if (!allLayers().includes(L)) return;
      settle(); const order = allLayers(), at = order.indexOf(L); order.splice(at, 1); setOrder(order); dirtyLayers.delete(L);
      if (opts.onDeleteLayer && cur) opts.onDeleteLayer(cur.key, L);
      active = Math.min(at, order.length - 1); setActiveRaw(); layersChanged();
    });
  }
  function moveLayerTo(from, to) {   // indices in the stack, bottom to top
    if (from === to || !OWNER) return;
    settle(); const order = allLayers(), A = order[active], [L] = order.splice(from, 1); order.splice(to, 0, L);
    setOrder(order); active = allLayers().indexOf(A); setActiveRaw(); layersChanged();
  }
  function renameLayer(i, span) {
    const L = allLayers()[i]; if (!canRename(L)) return;
    const inp = el('input'); inp.value = L.name; inp.className = 'lname'; inp.maxLength = OWNER ? 40 : 24; span.replaceWith(inp); inp.focus(); inp.select();
    let fin = false; const done = (ok) => {
      if (fin) return; fin = true; const nm = inp.value.trim().slice(0, 40);
      if (OWNER || !ok || !nm || nm === L.name) { if (ok && nm) L.name = nm; layersChanged(); return; }
      const was = L.name; L.name = nm; buildLayersPanel();   // (anyone else's: the hearth checks the name, and tells everyone)
      opts.onRenameLayer(L, nm).then((why) => { if (why) { L.name = was; buildLayersPanel(); showToast(why); } });
    };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true));
    inp.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  // where the panel sits in the stage (remembered in this browser)
  let lpos = null; try { lpos = JSON.parse(localStorage.getItem('composition-layers-pos') || 'null'); } catch (e) {}
  function placeLayers() {
    const sw0 = stage.clientWidth, sh0 = stage.clientHeight, w = layersEl.offsetWidth || 196, h = layersEl.offsetHeight || 120;
    let dx = 10, dy = 10;
    const ph = phoneOn && !reading && typeof pLay !== 'undefined', st = stage.getBoundingClientRect();
    if (ph) {   // (a phone: beside its button, in the column on the right; held upright, just above it in the bottom row)
      const r = pLay.getBoundingClientRect(), upright = r.top > st.bottom - 2;
      dx = upright ? r.right - st.left - w : r.left - st.left - w - 8; dy = upright ? r.top - st.top - h - 8 : r.top - st.top - 2;
    } else if (!lpos) { const r = layerBtn.getBoundingClientRect(); dx = r.right - st.left + 8; dy = r.top - st.top - 2; }
    const use = lpos && !ph, x = Math.max(4, Math.min(sw0 - w - 4, use ? lpos.x : dx)), y = Math.max(4, Math.min(sh0 - h - 4, use ? lpos.y : dy));
    layersEl.style.left = x + 'px'; layersEl.style.top = y + 'px';
  }
  function openLayers() { layersEl.classList.remove('hide'); buildLayersPanel(); placeLayers(); syncLayerBtn(); }
  function closeLayers() { layersEl.classList.add('hide'); syncLayerBtn(); }
  let lastTap = { i: -1, t: 0 };
  function buildLayersPanel() {
    syncLayerBtn(); if (layersEl.classList.contains('hide')) return;
    layersEl.innerHTML = '';
    const head = el('div', 'lhead'), x = el('button', 'lx', '✕'); x.title = 'Close the layers panel'; x.addEventListener('click', closeLayers);
    const ttl = el('span', 'lttl', ui('Layers')); ttl.title = 'drag to move the panel';
    head.append(x, ttl);
    const btn = (label, title, fn, dis) => { const b = el('button', null, label); b.title = title; b.disabled = !!dis; b.addEventListener('click', fn); head.appendChild(b); };
    if (OWNER) { btn('+', upper.length >= MAX_LAYERS ? `a spread can have ${MAX_LAYERS} layers besides the page` : 'New layer above this one', addLayer, upper.length >= MAX_LAYERS); btn('🗑', 'Delete this layer', deleteLayer, curLayer().base); }
    layersEl.appendChild(head);
    // move the panel by its title
    ttl.addEventListener('pointerdown', (e) => {
      e.preventDefault(); ttl.setPointerCapture(e.pointerId);
      const r0 = layersEl.getBoundingClientRect(), s0 = stage.getBoundingClientRect(), ox = e.clientX - r0.left, oy = e.clientY - r0.top;
      const mv = (ev) => { lpos = { x: ev.clientX - s0.left - ox, y: ev.clientY - s0.top - oy }; placeLayers(); };
      const up = () => { ttl.removeEventListener('pointermove', mv); ttl.removeEventListener('pointerup', up); try { localStorage.setItem('composition-layers-pos', JSON.stringify(lpos)); } catch (er) {} };
      ttl.addEventListener('pointermove', mv); ttl.addEventListener('pointerup', up);
    });
    const list = el('div', 'llist'), all = allLayers(), rows = [];
    for (let i = all.length - 1; i >= 0; i--) {   // top layer first, like a stack
      const L = all[i], see = shown(L), L_ = L, row = el('div', 'lrow' + (i === active ? ' on' : '') + (see ? '' : ' off') + (L.base ? ' page' : '') + (OWNER ? '' : ' visitor'));
      const grip = el('span', 'lgrip', OWNER ? '⋮⋮' : ''); grip.title = OWNER ? 'drag to move this layer up or down' : '';
      const eye = el('button', 'lic', see ? IC.eye : IC.eyeOff); eye.title = see ? 'Hide this layer (just for you)' : 'Show this layer (just for you)';
      eye.addEventListener('click', (e) => { e.stopPropagation(); settle(); setMyView(L_, !see); paintRegion(0, 0, W - 1, H - 1); needRender = true; kick(); buildLayersPanel(); });
      const mayOpen = !OWNER && L.base && !!opts.pageUnlockable && !(cur && (cur.cover || cur.pageOpen)) && (!!baseMeta.locked || pageMine);   // (the page, in scorsby's book: an ordinary lock, for anyone; it opens just for them)
      const lk = el(OWNER || mayOpen ? 'button' : 'span', 'lic', L.locked ? IC.lock : (OWNER || mayOpen ? IC.unlock : ''));
      lk.title = OWNER ? (L.locked ? 'Unlock this layer' : 'Lock this layer (only you can draw on it)') : mayOpen ? (L.locked ? 'locked by the book’s owner' : 'Lock this layer') : (L.locked ? 'locked by the book’s owner' : '');
      if (OWNER) lk.addEventListener('click', (e) => { e.stopPropagation(); settle(); L_.locked = !L_.locked; layersChanged(); });
      else if (mayOpen) lk.addEventListener('click', (e) => { e.stopPropagation(); settle(); pageMine = !pageMine; buildLayersPanel(); });
      const nm = el('span', 'lname'); nm.textContent = L.name; nm.title = L.base ? 'the page itself' : canRename(L) ? 'double-click (or double-tap) to rename' : '';
      row.append(grip, eye, lk, nm); row.dataset.i = i; list.appendChild(row); rows.push(row);
      // click to draw on it; drag to move it up or down the stack
      row.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button,input')) return;
        e.preventDefault(); row.setPointerCapture(e.pointerId);
        const y0 = e.clientY; let dragging = false, to = i;
        const mv = (ev) => {
          const dy = ev.clientY - y0; if (!OWNER || (!dragging && Math.abs(dy) < 5)) return;
          dragging = true; row.classList.add('drag'); row.style.transform = `translateY(${dy}px)`;
          // where it would land: past however many of the other rows are above the pointer (rows are listed top first)
          const others = rows.filter(r => r !== row), above = others.filter(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2 < ev.clientY; }).length;
          to = all.length - 1 - above;   // back to a place in the stack, bottom to top
          rows.forEach(r => r.classList.remove('gapabove', 'gapbelow'));
          if (above < others.length) others[above].classList.add('gapabove'); else if (others.length) others[others.length - 1].classList.add('gapbelow');
        };
        const up = () => {
          row.removeEventListener('pointermove', mv); row.removeEventListener('pointerup', up); row.removeEventListener('pointercancel', up);
          if (dragging) { moveLayerTo(i, to); return; }
          // a second click (or tap) on the name soon after the first: rename it (the panel is redrawn in between, so it's counted here)
          const now = performance.now(), again = lastTap.i === i && now - lastTap.t < 500 && e.target.closest('.lname'); lastTap = { i, t: again ? 0 : now };
          setActive(i);
          if (again) { const sp = layersEl.querySelector(`.lrow[data-i="${i}"] .lname`); if (sp) renameLayer(i, sp); }
        };
        row.addEventListener('pointermove', mv); row.addEventListener('pointerup', up); row.addEventListener('pointercancel', up);
      });
    }
    layersEl.appendChild(list);
  }
  // the toolbar button: the stack icon and the layer you're drawing on
  layerBtn.addEventListener('click', () => { if (layersEl.classList.contains('hide')) openLayers(); else closeLayers(); });
  function syncLayerBtn() {
    if (phoneReady) pLay.classList.toggle('on', !layersEl.classList.contains('hide'));
    const L = curLayer();
    layerBtn.innerHTML = '<svg viewBox="0 0 22 18" aria-hidden="true"><path d="M11 2l9 4-9 4-9-4z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/><path d="M2 9.5l9 4 9-4M2 13l9 4 9-4" fill="none" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    const t = el('span'); t.textContent = L.name; layerBtn.appendChild(t); layerBtn.classList.toggle('open', !layersEl.classList.contains('hide'));
  }
  layersEl.addEventListener('pointerdown', (e) => e.stopPropagation());

  /* ---------- sticker tray ---------- */
  function buildTray() {
    tray.innerHTML = ''; const th = el('div', 'th', `<span>${ui('Stickers')}</span>`); const x = el('span', null, '✕'); x.style.cursor = 'var(--cur-point)'; x.addEventListener('click', () => tray.classList.remove('on')); th.appendChild(x);
    const grid = el('div', 'grid'); tray.append(th, grid);
    if (!opts.stickers) { grid.innerHTML = '<div style="padding:10px;grid-column:1/4;border:none">stickers unavailable</div>'; return; }
    const pick = (d, key, fn) => { d.dataset.k = key; d.addEventListener('click', () => { fn(); setTool('stamp', true); [...grid.children].forEach((c) => c.classList.toggle('on', c.dataset.k === key)); showToast('click to place · corner: resize (Shift: stretch) · knob: turn · Enter: stick down'); }); grid.appendChild(d); };
    for (const st of myStamps) {   // your own stamps, newest first (× takes one away)
      const d = el('div', 'mine'), im = el('img'); im.src = st.thumb; im.alt = ''; d.appendChild(im);
      const x = el('b', null, '×'); x.title = 'Remove this stamp'; x.addEventListener('click', (e) => { e.stopPropagation(); ask('Remove Stamp', 'Remove this stamp from your stamps?', 'Remove', () => dropStamp(st.id)); }); d.appendChild(x);
      pick(d, 'u' + st.id, () => { myStampPick = st.id; });
    }
    // (each shown at near the same scale, not each grown to fill its square: a little drawing's lines would look heavy and big beside the rest)
    trayIcons = []; trayIcons.key = ''; opts.stickers.items.forEach((it, i) => {
      const d = el('div'); const s = Math.min(58 / it.w, 58 / it.h, 0.5), cv = document.createElement('canvas'); cv.style.width = Math.round(it.w * s) + 'px'; cv.style.height = Math.round(it.h * s) + 'px';
      d.appendChild(cv); trayIcons.push({ cv, d, i, s }); if (i === 0 && myStamps.length) d.style.gridColumnStart = 1;   // (the sticker sheet starts on a row of its own, after your stamps)
      pick(d, 's' + i, () => { stickerSel = i; myStampPick = null; });
    });
    const now = myStampPick ? 'u' + myStampPick : 's' + stickerSel; [...grid.children].forEach((c) => c.classList.toggle('on', c.dataset.k === now));
    paintTrayIcons();
  }
  // the tray's stickers in the colours they'll go down in (the outside colour's lines, filled with the inside colour), on the paper
  var trayIcons = [];
  function paintTrayIcons() {
    if (!trayIcons.length || !opts.stickers) return;
    const key = fg + ',' + bg + ',' + stickerFill + ',' + paperTint; if (trayIcons.key === key) return; trayIcons.key = key;
    const dpr = Math.min(3, window.devicePixelRatio || 1), [pr, pg, pb] = (TINTS.find(([id]) => id === paperTint) || TINTS[0])[2];
    for (const t of trayIcons) {
      t.d.style.background = `rgb(${pr},${pg},${pb})`;
      const b = stickerBitmap(t.i, t.s * dpr / K, 0, fg, stickerFillC()); if (!b) continue;
      t.cv.width = b.w; t.cv.height = b.h; const x = t.cv.getContext('2d'), id = x.createImageData(b.w, b.h), u = new Uint32Array(id.data.buffer);
      for (let k = 0; k < b.w * b.h; k++) if (b.mask[k]) u[k] = PAL32[b.data[k]];
      x.putImageData(id, 0, 0);
    }
  }
  buildTray();

  /* ---------- menus ---------- */
  const menuDefs = () => [
    [SCORSBY_FACE, [['About this book', () => aboutDialog()], ...(opts.buyUrl && opts.buyUrl() ? [['Purchase this book ↗', () => window.open(opts.buyUrl(), '_blank', 'noopener')]] : []), ['www.scorsby.us ↗', () => window.open('https://www.scorsby.us', '_blank', 'noopener')]]],
    ['File', [
      ['Close Book', closeBook], '-',
      ...(canMake() ? [['New Book…', newBookDialog]] : []), ['Open Book…', openBookDialog], [opts.bookProps && opts.bookProps().light ? 'Cover & Paper…' : 'Book Properties…', propsDialog, null, () => !opts.canEditBook], ['Share Book…', shareDialog, null, () => !opts.shareUrl], ...(opts.onReport ? [['Report This Book…', () => opts.onReport()]] : []), ['Delete This Book…', () => opts.onDeleteBook && ask('Delete Book', 'Delete this book and everything in it? This can’t be undone.', 'Delete', () => opts.onDeleteBook()), null, () => !opts.canDeleteBook], '-',
      ['Next Spread', () => opts.onNav(1), '→'], ['Previous Spread', () => opts.onNav(-1), '←'], '-',
      ['New Spread After This', newAfter, null, () => !ADD_OK || !!(opts.maxSpreads && spreadsNow >= opts.maxSpreads)], ['Delete This Spread', delSpread, null, () => !(cur && cur.canDelete && OWNER)], '-',
      ['Export Spread as PNG', exportPNG], ['Export Book as PDF…', pdfDialog], '-',
      ['Revert Spread to Last Save', revertAll]]],
    ['Edit', [
      ['Undo', undo, '⌘Z'], ['Redo', redo, '⇧⌘Z'], '-', ['Cut', cutSel, '⌘X'], ['Copy', () => copySel(), '⌘C'], ['Paste', () => pasteClip(false), '⌘V'], ['Paste in Place', () => pasteClip(true), '⇧⌘V'], ['Clear', clearSelPixels, '⌫'], ['Save as Stamp', saveStamp, '⇧⌘S', () => !sel], '-',
      ['Select All', selectAll, '⌘A'], ['Deselect', () => { dropSel(); }, 'Esc'], '-', ['Swap Colours', swapColors, 'X']]],
    ['Goodies', [
      ['Fatbits', () => fatbits(null), 'F', null, () => view.z >= 6], ['Show Grid', () => { gridOn = !gridOn; needRender = true; kick(); refreshMenus(); }, null, null, () => gridOn], ['Fit to Window', fit], ['Notebook Paper', togglePaper, null, null, () => paperOn], ['Kaleidoscope Background', toggleDesk, null, null, () => deskOn], '-', ['Steady Hand', () => setWobble(0), null, null, () => wobble === 0], ['Wobbly Hand', () => setWobble(1), null, null, () => wobble === 1], ['Very Wobbly Hand', () => setWobble(2), null, null, () => wobble === 2], '-',
      ['Flip Horizontal', () => flipSel(true)], ['Flip Vertical', () => flipSel(false)], ['Rotate 90°', rotateSel], '-',   // (Invert Selection: out of the menu for now; invertSel stays)
      ['Layers…', openLayers], ['Brush & Eraser Shape…', brushDialog], ['Edit Pattern…', () => patternDialog(patIdx)], ['Stickers…', () => { setTool('stamp'); tray.classList.add('on'); }]]],
    ['Text', [   // the font, its size and its style: each a menu of its own inside this one (beside it, the one you have)
      ['Font', FONTS.map(([n], i) => fontOffered(i) && [n, () => { font = i; warmFont(); refreshMenus(); }, null, null, () => font === i, FONTS[i][1]]).filter(Boolean), FONTS[font][0]],
      ['Size', [...[...new Set([...SIZES, fontPx])].sort((a, b) => a - b).map((s) => [String(s), () => { fontPx = s; refreshMenus(); }, null, null, () => fontPx === s]), '-', ['Other…', sizeDialog]], String(fontPx)],
      ['Style', [['Bold', () => { styleBold = !styleBold; refreshMenus(); }, null, null, () => styleBold], ['Italic', () => { styleItalic = !styleItalic; refreshMenus(); }, null, null, () => styleItalic],
        ['Outline', () => { styleOutline = !styleOutline; refreshMenus(); }, null, null, () => styleOutline]], [styleBold && 'Bold', styleItalic && 'Italic', styleOutline && 'Outline'].filter(Boolean).join(', ') || 'Plain'],
      '-', ['On the Lines', () => { onLines = !onLines; refreshMenus(); showToast(onLines ? 'text sits on the notebook lines' : 'text goes where you click'); }, null, null, () => onLines]]],
  ];
  let openMenu = null;
  const mEls = [], titleEl = el('div', 'title'), statusEl = el('div', 'status');
  function buildMenus() {
    menuDefs().forEach((def, mi) => {
      const m = el('div', 'm', ui(def[0])); m.addEventListener('pointerdown', (e) => { e.stopPropagation(); toggleMenu(mi); });
      m.addEventListener('pointerenter', () => { if (openMenu !== null && openMenu !== mi) toggleMenu(mi); });
      mbar.appendChild(m); mEls.push(m);
    });
    const sp = el('div', 'sp'); const dn = el('button', 'done close', rclose.innerHTML); dn.title = 'Close the book (your changes save by themselves)'; dn.setAttribute('aria-label', 'Close the book'); dn.addEventListener('click', closeBook);
    if (opts.badge) { const bg = el('div', 'badge', opts.badge); bg.title = opts.badgeTip || ''; mbar.append(sp, bg); } else mbar.append(sp);   // (e.g. the moderator, editing the live book)
    mbar.append(statusEl, titleEl, fsButton('done fs'), dn);
  }
  function toggleMenu(mi) {
    closeMenus(); if (openMenu === mi) { openMenu = null; return; }
    openMenu = mi; const def = menuDefs()[mi]; mEls[mi].classList.add('open'); const mm = el('div', 'menu');
    const fill = (box, items, top) => items.forEach((it) => {
      if (it === '-') { box.appendChild(el('div', 'sep')); return; }
      const [label, fn, key, dis, chk, face] = it;   // (face: a font to write its name in)
      if (Array.isArray(fn)) {   // a menu inside this one: opens beside it on hover (or a tap)
        const row = el('div', 'hassub', `<span>${ui(label)}</span><span class="k">${ui(key || '')} ▸</span>`);
        const open = () => {
          if (row.classList.contains('on')) return;
          box.querySelectorAll(':scope > .menu').forEach(x => x.remove()); box.querySelectorAll(':scope > .hassub.on').forEach(x => x.classList.remove('on'));
          row.classList.add('on'); const sm = el('div', 'menu sub'); fill(sm, fn, false); sm.style.top = (row.offsetTop - 3) + 'px'; box.appendChild(sm);
        };
        row.addEventListener('pointerenter', open); row.addEventListener('pointerdown', (e) => { e.stopPropagation(); open(); });
        box.appendChild(row); return;
      }
      const row = el('div', (dis && dis() ? 'dis ' : '') + (chk && chk() ? 'ck' : ''), `<span>${ui(label)}</span><span class="k">${keyCaps(key || '')}</span>`); if (face) row.firstChild.style.fontFamily = face;
      row.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (dis && dis()) return; closeMenus(); openMenu = null; fn(); });
      if (top) row.addEventListener('pointerenter', () => { box.querySelectorAll(':scope > .menu').forEach(x => x.remove()); box.querySelectorAll(':scope > .hassub.on').forEach(x => x.classList.remove('on')); });
      box.appendChild(row);
    });
    fill(mm, def[1], true);
    mEls[mi].appendChild(mm);
  }
  function closeMenus() { mEls.forEach(m => { m.classList.remove('open'); const x = m.querySelector('.menu'); if (x) x.remove(); }); }
  function refreshMenus() { }
  root.addEventListener('pointerdown', (e) => { if (pending) finishPending(); if (!e.target.closest('.m')) { closeMenus(); openMenu = null; } });
  root.addEventListener('pointerdown', (e) => { if (!e.target.closest('.shapepop, [data-tool="shapes"]')) closeShapes(); }, true);
  buildMenus();


  /* ---------- commands ---------- */
  const px32 = new Uint32Array(basePx.buffer, 0, (W * H) >> 2), bw32 = new Uint32Array(baseBW.buffer, 0, (W * H) >> 2);
  function computeDiff() {   // (four pixels at a time: almost all of them match)
    const d = new Uint8Array(W * H); let n = 0;
    for (let w = 0, nw = px32.length; w < nw; w++) {
      if (px32[w] === bw32[w]) continue;
      for (let i = w * 4, e = i + 4; i < e; i++) if (basePx[i] !== baseBW[i]) { d[i] = toDiff(basePx[i]); n++; }
    }
    for (let i = px32.length * 4; i < W * H; i++) if (basePx[i] !== baseBW[i]) { d[i] = toDiff(basePx[i]); n++; }
    return n ? d : null;
  }
  function settle() { closeText(false); dropSel(); abortGesture(); }   // put down anything floating before saving
  let pending = null;   // a spread whose turn is showing, not yet unpacked into the editor
  function load(sp) {   // sp: {key, bw (or base: canvas), overlay, preview, title, canDelete, num, total, hasPrev, hasNext, dir}
    if (pending) finishPending();
    settle(); saveNow();
    if (cur) { histories.delete(cur.key); histories.set(cur.key, { undoS, redoS }); trimHistories(); }
    if (turn && turn.mode === 'hold') turn = null;               // a dragged turn already showed this spread
    else if (turn) turn = null;
    if (sp.dir && cur) { // keep a picture of the outgoing spread, then flip to the new one
      const pv = (sp.cover && sp.preview) || (sharpEnough(sp.preview) ? sp.preview : null);
      turn = { dir: sp.dir, a: smallCopy(buf), b: pv, mode: 'auto', from: 0, to: 1, p: 0, t0: null, dur: 520 };
      if (pv) {
        // the new spread's picture is ready, so flip straight away; the spread is unpacked into the editor while the page
        // turns (once the first frame of the turn is up), and drawn a band at a time, a few ms each frame, so nothing
        // waits when the page lands. (a tap or key before then finishes it straight away)
        pending = sp; pendingApplied = false; turn.onDone = finishPending;
        setPageNum(sp); pgPrev.disabled = !sp.hasPrev; pgNext.disabled = !sp.hasNext;
        requestAnimationFrame(() => requestAnimationFrame(() => { if (pending === sp && !pendingApplied && !destroyed) { pendingApplied = true; apply(sp, true); } }));
        needRender = true; kick(); return;
      }
    }
    apply(sp);
  }
  // anything that touches the pixels (a tap, a key, another turn) first finishes unpacking a spread still on its way in
  let pendingApplied = false, paintRow = H, paintRaf = 0;
  function paintMore() {   // the next bands of a spread being drawn in while its page turns
    paintRaf = 0; if (destroyed || paintRow >= H) return;
    const t = performance.now();
    while (paintRow < H && performance.now() - t < 5) { const e = Math.min(H, paintRow + 48); paintRegion(0, paintRow, W - 1, e - 1); paintRow = e; }
    if (paintRow < H) paintRaf = requestAnimationFrame(paintMore);
  }
  function finishPaint() { if (paintRaf) cancelAnimationFrame(paintRaf); paintRaf = 0; if (paintRow < H) { paintRegion(0, paintRow, W - 1, H - 1); paintRow = H; } }
  function finishPending() {
    const sp = pending; pending = null;
    if (sp) { if (pendingApplied) finishPaint(); else apply(sp); }
    pendingApplied = false;
    if (turn && turn.mode === 'hold') turn = null;
    needRender = true; kick();
  }
  // each spread keeps its own undo (up to 60 steps) while the book is open: the most recent spreads' are kept, up to
  // about 500 MB in all (a big stroke on a whole spread is ~50 MB), and the oldest let go first
  function trimHistories() {
    const size = (h) => [...h.undoS, ...h.redoS].reduce((t, r) => t + r.before.length * 2, 0);
    let total = 0; for (const h of histories.values()) total += size(h);
    while (histories.size > 1 && (total > 500e6 || histories.size > 24)) { const k = histories.keys().next().value; total -= size(histories.get(k)); histories.delete(k); }
  }
  function apply(sp, progressive) {
    for (const me of wetBy.values()) clearTimeout(me.t); wetBy.clear(); wet.clear();
    cur = { key: sp.key, title: sp.title || '', canDelete: !!sp.canDelete, hasPrev: !!sp.hasPrev, hasNext: !!sp.hasNext, atEnd: !!sp.atEnd, cover: !!sp.cover, pageOpen: !!sp.pageOpen };
    baseBW.set(sp.bw || bwFrom(sp.base));   // sp.bw: the pages already unpacked (book.js does that ahead, in a worker)
    basePx.set(baseBW);
    if (sp.overlay) for (let i = 0, n = W * H; i < n; i++) { const v = sp.overlay[i]; if (v) basePx[i] = fromDiff(v); }
    baseCommitted.set(basePx);
    const was = upper.length || active ? curLayer().id : null;   // (the layer you were on: the stack is the book's, so it's here too)
    upper = sp.layers || []; baseMeta = sp.baseMeta || { visible: true, locked: false, at: 0 }; dirtyLayers.clear();
    for (const L of upper) if (L.px && !L.committed) L.committed = L.px.slice();
    const all = allLayers(), back = was ? all.findIndex(L => L.id === was) : -1;
    active = back >= 0 ? back : 0;   // (to begin with: the bottom layer)
    if (cur.cover && all[active] === pageLayer) { const up = all.length - 1; active = up > all.indexOf(pageLayer) ? up : Math.max(0, all.findIndex(L => !L.base)); }   // (on the cover: the top layer)
    px = basePx; committed = baseCommitted; setActiveRaw(); buildLayersPanel();
    const h = histories.get(sp.key) || { undoS: [], redoS: [] }; undoS = h.undoS; redoS = h.redoS;
    dirty = false; ebb = null; dbb = null; sel = null;
    if (sp.overlay && opts.saveTarget === 'files') touched();   // edits still waiting in the browser: put them in the files
    if (paintRaf) { cancelAnimationFrame(paintRaf); paintRaf = 0; }
    if (progressive) { paintRow = 0; paintMore(); } else { paintRow = H; paintRegion(0, 0, W - 1, H - 1); }
    if (turn && !turn.b) turn.b = sharpEnough(sp.preview) ? sp.preview : smallCopy(buf);
    titleEl.textContent = cur.title; setPageNum(sp);
    pgPrev.disabled = !sp.hasPrev; pgNext.disabled = !sp.hasNext;
    needRender = true; kick();
  }
  const turnCard = el('div', 'turncard');
  turnCard.innerHTML = '<div class="tc"><svg viewBox="0 0 64 64" aria-hidden="true"><g class="ph">'
    + '<rect x="24" y="16" width="16" height="31" rx="3" fill="#fff" stroke="#000" stroke-width="2.4"/><path d="M29.5 42.5h5" stroke="#000" stroke-width="2.4" stroke-linecap="round"/>'
    + '<path d="M53 16.5A24 24 0 0 0 20 7.5" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round"/><path d="M26 8L20 7.5l2.5-5.4" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g></svg>'
    + '<p>turn your phone sideways</p><small>the book opens out best that way<br>(if nothing happens, your phone’s rotation lock may be on)</small><button type="button">keep it upright</button></div>';
  let turnOk = false; try { turnOk = sessionStorage.getItem('composition-upright') === 'ok'; } catch (e) {}
  turnCard.querySelector('button').addEventListener('click', () => { turnOk = true; try { sessionStorage.setItem('composition-upright', 'ok'); } catch (e) {} turnHint(); });
  turnCard.addEventListener('pointerdown', (e) => e.stopPropagation());
  root.appendChild(turnCard);
  const upright = matchMedia('(orientation: portrait)');
  function turnHint() { turnCard.classList.toggle('on', !turnOk && isPhone() && upright.matches && root.isConnected); }   // (reading or drawing)
  if (upright.addEventListener) upright.addEventListener('change', turnHint); else if (upright.addListener) upright.addListener(turnHint);
  setTimeout(turnHint, 0);
  addEventListener('resize', turnHint);   // (and whenever the window changes shape: some phones only say so this way)
  // ---------- phones: a slim toolbar, tools in a column on the left and how they draw on the right (rows above and below
  // when the phone's upright). Tablets and computers keep the full one. Long-press a tool for its options.
  var phoneReady = false;   // (the rest of the toolbar is made before this part)
  const ptools = el('div', 'ptools'), pside = el('div', 'pside'), ptBtns = {};
  let phonePop = null, popFrom = null;   // (popFrom: the button it came from, shown pressed while it's open)
  function closePop() { if (phonePop) { phonePop.remove(); phonePop = null; } if (popFrom) { popFrom.classList.remove('open'); popFrom = null; } }
  // a finger lifting off a choice: the tap the phone makes of it afterwards (on whatever was under the box) goes nowhere,
  // so nothing under it is pressed or typed into
  function swallowGhost() {
    const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
    for (const t of ['mousedown', 'mouseup', 'click']) document.addEventListener(t, stop, true);
    const focus = (e) => { const t = e.target; if (t && t.tagName === 'INPUT') setTimeout(() => t.blur(), 0); }; document.addEventListener('focusin', focus, true);
    const ro = [...root.querySelectorAll('input:not([readonly])')]; ro.forEach(i => { i.readOnly = true; });   // (and no keyboard comes up meanwhile)
    setTimeout(() => { ro.forEach(i => { i.readOnly = false; }); for (const t of ['mousedown', 'mouseup', 'click']) document.removeEventListener(t, stop, true); document.removeEventListener('focusin', focus, true); }, 450);
  }
  function tapHold(b, tap, hold) {   // a tap, or a press held half a second (held, with nothing else to do: its name)
    let t = 0, held = false;
    if (!hold) hold = () => { const n = b.getAttribute('aria-label') || b.title; if (n) showToast(n.charAt(0).toLowerCase() + n.slice(1)); };
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); held = false; clearTimeout(t); if (hold) t = setTimeout(() => { held = true; hold(); }, 480); });
    b.addEventListener('pointerup', (e) => { e.stopPropagation(); clearTimeout(t); if (!held) tap(); });
    b.addEventListener('pointerleave', () => clearTimeout(t)); b.addEventListener('pointercancel', () => clearTimeout(t));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function pop(anchor, build) {   // a little box beside the button, or above/below it when the phone's upright
    closePop(); const m = el('div', 'ppop'); build(m); root.appendChild(m); phonePop = m;
    if (anchor === pMore) { popFrom = anchor; anchor.classList.add('open'); }
    m.addEventListener('pointerdown', (e) => e.stopPropagation());
    const a = anchor.getBoundingClientRect(), W2 = innerWidth, H2 = innerHeight, mw = m.offsetWidth, mh = m.offsetHeight, side = a.width < a.height * 1.5 && W2 > H2;
    let x, y;
    if (W2 > H2) { x = a.left < W2 / 2 ? a.right + 6 : a.left - mw - 6; y = Math.max(6, Math.min(H2 - mh - 6, a.top)); }
    else { x = Math.max(6, Math.min(W2 - mw - 6, a.left)); y = a.top < H2 / 2 ? a.bottom + 6 : a.top - mh - 6; }
    m.style.left = x + 'px'; m.style.top = y + 'px'; void side;
  }
  const rows = (m, list) => list.forEach(([label, fn, on]) => {
    const r0 = el('div', 'prow' + (on && on() ? ' ck' : '')); r0.textContent = label;
    r0.addEventListener('pointerup', (e) => { e.stopPropagation(); swallowGhost(); fn(); closePop(); syncUI(); }); m.appendChild(r0);
  });
  const TOOL_OPTS = {   // (line quality, how shaky the hand is, has its own place in ⋯: it's for every tool)
    brush: () => [['rainbow', () => { rainbowOn = !rainbowOn; }, () => rainbowOn], ['brush shape…', brushDialog]],
    eraser: () => [['eraser shape…', brushDialog]],
    fill: () => [['gradient', () => { gradOn = !gradOn; }, () => gradOn], ['edges from all layers', () => { fillAll = !fillAll; }, () => fillAll]],
    stamp: () => [['show the stickers', () => tray.classList.add('on')]],
  };
  [['brush', 'Brush'], ['eraser', 'Eraser'], ['fill', 'Paint bucket'], ['line', 'Line'], ['text', 'Text'], ['stamp', 'Stickers']].forEach(([id, name]) => {
    const b = el('button', 'pt', `<svg viewBox="0 0 24 24">${ICONS[id]}</svg>`); b.setAttribute('aria-label', name); ptBtns[id] = b;
    tapHold(b, () => { closePop(); setTool(id); }, () => { setTool(id, true); if (id === 'text') textPop(b); else if (TOOL_OPTS[id]) pop(b, (m) => rows(m, TOOL_OPTS[id]())); else showToast(ui(name)); });   // (held: its options; text's are the font; nothing more for the line: its name)
    ptools.appendChild(b);
  });
  const pLay = el('button', 'pt', '<svg viewBox="0 0 24 24"><path d="M12 4l9 4-9 4-9-4z"/><path d="M3 12l9 4 9-4M3 16l9 4 9-4"/></svg>'); pLay.setAttribute('aria-label', 'Layers');
  tapHold(pLay, () => { closePop(); if (layersEl.classList.contains('hide')) openLayers(); else closeLayers(); syncPhone(); });
  const pUndo = el('button', 'pt', '<svg viewBox="0 0 24 24"><path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3"/></svg>'), pRedo = el('button', 'pt', '<svg viewBox="0 0 24 24"><path d="M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h3"/></svg>');
  pUndo.setAttribute('aria-label', 'Undo'); pRedo.setAttribute('aria-label', 'Redo');
  tapHold(pUndo, () => { closePop(); undo(); }); tapHold(pRedo, () => { closePop(); redo(); });
  const pUR = el('div', 'pur'); pUR.append(pUndo, pRedo); ptools.append(el('div', 'pgap'), pUR);
  function fitUR() {   // undo and redo full size, unless the column's too short for them: then they share a row
    if (!phoneOn || reading) return;
    pUR.classList.remove('split');
    if (ptools.scrollHeight > ptools.clientHeight + 1 || ptools.scrollWidth > ptools.clientWidth + 1) pUR.classList.add('split');
  }
  // how it draws: the colour, the pattern, the size, and everything else
  const pCol = el('button', 'pt pcol'), pPat = el('button', 'pt'), pPatC = el('canvas'), pSize = el('button', 'pt'), pMore = el('button', 'pt', '<span class="pmore">⋯</span>');
  pPatC.width = 26; pPatC.height = 26; pPat.appendChild(pPatC);
  pCol.setAttribute('aria-label', 'Colour'); pPat.setAttribute('aria-label', 'Pattern'); pSize.setAttribute('aria-label', 'Size'); pMore.setAttribute('aria-label', 'More');
  tapHold(pCol, () => pop(pCol, (m) => {   // tap a colour: the outside one; hold: the inside one
    m.classList.add('pgrid2'); SWATCHES.forEach((i) => { const c = el('i'); c.style.background = PALETTE[i]; if (i === fg) c.classList.add('on'); if (i === bg) c.classList.add('onbg');
      tapHold(c, () => { swallowGhost(); fg = i; closePop(); syncUI(); }, () => { bg = i; closePop(); syncUI(); showToast('inside colour set'); }); m.appendChild(c); });
    const hint = el('div', 'phint'); hint.textContent = 'tap: colour · hold: inside colour'; m.appendChild(hint);
  }));
  tapHold(pPat, () => pop(pPat, (m) => {
    m.classList.add('ppats'); pats.forEach((_, i) => { const c = el('canvas'); c.width = 30; c.height = 22; drawPat(c, i, 1); if (i === patIdx) c.classList.add('on');
      c.addEventListener('pointerup', (e) => { e.stopPropagation(); swallowGhost(); patIdx = i; closePop(); syncUI(); }); m.appendChild(c); });
  }));
  tapHold(pSize, () => { lw = (lw + 1) % LWIDTHS.length; syncUI(); showToast('size ' + (lw + 1) + ' of ' + LWIDTHS.length); },
    () => pop(pSize, (m) => {   // held: every brush shape, to pick from (like the patterns)
      m.classList.add('pbrush'); BSHAPES.forEach((sh, i) => {
        const c = el('canvas'), mx = Math.max(sh.w, sh.h), sc = mx > 28 ? 28 / mx : Math.floor(28 / mx), cw = sh.w * sc, ch = sh.h * sc;   // (big ones shrunk to fit)
        c.width = 30; c.height = 30;
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 30, 30); x.fillStyle = '#000'; const ox = ((30 - cw) / 2) | 0, oy = ((30 - ch) / 2) | 0;
        if (sc >= 1) { for (let j = 0; j < sh.h; j++) for (let q = 0; q < sh.w; q++) if (sh.bits[j * sh.w + q]) x.fillRect(ox + q * sc, oy + j * sc, sc, sc); }
        else for (let j = 0, H2 = Math.round(ch); j < H2; j++) for (let q = 0, W2 = Math.round(cw); q < W2; q++) {   // (shrunk: whole pixels, each the shape's own at its middle, so it stays solid black, never grey)
          if (sh.bits[Math.min(sh.h - 1, ((j + 0.5) / sc) | 0) * sh.w + Math.min(sh.w - 1, ((q + 0.5) / sc) | 0)]) x.fillRect(ox + q, oy + j, 1, 1);
        }
        if (i === bshape) c.classList.add('on');
        c.addEventListener('pointerup', (e) => { e.stopPropagation(); swallowGhost(); bshape = i; if (tool !== 'eraser') setTool('brush'); closePop(); syncUI(); }); m.appendChild(c);
      });
    }));
  function shapesPop(anchor) {   // the shapes as buttons, and how they're drawn
    pop(anchor, (m) => {
      m.classList.add('pshapes');
      SHAPES.forEach(([id, name]) => { const b = el('button', 'pt' + (tool === id ? ' on' : ''), `<svg viewBox="0 0 24 24">${ICONS[id]}</svg>`); b.setAttribute('aria-label', name);
        b.addEventListener('pointerup', (e) => { e.stopPropagation(); swallowGhost(); setTool(id); closePop(); syncUI(); }); m.appendChild(b); });
      const st = el('div', 'prow pstyle'); st.textContent = ['▭ outline', '▣ filled', '■ no border'][shapeStyle];
      st.addEventListener('pointerup', (e) => { e.stopPropagation(); shapeStyle = (shapeStyle + 1) % 3; st.textContent = ['▭ outline', '▣ filled', '■ no border'][shapeStyle]; syncUI(); }); m.appendChild(st);
    });
  }
  function textPop(anchor) {   // the font, its size and style (it stays open while you choose)
    setTool('text');
    const build = (m) => {
      m.replaceChildren(); m.classList.add('ptext');
      const head = (t) => { const h = el('div', 'phead'); h.textContent = t; m.appendChild(h); };
      head('font'); FONTS.forEach(([n, fam], i) => { if (!fontOffered(i)) return; const r0 = el('div', 'prow' + (font === i ? ' ck' : '')); r0.textContent = n; r0.style.fontFamily = fam; r0.addEventListener('pointerup', (e) => { e.stopPropagation(); font = i; warmFont(); build(m); }); m.appendChild(r0); });
      head('size'); const sz = el('div', 'psizes');
      [...new Set([...SIZES, fontPx])].sort((a, b) => a - b).forEach((v) => { const b = el('button', 'psz' + (v === fontPx ? ' on' : '')); b.textContent = v; b.addEventListener('pointerup', (e) => { e.stopPropagation(); fontPx = v; build(m); }); sz.appendChild(b); });
      const other = el('button', 'psz'); other.textContent = 'other…'; other.addEventListener('pointerup', (e) => { e.stopPropagation(); closePop(); sizeDialog(); }); sz.appendChild(other); m.appendChild(sz);
      head('style'); [['bold', () => styleBold, (v) => { styleBold = v; }], ['italic', () => styleItalic, (v) => { styleItalic = v; }], ['outline', () => styleOutline, (v) => { styleOutline = v; }]].forEach(([n, get, set]) => {
        const r0 = el('div', 'prow' + (get() ? ' ck' : '')); r0.textContent = n; r0.addEventListener('pointerup', (e) => { e.stopPropagation(); set(!get()); build(m); }); m.appendChild(r0); });
      head('lines'); const ol = el('div', 'prow' + (onLines ? ' ck' : '')); ol.textContent = 'on the notebook lines'; ol.addEventListener('pointerup', (e) => { e.stopPropagation(); onLines = !onLines; build(m); }); m.appendChild(ol);
    };
    pop(anchor, build);
  }
  tapHold(pMore, () => popFrom === pMore ? closePop() : pop(pMore, (m) => rows(m, [   // (tapped again: closed)
    ['text…', () => setTimeout(() => textPop(pMore), 0)], ['shapes…', () => setTimeout(() => shapesPop(pMore), 0)],
    ['line quality…', () => setTimeout(() => pop(pMore, (m) => rows(m, ['steady', 'wobbly', 'very wobbly'].map((n, i) => [n, () => setWobble(i), () => wobble === i]))), 0)],
    ['kaleidoscope background', () => { toggleDesk(); needRender = true; kick(); }, () => deskOn],
    ...(ADD_OK ? [['new spread after this', () => newAfter()]] : []),   // (the marbled desk behind the book: on or off, remembered)
    ['select', () => setTool('marquee')], ['magic select', () => setTool('magic')], ['spray can', () => setTool('spray')], ['eyedropper', () => setTool('eyedrop')],
    ['about this book', () => setTimeout(() => opts.showAbout ? (closePop(), opts.showAbout()) : pop(pMore, (m) => {
      const b = opts.bookAbout ? opts.bookAbout() : { title: 'scorsby’s composition', about: 'a composition book by scorsby' };
      m.classList.add('pabout'); const h = el('b'); h.textContent = b.title; const t = el('div', 'pabd'); t.textContent = b.about; const a = el('a', null, 'scorsby.us'); a.href = 'https://www.scorsby.us'; a.target = '_blank'; a.rel = 'noopener';
      const f = el('div', 'pabf'); f.textContent = '\u2026'; m.append(h, t, f, a);
      if (opts.bookFacts) opts.bookFacts().then(x => { f.textContent = x.join('\n'); }, () => f.remove()); else f.remove();
    }), 0)],
  ])));
  const pAdd = el('button', 'pt', '<span class="pmore">+</span>'), pClose = el('button', 'pt', rclose.innerHTML), pDone = el('button', 'pt', '<span class="pmore">✓</span>');
  pAdd.setAttribute('aria-label', 'Add a spread after this one'); pClose.setAttribute('aria-label', 'Close the book'); pDone.setAttribute('aria-label', 'Done: back to reading');
  tapHold(pAdd, () => { closePop(); pgAdd.click(); }); tapHold(pClose, () => { closePop(); closeBook(); }); tapHold(pDone, () => { closePop(); setReading(true); });
  if (!ADD_OK) pAdd.style.display = 'none';
  pside.append(pCol, pPat, pSize, pMore, pLay, el('div', 'pgap'), pClose, pDone, fsButton('pt'));   // (a new spread: in the ⋯ menu, to keep the column clear)
  // phones, reading: just fullscreen and a pencil (to draw), in the top corner; and on both, the page number (bottom
  // right, still typed into to go to a page) and scorsby.us (bottom left) over the page, instead of the page bar
  const pTop = el('div', 'ptop'), pDraw = el('button', 'pt', '<svg viewBox="0 0 24 24"><path d="M4 20l1-4 11-11 3 3L8 19z"/><path d="M14 7l3 3"/></svg>'); pDraw.setAttribute('aria-label', 'Draw');
  const pShut = el('button', 'pt', rclose.innerHTML); pShut.setAttribute('aria-label', 'Close the book'); tapHold(pShut, () => closeBook());
  tapHold(pDraw, () => setReading(false)); pTop.append(pShut, pDraw, fsButton('pt'));
  const pNumBox = el('div', 'pnumbox'), pLink = el('a', 'plink', 'scorsby.us'); pLink.href = 'https://www.scorsby.us'; pLink.target = '_blank'; pLink.rel = 'noopener';
  for (const x of [pTop, pNumBox, pLink]) x.addEventListener('pointerdown', (e) => e.stopPropagation());
  stage.append(pTop, pNumBox, pLink);
  function syncPhone() {
    for (const [id, b] of Object.entries(ptBtns)) b.classList.toggle('on', tool === id);
    pLay.classList.toggle('on', !layersEl.classList.contains('hide'));
    pCol.style.setProperty('--fg', PALETTE[fg]); pCol.style.setProperty('--bg', PALETTE[bg]);
    drawPat(pPatC, patIdx, 1);
    const dpx = [3, 5, 8, 12, 18][lw] || 8; pSize.innerHTML = `<i style="width:${dpx}px;height:${dpx}px"></i>`;
  }
  let phoneOn = null;
  function phoneMode() {
    const on = isPhone(); if (on === phoneOn) return; phoneOn = on;
    root.classList.toggle('phone', on); closePop();
    if (on) pNumBox.append(pgPrev, pgLabel, pgNext);
    else { pager.insertBefore(pgNext, pgAdd); pager.insertBefore(pgLabel, pgNext); pager.insertBefore(pgPrev, pgLabel); }   // (back in the pager, in their places)
    requestAnimationFrame(() => { try { onResize(); fitUR(); } catch (e) {} });
  }
  addEventListener('resize', phoneMode); addEventListener('resize', () => requestAnimationFrame(() => { try { fitUR(); } catch (e) {} }));
  root.addEventListener('pointerdown', closePop);
  mid.insertBefore(ptools, stage); mid.appendChild(pside); phoneReady = true; syncPhone(); phoneMode();
  function setReading(on) {
    if (!on && opts.canDraw && !opts.canDraw()) { showToast('this book is look-only right now. you can still read it.'); return; }   // (only its owner draws in it, for now)
    setTimeout(turnHint, 0);
    setTimeout(() => updateCursor(), 0);
    if (!on) requestAnimationFrame(() => { try { fitUR(); } catch (e) {} });
    if (pending) finishPending();
    reading = on; settle(); root.classList.toggle('reading', on); document.body.classList.toggle('book-reading', on); pgMode.textContent = on ? '✎ draw' : '✓ done';
    hover = null; requestAnimationFrame(() => { resizeView(); fit(false); }); if (!on) deskLoop();
  }
  let deskRaf = 0;
  function deskLoop() {
    if (!deskGL || !deskOn || deskRaf || destroyed || reading) return;
    let last = 0;
    const step = (t) => {
      deskRaf = 0; if (destroyed || reading) return;
      if (t - last > 40) {   // it moves slowly; ~25fps is plenty
        last = t; const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cw = Math.max(1, Math.round(sw() * dpr)), ch = Math.max(1, Math.round(sh() * dpr));
        if (desk.width !== cw || desk.height !== ch) { desk.width = cw; desk.height = ch; }
        { const F = rSwap ? bg : fg, B = rSwap ? fg : bg; deskGL.draw(t / 1000, F, F === B ? INV[B] : B, 460 * dpr); }   // (a right-button stroke borrows the inside colour; the desk keeps yours as they are)   // flecks about the size they are on the notebook
      }
      deskRaf = requestAnimationFrame(step);
    };
    deskRaf = requestAnimationFrame(step);
  }
  function toggleDesk() {
    deskOn = !deskOn; try { localStorage.setItem('composition-desk', deskOn ? 'on' : 'off'); } catch (e) {}
    desk.style.display = deskOn ? '' : 'none'; if (deskOn) deskLoop(); else { cancelAnimationFrame(deskRaf); deskRaf = 0; }
  }
  function togglePaper() { paperOn = !paperOn; try { localStorage.setItem('composition-paper', paperOn ? 'on' : 'off'); } catch (e) {} paintRegion(0, 0, W - 1, H - 1); needRender = true; kick(); }
  function closeBook() { if (pending) finishPending(); settle(); saveNow(); teardown(); }
  let spreadsNow = 0, numNow = null;
  function newAfter() { if (!ADD_OK) return; if (opts.maxSpreads && spreadsNow >= opts.maxSpreads) { showToast(`a book can have ${opts.maxSpreads} spreads`); return; } settle(); saveNow(); opts.onAddAfter(); }
  function delSpread() {
    if (!cur || !cur.canDelete || !OWNER) return;
    ask('Delete Spread', 'Delete this spread and everything on it?', 'Delete', async () => {
      if (!cur) return; settle(); dirty = false; clearTimeout(saveTimer); histories.delete(cur.key); const k = cur.key; cur = null; await opts.onDelete(k);
    });
  }
  function revertAll() { ask('Revert Spread', 'Throw away the edits to the page on this spread since it was last saved?', 'Revert', () => { setActive(allLayers().indexOf(pageLayer)); dropSel(); beginEdit(); for (let i = 0; i < W * H; i++) if (px[i] !== baseBW[i]) set(i % W, (i / W) | 0, baseBW[i]); endEdit(); flush(); }); }
  // books: making one, and choosing one to open (with a bin on the ones you made)
  function newBookDialog() {
    if (!opts.onNewBook || !canMake()) return;
    const w = el('div', 'bookdlg'); w.innerHTML = '<p>a book of your own: blank pages, and its name on the cover.</p>';
    const inp = el('input'); inp.type = 'text'; inp.maxLength = 60; inp.placeholder = 'what’s it called?'; inp.className = 'btitle'; w.appendChild(inp);
    const pick = coverPicker(), ppick = paperPicker('white'); w.append(pick.el, ppick.el, el('p', 'cpick later', 'you can change the name, colours and paper any time in book properties.'));
    const err = el('p', 'berr'); w.appendChild(err);
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { const b = m.querySelector('.row button:last-child'); b && b.click(); } });
    const m = dialog('New Book', w, [['Cancel', () => true], ['Make it', () => {
      const t = inp.value.trim(); if (!/[\p{L}\p{N}]/u.test(t)) { err.textContent = 'give it a name first'; inp.focus(); return false; }
      settle(); saveNow(); const why = opts.onNewBook(t, pick.get(), ppick.get());
      if (why && why.then) { err.textContent = '…'; why.then((w) => { if (w) { err.textContent = w; inp.focus(); } else m.remove(); }); return false; }   // (online: the hearth answers in a moment)
      if (why) { err.textContent = why; inp.focus(); return false; } return true;
    }]]);
    if (!phoneNow()) { inp.focus(); setTimeout(() => inp.focus(), 30); setTimeout(() => inp.focus(), 160); }   // (ready for typing straight away; on a phone, the keyboard waits till you tap the line)
  }
  function shareDialog(link, what) {   // the book's own address (or one page's), to send to friends
    if (typeof link !== 'string') { link = null; what = null; }   // (from a menu: the book)
    let url = link || opts.shareUrl(); const w = el('div', 'bookdlg');
    w.appendChild(el('p', null, `send this link and they’ll open ${what || 'this book'}:`));
    const inp = el('input'); inp.type = 'text'; inp.readOnly = true; inp.value = url; inp.className = 'shareurl'; w.appendChild(inp);
    const pg = !link && opts.sharePage && opts.sharePage();   // (or open it at the page you're on)
    if (pg) {
      const lb = el('label', 'blook'); lb.innerHTML = '<input type="checkbox"> '; lb.append(`open it at ${pg.label}`); w.appendChild(lb);
      lb.firstChild.addEventListener('change', () => { url = lb.firstChild.checked ? pg.url : opts.shareUrl(); inp.value = url; note.textContent = ''; });
    }
    const note = el('p', 'berr'); w.appendChild(note);
    inp.addEventListener('focus', () => inp.select()); inp.addEventListener('keydown', (e) => e.stopPropagation());
    const copy = async () => { try { await navigator.clipboard.writeText(url); note.textContent = 'copied ✓'; } catch (e) { inp.focus(); inp.select(); note.textContent = keyCaps('press Ctrl+C (⌘C) to copy it'); } return false; };
    const btns = [['Close', () => true], ['Copy link', copy]];
    if (navigator.share) btns.splice(1, 0, ['Share…', () => { navigator.share({ title: opts.bookTitle ? opts.bookTitle() : 'a composition book', url }).catch(() => {}); return false; }]);
    dialog(what ? 'Share Page' : 'Share Book', w, btns); setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  function propsDialog() {   // your own book: its title and its cover's colours
    if (!opts.bookProps) return;
    const cur0 = opts.bookProps(), w = el('div', 'bookdlg');
    const inp = el('input'); inp.type = 'text'; inp.maxLength = 60; inp.value = cur0.title; inp.className = 'btitle'; w.appendChild(inp);
    const tryPaper = (t) => { setPaperTint(t); paintRegion(0, 0, W - 1, H - 1); needRender = true; kick(); };
    const ab = el('textarea', 'babout'); ab.maxLength = opts.aboutMax || 400; ab.rows = 3; ab.placeholder = 'a few words about it (shown in “about this book”)'; ab.value = cur0.about || ''; ab.addEventListener('keydown', (e) => e.stopPropagation());
    const lk = el('label', 'blook'); lk.innerHTML = '<input type="checkbox"> only I can draw in it (everyone else can still read it)'; lk.firstChild.checked = !!cur0.look; if (cur0.look === undefined) lk.style.display = 'none';
    const pick = coverPicker(cur0.colors), ppick = paperPicker(cur0.paper, tryPaper); w.append(ab, lk, pick.el, ppick.el);
    if (cur0.light) { inp.style.display = 'none'; ab.style.display = 'none'; lk.style.display = 'none'; const n = el('p', 'babd'); n.textContent = 'scorsby’s cover colours and its paper. anyone can change them.'; w.prepend(n); }   // (scorsby's book, anyone: just these)
    const err = el('p', 'berr'); w.appendChild(err);
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { const b = m.querySelector('.row button:last-child'); b && b.click(); } });
    const putBack = () => { if (ppick.get() !== cur0.paper) tryPaper(cur0.paper); };
    const m = dialog('Book Properties', w, [['Cancel', () => { putBack(); return true; }], ['Save', () => {
      const t = inp.value.trim(); if (!cur0.light && !/[\p{L}\p{N}]/u.test(t)) { err.textContent = 'give it a name first'; inp.focus(); return false; }
      const why = opts.onBookProps({ title: t, colors: pick.get(), paper: ppick.get(), about: ab.value, look: cur0.look === undefined ? undefined : lk.firstChild.checked });
      const done = () => { paintRegion(0, 0, W - 1, H - 1); needRender = true; kick(); showToast(cur0.light ? 'saved the cover’s colours and the paper' : 'saved the book’s name, colours and paper'); };
      if (why && why.then) { err.textContent = '…'; why.then((w) => { if (w) { err.textContent = w; inp.focus(); } else { m.remove(); done(); } }); return false; }   // (online: the hearth answers in a moment)
      if (why) { err.textContent = why; inp.focus(); return false; }
      done(); return true;
    }]]);
    m.onCancel = putBack;
    if (!phoneNow() && !cur0.light) setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  function aboutDialog() {   // the book's own few words (or, without any, what it is)
    if (opts.showAbout) { closePop(); opts.showAbout(); return; }   // (the book's own little window)
    const b = opts.bookAbout ? opts.bookAbout() : { title: 'scorsby’s composition', about: "scorsby's composition book. it's yours to finish." };
    const w = el('div', 'bookdlg'), t = el('p', 'babt'), d = el('p', 'babd'), a = el('a', 'babl', 'scorsby.us ↗');
    t.textContent = b.title; d.textContent = b.about; a.href = 'https://www.scorsby.us'; a.target = '_blank'; a.rel = 'noopener';
    const f = el('p', 'babf'); f.textContent = '\u2026'; w.append(t, d, f, a);
    if (opts.bookFacts) opts.bookFacts().then(x => { f.textContent = x.join('\n'); }, () => f.remove()); else f.remove();
    dialog('About this book', w, [['Close', () => true]]);
  }
  function openBookDialog() {
    if (opts.openShelf) { closePop(); opts.openShelf(); return; }
    if (!opts.books) return;
    const w = el('div', 'bookdlg'), sorter = el('div', 'bsort'), list = el('div', 'blist'); w.append(sorter, list);
    // sorted by the most recent edit, or by the most edits (remembered in this browser)
    let by = 'recent'; try { by = localStorage.getItem('composition-books-sort') || 'recent'; } catch (e) {}
    const when = (t) => { if (!t) return 'not drawn in yet'; const d = new Date(t), now = new Date(); const sameDay = d.toDateString() === now.toDateString();
      return (sameDay ? 'today' : d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })) + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
    const draw = () => {
      sorter.innerHTML = '<span>sort by</span>';
      for (const [k, label] of [['recent', 'most recent edit'], ['edits', 'most edits']]) {
        const b = el('button', by === k ? 'on' : '', label); b.addEventListener('click', () => { by = k; try { localStorage.setItem('composition-books-sort', k); } catch (e) {} draw(); }); sorter.appendChild(b);
      }
      list.innerHTML = '';
      const books = opts.books().slice().sort((a, b) => by === 'edits' ? (b.edits || 0) - (a.edits || 0) || (b.updated || '').localeCompare(a.updated || '') : (b.updated || '').localeCompare(a.updated || '') || (b.edits || 0) - (a.edits || 0));
      for (const b of books) {
        const row = el('div', 'brow' + (b.current ? ' on' : ''));
        const txt = el('div', 'btxt'), name = el('span', 'bname'), info = el('span', 'binfo');
        name.textContent = b.title; const n = b.edits || 0;
        info.textContent = `${n.toLocaleString()} ${n === 1 ? 'edit' : 'edits'} · ${when(b.updated)}`; info.title = b.updated ? new Date(b.updated).toLocaleString() : '';
        txt.append(name, info); row.appendChild(txt);
        if (b.mine && !b.scorsby) {
          const del = el('button', 'bdel', '🗑'); del.title = 'Delete this book (you made it)';
          del.addEventListener('click', (e) => { e.stopPropagation(); ask('Delete Book', `Delete “${b.title}” and everything in it? This can’t be undone.`, 'Delete', () => { opts.onDeleteBook(b.id); draw(); }); });
          row.appendChild(del);
        }
        row.addEventListener('click', () => { if (b.current) { m.remove(); return; } settle(); saveNow(); opts.onOpenBook(b.id); });
        list.appendChild(row);
      }
    };
    draw();
    const m = dialog('Open Book', w, [['Close', () => true], ...(canMake() ? [['New Book…', () => { setTimeout(newBookDialog, 0); return true; }]] : [])]);
  }
  function pdfDialog() {
    const w = el('div', 'pdfopts');
    w.innerHTML = '<p><b>Layout</b><br><label><input type="radio" name="pl" value="pages" checked> one page per sheet (7.5 × 9.75 in)</label><br>'
      + '<label><input type="radio" name="pl" value="spreads"> spreads, two pages side by side</label></p>'
      + (HALF ? '<input type="radio" name="pq" value="std" checked hidden>' : '<p><b>Quality</b><br><label><input type="radio" name="pq" value="std" checked> standard (about 200 dpi, a smaller file)</label><br>'
      + '<label><input type="radio" name="pq" value="full"> full resolution (about 415 dpi, large)</label></p>')
      + '<p><label><input type="checkbox" name="pc" checked> with the front and back covers</label><br>'
      + '<label><input type="checkbox" name="pp" checked> notebook paper backgrounds (off: plain white)</label></p>';
    dialog('Export Book as PDF', w, [['Cancel', () => true], ['Export', () => {
      const v = (n) => w.querySelector(`input[name="${n}"]:checked`);
      exportPDF({ layout: v('pl').value, full: v('pq').value === 'full', covers: !!v('pc'), paper: !!v('pp') }); return true;
    }]]);
  }
  async function exportPDF(o) {
    if (!opts.onExportPDF) return;
    settle(); await saveNow();   // the spread on screen, as it is now
    setStatus('making the PDF…', 'busy');
    try {
      const name = await opts.onExportPDF(o, (i, n) => setStatus(`making the PDF… ${i} / ${n}`, 'busy'));
      setStatus('✓ saved ' + name, 'ok');
    } catch (e) { console.warn(e); setStatus('⚠ PDF export failed: ' + (e.message || e), 'warn'); }
  }
  function exportPNG() {
    dropSel(); const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    if (cur && cur.cover && opts.coverArt) { opts.coverArt(x, 0, 0, W, H, performance.now() / 1000); const o = document.createElement('canvas'); o.width = W; o.height = H; o.getContext('2d').putImageData(imgData, 0, 0); x.drawImage(o, 0, 0); }
    else x.putImageData(imgData, 0, 0);   // (with the paper off, the page is white under everything: never see-through)
    c.toBlob((b) => { const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = 'composition-book-spread.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }, 'image/png');
  }
  function onHide() { if (document.visibilityState === 'hidden' && dirty && !g && !txtEl && !(sel && sel.data)) saveNow(); }
  function teardown() {
    if (destroyed) return;
    document.body.classList.remove('book-open', 'book-reading');
    if (cur) histories.set(cur.key, { undoS, redoS });
    destroyed = true; cancelAnimationFrame(antsRaf); cancelAnimationFrame(deskRaf); clearInterval(sprayTimer); clearTimeout(saveTimer);
    window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onKeyUp, true); window.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', onHide);
    root.classList.add('closing'); setTimeout(() => root.remove(), 320); opts.onClose && opts.onClose(buf);
    setTimeout(() => { freeCanvas(buf); turnPool.forEach(freeCanvas); }, 1500);   // (the notebook has its own copy by then)
  }

  /* ---------- pointer handling ---------- */
  function doSpray() {
    if (!g || g.type !== 'spray') return; const r = SPRAYR[lw], ds = Math.max(1, Math.round(K * 1.7)), n = Math.max(4, Math.round(r * r / (22 * ds * ds) * 3));
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.2832, d = Math.sqrt(Math.random()) * r, x = Math.round(g.p.fx + Math.cos(a) * d - ds / 2), y = Math.round(g.p.fy + Math.sin(a) * d - ds / 2);
      if (!patAt(x, y)) continue;
      for (let j = 0; j < ds; j++) for (let i = 0; i < ds; i++) if (ds < 3 || !((i === 0 || i === ds - 1) && (j === 0 || j === ds - 1))) set(x + i, y + j, fg);   // (rounded corners)
    }
    flush();
  }
  // a right-button stroke draws with the inside colour (as the paint bucket's right-click fills with it): the two trade places until it's done
  let rSwap = false;
  function unswap() { if (rSwap) { rSwap = false; const t = fg; fg = bg; bg = t; } }
  function startGesture(e, p) {
    const shift = e.shiftKey; if (e.pointerType) ptrKind = e.pointerType;
    if (tool === 'hand' || spaceDown || e.button === 1) { g = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; view_c.classList.add('hand'); updateCursor(e); return; }
    if (tool === 'magnifier') { g = { type: 'zoom', a: p, sx: e.clientX, sy: e.clientY, out: e.altKey || e.button === 2, b: null }; return; }
    // the eyedropper (or Alt with a drawing tool): the colour you see there becomes the outside colour (right-click: the inside one)
    if (tool === 'eyedrop' || (e.altKey && (['pencil', 'brush', 'spray', 'fill', 'line'].includes(tool) || isShape(tool)))) { g = { type: 'pick', right: e.button === 2 }; pickTo(p, g.right); return; }
    { const L = curLayer(); if (L.locked || !shown(L)) { showToast(L.locked ? (OWNER ? `“${L.name}” is locked — unlock it in Layers to draw on it` : `“${L.name}” is locked by the book’s owner — pick another layer`) : `“${L.name}” is hidden — show it in Layers to draw on it`); return; } }
    if (tool === 'magic') {
      const hd = handleAt(e, p); if (hd) { g = startTransform(hd, e, p); return; }
      // inside what's selected: move it (Alt: a copy; Shift: in a straight line). elsewhere: select that patch (Shift: add it; Alt: that colour everywhere)
      const inside = sel && !sel.preview && hitSel(p) && (sel.tf || !sel.mask || sel.mask[(p.y - sel.y) * sel.w + (p.x - sel.x)]);
      if (inside) { if (!sel.data) liftSel(e.altKey); g = { type: 'move', lx: p.x, ly: p.y }; return; }
      if (e.pointerType === 'touch') { g = { type: 'selwait', p, sx: e.clientX, sy: e.clientY, magic: true }; return; }   // (a finger: what it does waits until it lifts, so a pinch never lets the selection go)
      if (sel && !sel.preview && !e.shiftKey && !e.altKey) { commitSel(); clearSel(); g = null; return; }   // (outside it: let go)
      magicSelect(p, e.shiftKey, e.altKey); g = null; return;
    }
    if (tool === 'lasso' || tool === 'marquee') {
      const hd = handleAt(e, p); if (hd) { g = startTransform(hd, e, p); return; }
      if (hitSel(p)) { if (!sel.data) liftSel(e.altKey); g = { type: 'move', lx: p.x, ly: p.y }; return; }
      if (e.pointerType === 'touch' && sel) { g = { type: 'selwait', p, sx: e.clientX, sy: e.clientY }; return; }   // (a finger outside the selection: it's let go once the finger moves or lifts; a second finger first makes it a pinch)
      commitSel(); sel = null;
      g = tool === 'marquee' ? { type: 'marq', a: p } : { type: 'lasso', pts: [[p.fx, p.fy]], bb: { x0: p.x, y0: p.y, x1: p.x, y1: p.y } }; return;
    }
    if (tool === 'stamp') {
      const hd = handleAt(e, p); if (hd) { g = startTransform(hd, e, p); return; }
      if (hitSel(p) && sel.data) { g = { type: 'move', lx: p.x, ly: p.y }; return; }
      const mine = myStampPick && myStamps.find(s => s.id === myStampPick);
      const up = (() => { let a = -view.r % (2 * Math.PI); if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; return Math.abs(a) < 0.005 ? 0 : a; })();   // (upright as you're looking at it, with the page turned)
      if (mine) {
        commitSel(); clearSel(); const o = atSize(mine), src = { w: o.w, h: o.h, data: o.data.slice(), mask: o.mask.slice() }, t = up ? transformPixels(src, 1, 1, up) : src;
        newFloat(Math.round(p.fx - t.w / 2), Math.round(p.fy - t.h / 2), t.w, t.h, up ? t.data : src.data, up ? t.mask : src.mask);
        if (up) sel.tf = { kind: 'pixels', src, bw: o.w, bh: o.h, scale: 1, sy: 1, ang: up };
        g = { type: 'move', lx: p.x, ly: p.y, placed: true }; return;
      }
      commitSel(); clearSel(); const b = stickerBitmap(stickerSel, stickerScale, up); if (!b) { showToast('stickers not loaded'); return; }
      newFloat(Math.round(p.fx - b.w / 2), Math.round(p.fy - b.h / 2), b.w, b.h, b.data, b.mask); const it = opts.stickers.items[stickerSel]; sel.tf = { kind: 'sticker', i: stickerSel, col: fg, fill: stickerFillC(), scale: stickerScale, sy: stickerScale, ang: up, bw: it.w * K, bh: it.h * K };
      g = { type: 'move', lx: p.x, ly: p.y, placed: true }; return;   // (placed: a second finger now means a pinch, and takes it back)
    }
    if (tool === 'text') { if (txtEl) { closeText(false); return; } if (hitSel(p) && sel.data) { g = { type: 'move', lx: p.x, ly: p.y }; return; } commitSel(); clearSel(); g = { type: 'textwait', p, sx: e.clientX, sy: e.clientY, moved: false }; return; }
    // (on a touch screen the fill waits for the finger to lift, so a second finger can make it a pinch / move instead)
    if (tool === 'fill' && gradOn && !e.shiftKey) { g = { type: 'gradfill', a: p, b: null, swap: e.button === 2 }; return; }   // (drag: where it goes from and to)
    if (tool === 'fill') { if (e.pointerType === 'touch') g = { type: 'fillwait', p }; else fillAt(p, e.button === 2, e.shiftKey); return; }
    commitSel(); clearSel(); beginEdit();
    if (e.button === 2 && tool !== 'eraser') { rSwap = true; const t = fg; fg = bg; bg = t; }
    // the pencil always draws your colour (MacPaint's drew white when started on ink, which looked like a surprise eraser)
    if (tool === 'pencil') { const v = fg; g = { type: 'pencil', v, last: p }; stampShape(lshape(), p.x, p.y, v); flush(); return; }
    if (tool === 'brush') {
      // the blank pattern with a white inside colour makes the brush rub out to the paper: say so rather than let it look like a different tool
      if (pats[patIdx].every(r => r === 0) && bg === WHITE) showToast('the brush has the blank pattern selected, so it rubs out to the paper');
      g = { type: 'brush', last: p, lock: shift ? { a: p, dir: null } : null, rd: 0, wr: p, wd: 0, wdir: null }; wobPh = [Math.random() * 6.2832, Math.random() * 6.2832, Math.random() * 6.2832]; rainFg = rainbowOn ? RAINBOW[0] : null; stampShape(brushShape(), p.x, p.y, 'pat'); flush(); return; }
    if (tool === 'eraser') { const sq = brushShape(); g = { type: 'eraser', last: p, sq, lock: shift ? { a: p, dir: null } : null, wr: p, wd: 0, wdir: null }; wobPh = [Math.random() * 6.2832, Math.random() * 6.2832, Math.random() * 6.2832]; stampShape(sq, p.x, p.y, blankV()); flush(); return; }   // same shape & size as the brush
    if (tool === 'spray') { g = { type: 'spray', p }; doSpray(); sprayTimer = setInterval(doSpray, 28); return; }
    if (tool === 'line' || isShape(tool)) { g = { type: 'shape', a: p }; wobPh = [Math.random() * 6.2832, Math.random() * 6.2832, Math.random() * 6.2832]; return; }   // (each line wobbles its own way)
  }
  // a wobbly hand (Goodies): the stroke is nudged to and fro across its way, by how far it has gone (none at its start)
  function wobbled(gg, p) {
    const dx = p.fx - gg.wr.fx, dy = p.fy - gg.wr.fy, l = Math.hypot(dx, dy); if (l < 0.5) return null;
    gg.wr = p; gg.wd += l;
    const ux = dx / l, uy = dy / l; if (!gg.wdir) gg.wdir = [ux, uy]; else { const a = gg.wdir[0] * 0.85 + ux * 0.15, b = gg.wdir[1] * 0.85 + uy * 0.15, n = Math.hypot(a, b) || 1; gg.wdir = [a / n, b / n]; }   // (the way it's going, smoothed)
    const sd = gg.wd, amp = [0, 2.2, 5][wobble] * K * Math.min(1, sd / (20 * K));
    const off = amp * (0.55 * Math.sin(6.2832 * sd / (60 * K) + wobPh[0]) + 0.3 * Math.sin(6.2832 * sd / (23 * K) + wobPh[1]) + 0.15 * Math.sin(6.2832 * sd / (9 * K) + wobPh[2]));
    const fx = p.fx - gg.wdir[1] * off, fy = p.fy + gg.wdir[0] * off;
    return { fx, fy, x: Math.round(fx), y: Math.round(fy) };
  }
  // a Shift stroke: still until it's gone a few pixels on screen, then held to that direction (back along it too)
  function lockedPoint(lk, p) {
    const dx = p.fx - lk.a.fx, dy = p.fy - lk.a.fy;
    if (!lk.dir) { const d = Math.hypot(dx, dy); if (d * view.z < 8) return null; lk.dir = [dx / d, dy / d]; }
    const t = dx * lk.dir[0] + dy * lk.dir[1], fx = lk.a.fx + t * lk.dir[0], fy = lk.a.fy + t * lk.dir[1];
    return { fx, fy, x: Math.round(fx), y: Math.round(fy) };
  }
  function riffleTo(rf, dx) {
    const last = spreadsNow, span = Math.max(220, sw() * 0.85);   // (from either end, one swipe across the screen reaches the other)
    const to = Math.max(0, Math.min(last, Math.round(rf.from - dx / span * last)));
    if (to === rf.to) return; rf.to = to;
    clearTimeout(rf.peek); if (opts.onPeekAt && to !== rf.from) rf.peek = setTimeout(() => opts.onPeekAt(to), 140);   // (resting on one a moment: get it ready)
    riffleEl.children[0].textContent = to === 0 ? 'cover' : to; riffleEl.children[1].textContent = to === 0 ? 'the front' : 'of ' + last;
    riffleEl.style.setProperty('--p', (last ? to / last * 100 : 0) + '%'); riffleEl.classList.add('on');
  }
  const riffleOff = () => riffleEl.classList.remove('on');
  let lastMark = null;   // where the last brush or eraser stroke ended (for Shift-click)
  function moveGesture(e, p) {
    if (!g) return;
    if (g.type === 'side') {   // a drag beside or below the page riffles through the book: left goes on, right goes back
      const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
      if (!g.moved && Math.hypot(dx, dy) > 10) { g.moved = true; if (Math.abs(dx) > Math.abs(dy) && numNow != null && spreadsNow > 0 && opts.onGoto) g.riffle = { from: numNow, to: null, x0: e.clientX }; }
      if (g.riffle) riffleTo(g.riffle, e.clientX - g.riffle.x0);
      return;
    }
    if (g.type === 'textwait') { if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 10) g.moved = true; return; }
    if (g.type === 'pan') { fitted = false; view.x = g.vx + e.clientX - g.sx; view.y = g.vy + e.clientY - g.sy; clampView(); needRender = true; kick(); return; }
    if (g.type === 'rot') {   // turning about the spread's centre, following the pointer round it (Shift: 15-degree steps)
      const r = view_c.getBoundingClientRect(), c = pivot(); let a = g.r0 + Math.atan2(e.clientY - r.top - c.y, e.clientX - r.left - c.x) - g.a0;
      if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
      const c2 = pivot(); rotateAt(a, c2.x, c2.y); return;
    }
    if (g.type === 'pick') { pickTo(p, g.right); return; }
    if (g.type === 'zoom') { if (g.b || Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 6) { g.b = p; needRender = true; kick(); } return; }
    if (g.type === 'pencil') { stampPath(lshape(), g.last.x, g.last.y, p.x, p.y, g.v, true); g.last = p; flush(); return; }
    if ((g.type === 'brush' || g.type === 'eraser') && g.lock) p = lockedPoint(g.lock, p); if (!p) return;
    if ((g.type === 'brush' || g.type === 'eraser') && wobble) { p = wobbled(g, p); if (!p) return; }
    if (g.type === 'brush') {
      if (rainbowOn) { g.rd += Math.hypot(p.x - g.last.x, p.y - g.last.y); rainFg = RAINBOW[Math.floor(g.rd / (16 * K)) % RAINBOW.length]; }   // (a new colour every so often along the stroke)
      stampPath(brushShape(), g.last.x, g.last.y, p.x, p.y, 'pat', true); g.last = p; flush(); return; }
    if (g.type === 'eraser') { stampPath(g.sq, g.last.x, g.last.y, p.x, p.y, blankV(), true); g.last = p; flush(); return; }
    if (g.type === 'spray') { g.p = p; return; }
    if (g.type === 'shape') { restoreEbb(); shapeDraw(tool, g.a, p, e.shiftKey); flush(); return; }
    if (g.type === 'tfscale') {   // the corner: bigger or smaller, keeping its shape; with Shift, stretched across and down on their own
      if (e.shiftKey && sel.tf.kind === 'sticker') { const k0 = sel.tf.scale; if (!srcOfTf()) return; g.s0 /= k0; g.sy0 /= k0; }   // (a sticker becomes plain pixels to stretch)
      const t = sel.tf, lim = t.kind === 'sticker' ? 3 : 20, cl = (v) => Math.max(0.03, Math.min(lim, v)), dx = p.fx - g.cx, dy = p.fy - g.cy;
      if (e.shiftKey) { const c = Math.cos(t.ang), n = Math.sin(t.ang); t.scale = cl(g.s0 * Math.abs(dx * c + dy * n) / Math.max(1, Math.abs(g.u0))); t.sy = cl(g.sy0 * Math.abs(-dx * n + dy * c) / Math.max(1, Math.abs(g.v0))); }
      else { const k = Math.hypot(dx, dy) / g.d0; t.scale = cl(g.s0 * k); t.sy = cl(g.sy0 * k); }
      queueRetransform(g.cx, g.cy); return;
    }
    if (g.type === 'tfrot') { let a = g.ang0 + Math.atan2(p.fy - g.cy, p.fx - g.cx) - g.a0; if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12); sel.tf.ang = a; queueRetransform(g.cx, g.cy); return; }
    if (g.type === 'gradfill') { let b = p; if (e.shiftKey) { const dx = p.fx - g.a.fx, dy = p.fy - g.a.fy, an = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), l = Math.hypot(dx, dy); b = { x: Math.round(g.a.x + Math.cos(an) * l), y: Math.round(g.a.y + Math.sin(an) * l) }; } g.b = b; needRender = true; kick(); return; }
    if (g.type === 'selwait') {   // the finger moved: now it's a new selection, from where it went down
      if (g.magic || Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 8) return;
      const a = g.p; commitSel(); sel = null;
      g = tool === 'marquee' ? { type: 'marq', a } : { type: 'lasso', pts: [[a.fx, a.fy]], bb: { x0: a.x, y0: a.y, x1: a.x, y1: a.y } };
    }
    if (g.type === 'move') {
      if (g.x0 === undefined) { g.x0 = sel.x; g.y0 = sel.y; g.px0 = g.lx; g.py0 = g.ly; }   // (where it and the pointer started)
      let tx = p.x - g.px0, ty = p.y - g.py0;
      if (e.shiftKey) {   // Shift: straight along whichever way it first went (across or up and down)
        if (!g.axis && Math.max(Math.abs(tx), Math.abs(ty)) >= 3) g.axis = Math.abs(tx) >= Math.abs(ty) ? 'x' : 'y';
        if (g.axis === 'x') ty = 0; else if (g.axis === 'y') tx = 0; else tx = ty = 0;
      } else g.axis = null;
      const nx = g.x0 + tx, ny = g.y0 + ty; if (nx === sel.x && ny === sel.y) return;
      if (sel.data && e.altKey && (e.ctrlKey || e.metaKey)) stampSel();   // (Ctrl+Alt / Option+Command: a copy left at every step, a trail, as in MacPaint)
      dirtyRect(sel.x, sel.y, sel.w, sel.h); sel.x = nx; sel.y = ny; g.lx = p.x; g.ly = p.y; dirtyRect(sel.x, sel.y, sel.w, sel.h); flush(); return; }
    if (g.type === 'marq') { const x0 = Math.min(g.a.x, p.x), y0 = Math.min(g.a.y, p.y); sel = { x: x0, y: y0, w: Math.abs(p.x - g.a.x) + 1, h: Math.abs(p.y - g.a.y) + 1, data: null, mask: null }; needRender = true; kick(); return; }
    if (g.type === 'lasso') {
      g.pts.push([p.fx, p.fy]); g.bb = bbAdd(g.bb, p.x, p.y);
      needRender = true; lassoPreview(g); kick(); return;
    }
  }
  // everything of one colour touching the pixel you click (or with Alt, that colour anywhere), on this layer or
  // (all layers) as you see the spread. Shift adds it to what's already selected.
  function magicSelect(p, add, everywhere) {
    if (p.x < 0 || p.y < 0 || p.x >= W || p.y >= H) return;
    if (sel && sel.data) commitSel();
    const src = fillAll ? flatten(basePx, null, baseMeta, upper) : px, target = src[p.y * W + p.x];
    const m = new Uint8Array(W * H); let x0 = W, y0 = H, x1 = -1, y1 = -1;
    const mark = (row, a, b, y) => { m.fill(1, row + a, row + b + 1); if (a < x0) x0 = a; if (b > x1) x1 = b; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    if (everywhere) {
      for (let y = 0; y < H; y++) { const row = y * W; for (let x = 0; x < W; x++) { if (src[row + x] !== target) continue; let e = x; while (e + 1 < W && src[row + e + 1] === target) e++; mark(row, x, e, y); x = e; } }
    } else {   // the bucket's scanline search, marking instead of painting
      let stack = new Int32Array(4096), sp = 0;
      const push = (x, y) => { if (sp + 2 > stack.length) { const n = new Int32Array(stack.length * 2); n.set(stack); stack = n; } stack[sp++] = x; stack[sp++] = y; };
      push(p.x, p.y);
      while (sp) {
        const y = stack[--sp], x = stack[--sp], row = y * W;
        if (m[row + x] || src[row + x] !== target) continue;
        let a = x; while (a > 0 && !m[row + a - 1] && src[row + a - 1] === target) a--;
        let b = x; while (b < W - 1 && !m[row + b + 1] && src[row + b + 1] === target) b++;
        mark(row, a, b, y);
        for (const ny of [y - 1, y + 1]) {
          if (ny < 0 || ny >= H) continue; const nr = ny * W; let inRun = false;
          for (let xx = a; xx <= b; xx++) { const ok = !m[nr + xx] && src[nr + xx] === target; if (ok && !inRun) { push(xx, ny); inRun = true; } else if (!ok) inRun = false; }
        }
      }
    }
    const old = add && sel && !sel.preview && !sel.tf ? sel : null;
    if (old) { x0 = Math.min(x0, old.x); y0 = Math.min(y0, old.y); x1 = Math.max(x1, old.x + old.w - 1); y1 = Math.max(y1, old.y + old.h - 1); }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W - 1, x1); y1 = Math.min(H - 1, y1);
    const w = x1 - x0 + 1, h = y1 - y0 + 1, mask = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) { const r0 = (y0 + j) * W + x0; for (let i = 0; i < w; i++) mask[j * w + i] = m[r0 + i]; }
    if (old) for (let j = 0; j < old.h; j++) for (let i = 0; i < old.w; i++) {
      const X = old.x + i - x0, Y = old.y + j - y0; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      if (!old.mask || old.mask[j * old.w + i]) mask[Y * w + X] = 1;
    }
    sel = { x: x0, y: y0, w, h, data: null, mask, magic: true }; needRender = true; kick();
  }
  // its marching ants follow the edge of what's selected: drawn into a little picture, at about one cell per screen pixel
  function magicEdges(f, phase) {
    const c0 = sel._edges; if (c0 && c0.f === f && c0.w === sel.w && c0.h === sel.h && c0.mask === sel.mask) return c0.c[phase];
    const w = sel.w, h = sel.h, mk = sel.mask, cw = Math.ceil(w / f), ch = Math.ceil(h / f), cell = new Uint8Array(cw * ch);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!mk[y * w + x]) continue;
      if (x && y && x < w - 1 && y < h - 1 && mk[y * w + x - 1] && mk[y * w + x + 1] && mk[(y - 1) * w + x] && mk[(y + 1) * w + x]) continue;
      cell[((y / f) | 0) * cw + ((x / f) | 0)] = 1;
    }
    const cs = [0, 1].map((ph) => {
      const c = document.createElement('canvas'); c.width = cw; c.height = ch; const x = c.getContext('2d'), id = x.createImageData(cw, ch), d = new Uint32Array(id.data.buffer);
      for (let i = 0; i < cell.length; i++) if (cell[i]) { const X = i % cw, Y = (i / cw) | 0; d[i] = ((((X + Y) >> 2) + ph) & 1) ? 0xff000000 : 0xffffffff; }
      x.putImageData(id, 0, 0); return c;
    });
    sel._edges = { f, w, h, mask: mk, c: cs }; return cs[phase];
  }
  function colourAt(x, y) {   // what you see at a pixel: the top shown layer with something there, or white paper
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    if (sel && sel.data && x >= sel.x && y >= sel.y && x < sel.x + sel.w && y < sel.y + sel.h) {   // (a floating selection is on top)
      const k = (y - sel.y) * sel.w + (x - sel.x), v = sel.data[k]; if ((!sel.mask || sel.mask[k]) && v !== CLEAR && (v || !curLayer().base)) return v;
    }
    const i = y * W + x, all = allLayers();
    for (let k = all.length - 1; k >= 0; k--) {
      const L = all[k]; if (!shown(L)) continue;
      if (L.base) { if (basePx[i]) return basePx[i]; } else if (L.px && L.px[i] !== CLEAR) return L.px[i];
    }
    return 0;
  }
  function pickTo(p, right) { let v = colourAt(p.x, p.y); if (v == null) return; if (v === 0) v = WHITE; if (v >= CARD) v = nearest(PR[v], PG[v], PB[v]); if (right) bg = v; else fg = v; syncUI(); }
  function lassoPreview(gg) { sel = { x: gg.bb.x0, y: gg.bb.y0, w: gg.bb.x1 - gg.bb.x0 + 1, h: gg.bb.y1 - gg.bb.y0 + 1, data: null, mask: null, preview: true }; }
  function endGesture(e, p) {
    if (!g) return; const gg = g; g = null; clearInterval(sprayTimer); rainFg = null;
    if (gg.type === 'side') { riffleOff(); if (gg.riffle) { if (gg.riffle.to != null && gg.riffle.to !== gg.riffle.from) opts.onGoto(gg.riffle.to); } else if (!gg.moved) opts.onNav(gg.dir); return; }
    if (gg.type === 'selwait') {   // a tap: outside the selection lets it go (magic select: or selects that patch)
      if (gg.magic) { if (sel && !sel.preview) { commitSel(); clearSel(); } else magicSelect(gg.p, false, false); }
      else { commitSel(); clearSel(); }
      return;
    }
    if (gg.type === 'textwait') { if (!gg.moved) openText(gg.p); return; }   // (a tap beside the spread: the page turns that way) view_c.classList.remove('hand'); view_c.classList.toggle('hand', tool === 'hand'); setTimeout(() => updateCursor(), 0);
    if (gg.type === 'zoom') { zoomGesture(gg, e); return; }
    if (gg.type === 'rot') { snapRot(); return; }
    if (gg.type === 'tfscale' || gg.type === 'tfrot') { flushRetransform(); needRender = true; kick(); return; }
    if (gg.type === 'fillwait') { fillAt(gg.p); return; }
    if (gg.type === 'gradfill') { fillAt(gg.a, gg.swap, false, { a: gg.a, b: gg.b }); return; }
    if (gg.type === 'brush' || gg.type === 'eraser') {
      // Shift-click (no drag): a straight line from where the last stroke on this layer ended
      const m = lastMark;
      if (gg.lock && !gg.lock.dir && m && m.key === cur.key && m.L === curLayer() && m.type === gg.type) {
        if (gg.type === 'brush') { if (rainbowOn) rainFg = RAINBOW[0]; stampPath(brushShape(), m.x, m.y, gg.last.x, gg.last.y, 'pat', true); rainFg = null; } else stampPath(gg.sq, m.x, m.y, gg.last.x, gg.last.y, blankV(), true);
      }
      lastMark = { x: gg.last.x, y: gg.last.y, key: cur.key, L: curLayer(), type: gg.type };
    }
    if (['pencil', 'brush', 'eraser', 'spray'].includes(gg.type)) { endEdit(); flush(); }
    else if (gg.type === 'shape') { restoreEbb(); shapeDraw(tool, gg.a, p, e.shiftKey); endEdit(); flush(); }
    else if (gg.type === 'marq') { if (sel && sel.w < 3 && sel.h < 3) sel = null; needRender = true; }
    else if (gg.type === 'lasso') {
      sel = null; const bb = gg.bb, w = bb.x1 - bb.x0 + 1, h = bb.y1 - bb.y0 + 1;
      if (gg.pts.length < 4 || w < 3 || h < 3) { needRender = true; return; }
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = '#000'; x.beginPath(); gg.pts.forEach((q, i) => i ? x.lineTo(q[0] - bb.x0, q[1] - bb.y0) : x.moveTo(q[0] - bb.x0, q[1] - bb.y0)); x.closePath(); x.fill();
      const id = x.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h); let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { if (id[(j * w + i) * 4 + 3] > 127) { const X = bb.x0 + i, Y = bb.y0 + j; if (X >= 0 && Y >= 0 && X < W && Y < H && isInk(px[Y * W + X])) { m[j * w + i] = 1; if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; } } }
      if (x1 < 0) { showToast('lasso found no ink'); needRender = true; return; }
      const nw = x1 - x0 + 1, nh = y1 - y0 + 1, nm = new Uint8Array(nw * nh);
      for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) nm[j * nw + i] = m[(j + y0) * w + i + x0];
      sel = { x: bb.x0 + x0, y: bb.y0 + y0, w: nw, h: nh, data: null, mask: nm };
    }
    needRender = true; kick();
  }
  function abortGesture() {
    riffleOff(); unswap(); if (!g) return; clearInterval(sprayTimer); rainFg = null; const t = g.type; g = null;
    if (['pencil', 'brush', 'eraser', 'spray', 'shape'].includes(t)) { restoreEbb(); flush(); }
    if (wetStop() && opts.onWet) opts.onWet(null);
  }

  view_c.addEventListener('pointerdown', (e) => {
    if (pending) finishPending();
    e.preventDefault(); closeMenus(); openMenu = null; view_c.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    clearTimeout(lpTimer); lpTimer = 0;
    if (ptrs.size === 2) { if (g && g.type === 'flip' && turn && turn.mode === 'drag') turn = null; if (g && g.placed) cancelLift();   // (a sticker that first finger just put down: it was the start of a pinch, not a sticker)
      abortGesture(); g = null; const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2; g = { type: 'pinch', d, cx, cy, an: Math.atan2(b.y - a.y, b.x - a.x), d0: d, cx0: cx, cy0: cy, t0: performance.now(), moved: false, fingers: 2 }; return; }
    if (ptrs.size > 2) { if (g && g.type === 'pinch') g.fingers = Math.max(g.fingers, ptrs.size); return; }
    if (turn && turn.mode === 'auto') { turn = null; needRender = true; }   // a tap mid-turn finishes it
    if (e.button === 1) { g = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; view_c.classList.add('hand'); return; }
    if (rDown) { const r = view_c.getBoundingClientRect(), c = pivot(); g = { type: 'rot', a0: Math.atan2(e.clientY - r.top - c.y, e.clientX - r.left - c.x), r0: view.r }; return; }
    { const q = toImg(e);   // beside the spread (left or right of it), above or below it: a tap turns the page (left half: back, right half: on)
      const beside = q.fy >= 0 && q.fy < H && (q.fx < 0 || q.fx >= W), below = q.fy >= H, above = q.fy < 0;
      if (e.button === 0 && !spaceDown && (beside || below || above) && (reading ? !turn : !['hand', 'marquee', 'lasso', 'magic', 'magnifier'].includes(tool))) {
        g = { type: 'side', dir: q.fx < W / 2 ? -1 : 1, sx: e.clientX, sy: e.clientY, moved: false }; return;
      } }
    if (reading) { if (!turn) g = { type: 'flip', sx: e.clientX, sy: e.clientY, moved: false }; return; }
    startGesture(e, toImg(e));
    if (e.pointerType === 'touch' && (['brush', 'spray', 'fill', 'line'].includes(tool) || isShape(tool))) {   // held still: pick up the colour there
      lpAt = { x: e.clientX, y: e.clientY, p: toImg(e) };
      lpTimer = setTimeout(() => { lpTimer = 0; if (!g || g.type === 'pinch') return; abortGesture(); g = { type: 'pick', right: false }; pickTo(lpAt.p, false); showToast('picked up that colour'); }, 550);
    }
  });
  let lpTimer = 0, lpAt = null;
  // the turning cursor: an arrow curving round the corner it's at (drawn for the top left, turned for the others,
  // and with the selection and the view)
  const rotCursors = new Map();
  function scaleCursor() {   // a two-way arrow along the corner's diagonal
    const sb = selHandles(), deg = Math.round((((rotCorner % 2) * 90 + (sb ? sb.a : 0) * 180 / Math.PI + view.r * 180 / Math.PI) % 180 + 180) % 180 / 5) * 5;
    return cursorOf('scale', deg);
  }
  function rotCursor() {
    const sb = selHandles(), deg = Math.round(((rotCorner * 90 + (sb ? sb.a : 0) * 180 / Math.PI + view.r * 180 / Math.PI) % 360 + 360) % 360 / 5) * 5;
    let c = rotCursors.get(deg);
    if (!c) {
      c = cursorOf('turn', deg); rotCursors.set(deg, c);
    }
    return c;
  }
  view_c.addEventListener('pointermove', (e) => {
    const p = toImg(e); hover = p; if (e.pointerType) ptrKind = e.pointerType;
    if (opts.onCursor) opts.onCursor(p.fx, p.fy, reading ? 'read' : isShape(tool) ? 'shape' : tool);
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (lpTimer && lpAt && Math.hypot(e.clientX - lpAt.x, e.clientY - lpAt.y) > 8) { clearTimeout(lpTimer); lpTimer = 0; }
    if (g && g.type === 'pinch' && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, r = view_c.getBoundingClientRect();
      if (Math.abs(d - g.d0) > 14 || Math.hypot(cx - g.cx0, cy - g.cy0) > 14) g.moved = true;
      const an = Math.atan2(b.y - a.y, b.x - a.x); let da = an - g.an; da = Math.atan2(Math.sin(da), Math.cos(da));
      fitted = false; view.x += cx - g.cx; view.y += cy - g.cy; zoomAt(view.z * d / g.d, cx - r.left, cy - r.top); rotateAt(view.r + da, cx - r.left, cy - r.top); g.d = d; g.cx = cx; g.cy = cy; g.an = an; return;
    }
    if (g && g.type === 'flip') { flipMove(e); return; }
    lastMoveEv = e; altDown = e.altKey; shiftDown = e.shiftKey;
    if (g) { moveGesture(e, p); if (g && (g.type === 'pan' || g.type === 'move' || g.type === 'rot')) updateCursor(e); } else { needRender = true; kick(); updateCursor(e); }
  });
  const up = (e) => { ptrs.delete(e.pointerId); clearTimeout(lpTimer); lpTimer = 0;
    if (g && g.type === 'pinch') {
      if (ptrs.size < 2) {   // a quick tap with two fingers undoes, with three redoes (on the page, while drawing)
        const tap = !g.moved && performance.now() - g.t0 < 300 && !reading, n = g.fingers; g = null; snapRot();
        if (tap && e.pointerType === 'touch') { if (n >= 3) redo(); else undo(); showToast(n >= 3 ? 'redone' : 'undone'); }
      }
      return; }
 if (g && g.type === 'flip') { flipEnd(e); return; } endGesture(e, toImg(e)); unswap(); };
  function flipMove(e) {
    const dx = (e.clientX - g.sx) * Math.cos(view.r) + (e.clientY - g.sy) * Math.sin(view.r);   // along the page
    if (!g.moved && Math.abs(dx) > 8) {
      g.moved = true; const dir = dx < 0 ? 1 : -1;
      if (cur && (dir > 0 ? cur.hasNext : cur.hasPrev)) {
        // the page lifts the moment you pull it: blank paper on its far side until the next spread's picture is ready
        // (online that can take a moment), then the picture. never one made here and now: that held up the drag
        const blank = dir > 0 && cur.atEnd ? null : blankFor(turnScale());
        const tn = turn = { dir, a: smallCopy(buf), b: blank, blank: !!blank, mode: 'drag', p: 0 };
        Promise.resolve(opts.peek(dir)).then((sp) => {
          if (turn !== tn) return;
          if (!sp) { if (tn.blank) { tn.b = null; tn.blank = false; } return; }   // (no spread there: the last page closes the book)
          if (sp.preview) { tn.b = sp.preview; tn.blank = false; needRender = true; kick(); }
        });
      }
    }
    if (turn && turn.mode === 'drag') { turn.p = Math.max(0, Math.min(1, -turn.dir * dx / (Math.min(W * view.z / 2, sw() * 0.45) + 40))); needRender = true; kick(); }
  }
  function flipEnd(e) {
    const gg = g; g = null;
    if (!gg.moved) { opts.onNav(toImg(e).fx >= W / 2 ? 1 : -1); return; }
    if (!turn || turn.mode !== 'drag') return;
    if (!turn.b && turn.dir > 0 && turn.p > 0.3 && cur && cur.atEnd) { turn = null; needRender = true; kick(); opts.onNav(1); return; }   // (turning the last page: the book closes)
    const tn = turn, go = tn.b && tn.p > 0.3;
    Object.assign(tn, { mode: 'settle', from: tn.p, to: go ? 1 : 0, t0: performance.now(), dur: 380 * (go ? 1 - tn.p : tn.p) + 80 });
    if (go) tn.onDone = () => opts.onNav(tn.dir, true);
    kick();
  }
  view_c.addEventListener('pointerup', up); view_c.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); if (g && g.type === 'flip') { g = null; if (turn && turn.mode === 'drag') turn = null; needRender = true; kick(); return; } abortGesture(); });
  view_c.addEventListener('pointerleave', () => { hover = null; needRender = true; kick(); if (opts.onCursor) opts.onCursor(null); });
  let snapT = 0;
  view_c.addEventListener('wheel', (e) => { e.preventDefault(); const r = view_c.getBoundingClientRect();
    if (e.shiftKey && !(e.ctrlKey || e.metaKey)) { rotateAt(view.r + (e.deltaY || e.deltaX) * 0.003, e.clientX - r.left, e.clientY - r.top); clearTimeout(snapT); snapT = setTimeout(snapRot, 250); return; }
    if (e.ctrlKey || e.metaKey) { lastPinch = performance.now(); zoomAt(view.z * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top); } else { fitted = false; view.x -= e.deltaX; view.y -= e.deltaY; clampView(); needRender = true; kick(); } }, { passive: false });
  // Safari's own trackpad pinch and twist
  let gs = null, lastPinch = 0;
  view_c.addEventListener('gesturestart', (e) => { e.preventDefault(); gs = { z: view.z, r: view.r }; });
  view_c.addEventListener('gesturechange', (e) => {
    e.preventDefault(); if (!gs) return; const r = view_c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (performance.now() - lastPinch > 120) zoomAt(gs.z * e.scale, x, y);   // (unless the pinch is also arriving as ctrl+scroll)
    rotateAt(gs.r + e.rotation * Math.PI / 180, x, y);
  });
  view_c.addEventListener('gestureend', (e) => { e.preventDefault(); gs = null; snapRot(); });
  view_c.addEventListener('dblclick', () => {});
  view_c.addEventListener('contextmenu', (e) => { if (!reading) e.preventDefault(); });   // (drawing: the right button is the inside colour, so the browser's menu stays away)
  curPat.addEventListener('dblclick', () => patternDialog(patIdx));

  /* ---------- keyboard / paste ---------- */
  function onKey(e) {
    if (!reading && sizeKey(e)) { e.preventDefault(); stepSize(sizeKey(e)); return; }
    if (e.key === 'Shift') shiftDown = true;
    if (e.key === ' ' || e.key === 'Alt' || e.key === 'Shift' || e.key.toLowerCase() === 'r') setTimeout(refreshCursor, 0);
    if (destroyed) return; if (txtEl || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
    if (pending && !['ArrowRight', 'ArrowLeft', 'PageUp', 'PageDown', ' '].includes(e.key)) finishPending();
    if (root.querySelector('.modal')) { if (e.key === 'Escape') { const md = [...root.querySelectorAll('.modal')].pop(); if (md.onCancel) md.onCancel(); md.remove(); } return; }
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(); let used = true;
    if (k === 'escape' && g && g.riffle) { abortGesture(); e.preventDefault(); return; }
    if (e.key === 'Alt') { view_c.classList.add('out'); altDown = true; }
    if (k === 'r' && !mod) { rDown = true; view_c.classList.add('rot'); e.preventDefault(); return; }
    if ((k === '[' || k === ']') && !mod) { const c2 = pivot(); rotateAt(Math.round((view.r + (k === ']' ? 1 : -1) * Math.PI / 12) / (Math.PI / 12)) * (Math.PI / 12), c2.x, c2.y); e.preventDefault(); return; }
    if (k === 'e' && !mod) { setReading(!reading); e.preventDefault(); return; }
    if (reading) { // reading: just turning pages and zooming
      if (k === 'arrowright' || k === 'pagedown' || k === ' ') opts.onNav(1); else if (k === 'arrowleft' || k === 'pageup') opts.onNav(-1);
      else if (k === '=' || k === '+') zoomAt(view.z * 1.5, sw() / 2, sh() / 2); else if (k === '-') zoomAt(view.z / 1.5, sw() / 2, sh() / 2); else if (k === '0') fit();
      else used = false;
      if (used) e.preventDefault(); e.stopPropagation(); return;
    }
    if (mod && k === 'z') (e.shiftKey ? redo : undo)(); else if (mod && k === 'y') redo(); else if (mod && k === 'x') cutSel(); else if (mod && k === 'c') copySel();
    else if (mod && k === 'v') { if (clip) pasteClip(e.shiftKey); else used = false; }   // (with SHIFT: paste in place) else if (mod && k === 'a') selectAll(); else if (mod && e.shiftKey && k === 's') saveStamp(); else if (mod && k === 's') { settle(); saveNow(); }
    else if (k === 'escape') { if (sel) dropSel(); } else if (k === 'enter') { if (sel) dropSel(); }
    else if (k === 'delete' || k === 'backspace') clearSelPixels(); else if (k === ' ') { spaceDown = true; view_c.classList.add('hand'); }
    else if (k === 'f' && !mod) fatbits(hover); else if (k === '=' || k === '+') zoomAt(view.z * 1.5, sw() / 2, sh() / 2); else if (k === '-') zoomAt(view.z / 1.5, sw() / 2, sh() / 2);
    else if (k === '0') fit();
    else if (k === 'x' && !mod) { swapColors(); showToast(fg === 0 ? 'colours swapped: now drawing in white (X to swap back)' : 'colours swapped (X to swap back)'); }
    else if (!(sel && sel.data) && !mod && (k === 'arrowright' || k === 'pagedown' || k === 'arrowleft' || k === 'pageup')) { if (!e.repeat || !turn) opts.onNav(k === 'arrowright' || k === 'pagedown' ? 1 : -1); }
    else if (sel && sel.data && k.startsWith('arrow')) { const s = e.shiftKey ? 10 : 1; dirtyRect(sel.x, sel.y, sel.w, sel.h); sel.x += k === 'arrowright' ? s : k === 'arrowleft' ? -s : 0; sel.y += k === 'arrowdown' ? s : k === 'arrowup' ? -s : 0; dirtyRect(sel.x, sel.y, sel.w, sel.h); flush(); }
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); } else e.stopPropagation();
  }
  function onKeyUp(e) { if (e.key.toLowerCase() === 'r') { rDown = false; view_c.classList.remove('rot'); } if (e.key === ' ') { spaceDown = false; view_c.classList.toggle('hand', tool === 'hand'); } if (e.key === 'Alt') { view_c.classList.remove('out'); altDown = false; } if (e.key === 'Shift') shiftDown = false; refreshCursor(); }
  function onResize() { resizeView(); if (fitted) fit(false); else clampView(); }
  window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKeyUp, true); window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onHide); window.addEventListener('pagehide', onHide);

  /* ---------- go ---------- */
  syncUI(); resizeView(); fit();
  setStatus(opts.saveTarget === 'files' ? 'edits save into the page files' : '⚠ edits save in this browser only — run serve.py to save into the files', opts.saveTarget === 'files' ? '' : 'warn');
  setTimeout(() => { resizeView(); fit(); }, 60);
  /* ---------- butterflies: now and then, while you read, a little one comes and sits on the page. the longer you stay on a
     spread, the more come; they visit each other, and dance round each other when they meet. moving the book (a turn, a pan,
     a zoom, a touch) sends them all off. BUTTERFLIES = false: none. ?butterflies: all of it ten times as fast, to see them ---------- */
  const BUTTERFLIES = true, FLY_SHADOW = false;   // (FLY_SHADOW: a soft shadow under each, higher when it flies)
  (function butterflies() {
    let still = false; try { still = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    if (!BUTTERFLIES || still) return;
    const lots = /[?&]butterflies\b/.test(location.search), pace = lots ? 0.1 : 1, rr = (a, b) => a + Math.random() * (b - a), now = () => performance.now();
    const layer = el('div', 'flies'); stage.insertBefore(layer, view_c.nextSibling);
    const NS = 'http://www.w3.org/2000/svg', HUES = [3, 4, 5, 6, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 20];   // (the palette's colours, but not the darkest: the ink has to show)
    let patN = 0;
    function wingFill() {   // its colouring: a palette colour, one of the book's patterns (in black or a colour, on white), or plain white
      const r = Math.random(), hue = () => PALETTE[HUES[Math.floor(Math.random() * HUES.length)]];
      if (r < 0.1) return { fill: '#fff', defs: '' };
      if (r < 0.65) return { fill: hue(), defs: '' };
      for (let tries = 0; tries < 8; tries++) {
        const rows = pats[Math.floor(Math.random() * pats.length)], n = rows.length, C = 1.25; let on = 0, rects = '';   // (C: a cell, about a pixel and a quarter: big enough to see)
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (rows[y] & (1 << (n - 1 - x))) { on++; rects += `<rect x="${x * C}" y="${y * C}" width="${C + 0.01}" height="${C + 0.01}"/>`; }
        if (on < n * n * 0.1 || on > n * n * 0.7) continue;   // (nearly empty or nearly solid: another)
        const id = 'bfp' + (patN++), k = Math.random(), ink = k < 0.3 ? '#000' : hue(); let ground = k < 0.55 ? '#fff' : hue(); while (ground === ink) ground = hue();   // (black on white, a colour on white, or two colours)
        return { fill: `url(#${id})`, defs: `<defs><pattern id="${id}" patternUnits="userSpaceOnUse" width="${n * C}" height="${n * C}"><rect width="${n * C}" height="${n * C}" fill="${ground}"/><g fill="${ink}">${rects}</g></pattern></defs>` };
      }
      return { fill: hue(), defs: '' };
    }
    const flies = []; if (lots) window.__flies = flies;   // (to look at, with ?butterflies)
    let stay0 = now(), nextAt = now() + rr(25000, 45000) * pace, seen = null;
    const sig = () => `${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.z.toFixed(4)} ${view.r.toFixed(3)} ${cur && cur.key}`;
    const stayed = (t) => (t - stay0) / pace;   // (how long you've been on this spread, as it would be without ?butterflies)
    const room = (t) => Math.min(7, 1 + Math.floor(stayed(t) / 40000));   // (one at first; another for every 40 seconds you stay)
    function draw() {   // one butterfly, as scorsby draws them (spread 71): one bold wobbly outline a side, a bigger wing over a
      // smaller one with a notch between, a hollow narrow body poking out top and bottom, two thin antennae in a V. no two quite the same
      const j = (v, d = 0.5) => (v + rr(-d, d)).toFixed(2), { fill, defs } = wingFill();
      const wing = `M${j(-1, 0.2)} -3.2C${j(-3)} ${j(-7.6)} ${j(-9.6)} ${j(-7.4)} ${j(-9.5)} ${j(-3)}C${j(-9.4)} ${j(-0.8)} ${j(-6.6)} ${j(-0.4)} -5 ${j(-0.2, 0.3)}`
        + `C${j(-8.6)} ${j(0.8)} ${j(-8.4)} ${j(5.6)} ${j(-5.1)} ${j(5.7)}C${j(-3)} ${j(5.7)} ${j(-1.7)} ${j(4.1)} -1 2.8Z`;
      const size = Math.round(Math.max(20, Math.min(30, W * view.z * 0.022)) * rr(0.85, 1.15));   // (about the same share of the page on any screen; no two quite the same size)
      const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '-12 -12 24 24'); svg.setAttribute('width', size); svg.setAttribute('height', size);
      const ink = 'stroke="#05060a" stroke-linejoin="round" stroke-linecap="round"';
      svg.innerHTML = defs
        + `<path d="M-0.6 -4.2Q${j(-1.6, 0.4)} ${j(-7.4, 0.4)} ${j(-3.3, 0.5)} ${j(-9.7, 0.4)}M0.6 -4.2Q${j(1.6, 0.4)} ${j(-7.4, 0.4)} ${j(3.3, 0.5)} ${j(-9.7, 0.4)}" fill="none" ${ink} stroke-width="0.9"/>`   // (the antennae)
        + `<g fill="${fill}" ${ink} stroke-width="2.2"><g class="wl"><path d="${wing}"/></g><g class="wr" transform="scale(-1 1)"><path d="${wing}"/></g></g>`
        + `<ellipse cx="${j(0, 0.15)}" cy="0.7" rx="1.35" ry="${j(5.3, 0.3)}" fill="#fff" ${ink} stroke-width="1.9"/>`;   // (the body, over the wings)
      layer.appendChild(svg); return { svg, size, wl: svg.querySelector('.wl'), wr: svg.querySelector('.wr') };
    }
    const edgePoint = (near) => {   // somewhere just off the screen's edge (going: most often the nearer side)
      const w = stage.clientWidth, h = stage.clientHeight, m = 30;
      let side = Math.floor(Math.random() * 4); if (near && Math.random() < 0.7) { const d = [near.y, w - near.x, h - near.y, near.x]; side = d.indexOf(Math.min(...d)); }
      return side === 0 ? { x: rr(0, w), y: -m } : side === 1 ? { x: w + m, y: rr(0, h) } : side === 2 ? { x: rr(0, w), y: h + m } : { x: -m, y: rr(0, h) };
    };
    const onScreen = (q) => q.x > 40 && q.x < stage.clientWidth - 40 && q.y > 50 && q.y < stage.clientHeight - 60;
    const taken = (q) => flies.some(f => f.sp && Math.hypot(f.pos.x - q.x, f.pos.y - q.y) < 14);
    function spot(near) {   // a place on the page that shows on the screen: not on the fold, not off the edge (near: beside that one)
      for (let i = 0; i < 16; i++) {
        let ix, iy;
        if (near) { const a = rr(0, 6.283), d = rr(18, 34) / view.z; ix = near.ix + Math.cos(a) * d; iy = near.iy + Math.sin(a) * d; }
        else { let fx = rr(0.06, 0.94); if (Math.abs(fx - 0.5) < 0.05) continue; if (cur && cur.cover) fx = rr(0.56, 0.94); ix = fx * W; iy = rr(0.08, 0.92) * H; }
        if (ix < 0 || ix > W || iy < 0 || iy > H || Math.abs(ix / W - 0.5) < 0.03) continue;
        const q = img2scr(ix, iy); if (onScreen(q) && !taken(q)) return { ix, iy };
      }
      return null;
    }
    const path = (a, b, u, wig) => {   // a fluttering way from a to b (u: 0 to 1)
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, s = Math.sin(u * Math.PI);
      const sway = s * wig.a * Math.sin(u * Math.PI * 1.3 + wig.p) + s * Math.min(9, l / 8) * Math.sin(u * l / 26 + wig.p);
      return { x: a.x + dx * u + nx * sway, y: a.y + dy * u + ny * sway - s * Math.min(6, l / 12) * Math.abs(Math.sin(u * l / 40)) };
    };
    function goTo(f, t, sp, visit) {   // fly to a place on the page (and land there)
      const b = img2scr(sp.ix, sp.iy), l = Math.hypot(b.x - f.pos.x, b.y - f.pos.y);
      Object.assign(f, { st: 'in', t0: t, a: f.pos, b, sp, visit: visit || null, dur: Math.max(1400, Math.min(5200, l * 7 + rr(0, 900))), wig: { a: rr(-1, 1) * Math.min(90, l / 4), p: rr(0, 6) } });
    }
    function leave(f, t, quick) {   // off it goes, from wherever it is
      if (f.st === 'out') return;
      if (f.d && f.d.pair) for (const o of f.d.pair) if (o !== f && o.st === 'dance') o.d = null;
      Object.assign(f, { st: 'out', t0: t, a: f.pos, b: edgePoint(f.pos), sp: null, visit: null, d: null, dur: (quick ? rr(1500, 2300) : rr(2200, 3200)), wig: { a: rr(-60, 60), p: rr(0, 6) } });
    }
    function dance(f1, f2, t) {   // two meet: round and round each other, drifting up and away a little, for a few seconds
      const c = { x: (f1.pos.x + f2.pos.x) / 2, y: (f1.pos.y + f2.pos.y) / 2 }, d = { c, v: { x: rr(-22, 22), y: rr(-30, -8) }, t0: t, dur: rr(2600, 4400), ph: Math.atan2(f1.pos.y - c.y, f1.pos.x - c.x), r: rr(11, 18), spin: Math.random() < 0.5 ? -1 : 1, pair: [f1, f2] };
      for (const [f, side] of [[f1, 0], [f2, 1]]) Object.assign(f, { st: 'dance', d, side, sp: null, visit: null, t0: t, from: f.pos });
    }
    function arrive(t) {   // a new one: to an empty spot, or (sometimes) to visit one that's sitting
      const sitting = flies.filter(f => f.st === 'sit'), host = sitting.length && Math.random() < 0.45 ? sitting[Math.floor(Math.random() * sitting.length)] : null;
      const sp = host ? spot(host.sp) : spot(null); if (!sp) return;
      const f = { ...draw(), pos: edgePoint(null), head: 0, fold: t + rr(1500, 4000), calm: t + 3000 };
      flies.push(f); goTo(f, t, sp, host);
    }
    const show = (f, open, air) => {
      f.svg.style.transform = `translate(${(f.pos.x - f.size / 2).toFixed(1)}px,${(f.pos.y - f.size / 2).toFixed(1)}px) rotate(${f.head.toFixed(1)}deg)`;
      if (FLY_SHADOW) f.svg.style.filter = `drop-shadow(${air ? '2px 6px 2px' : '0 1px 0.6px'} rgba(0,0,0,${air ? 0.12 : 0.3}))`;
      const k = Math.max(0.12, open).toFixed(2); f.wl.setAttribute('transform', `scale(${k} 1)`); f.wr.setAttribute('transform', `scale(${-k} 1)`);
    };
    const moveTo = (f, q) => { if (Math.hypot(q.x - f.pos.x, q.y - f.pos.y) > 0.3) f.head = Math.atan2(q.y - f.pos.y, q.x - f.pos.x) * 180 / Math.PI + 90; f.pos = q; };
    const startle = (t) => { for (const f of flies) leave(f, t, true); stay0 = t; nextAt = t + rr(20000, 40000) * pace; };
    const step = (t) => {
      if (destroyed) { layer.remove(); return; }
      requestAnimationFrame(step);
      const s = sig(), calm = reading && !turn && !document.hidden && cur;
      if (s !== seen || !calm) { if (seen !== null && flies.some(f => f.st !== 'out')) startle(t); else if (s !== seen) stay0 = t; seen = s; }   // (the book moved)
      if (calm && t > nextAt) {
        if (flies.filter(f => f.st !== 'out').length < room(t)) arrive(t);
        nextAt = t + rr(50000, 130000) * pace / (1 + stayed(t) / 40000);   // (the longer you stay, the sooner the next)
      }
      if (hover) { const me = img2scr(hover.fx, hover.fy); for (const f of flies) if (f.st === 'sit' && Math.hypot(me.x - f.pos.x, me.y - f.pos.y) < 30) leave(f, t, true); }   // (your pointer coming near one: off it goes)
      if (remote.size) for (const f of flies) if (f.st === 'sit') for (const [, rc] of remote) {   // (someone else's cursor coming near: it flies off)
        const q = img2scr(rc.x, rc.y); if (Math.hypot(q.x - f.pos.x, q.y - f.pos.y) < 34) { leave(f, t, true); break; }
      }
      const flap = (f) => 0.2 + 0.8 * Math.abs(Math.cos(t / 55 + (f.side || 0)));
      for (const f of flies.slice()) {
        const u = Math.min(1, (t - f.t0) / f.dur);
        if (f.st === 'in') {
          moveTo(f, path(f.a, f.b, 1 - Math.pow(1 - u, 2.2), f.wig)); show(f, flap(f), true);
          if (u >= 1) {
            f.st = 'sit'; f.t0 = t; f.dur = rr(8000, 18000) * Math.max(pace, 0.4); f.head += rr(-25, 25);
            if (f.visit && f.visit.st === 'sit' && flies.includes(f.visit)) { f.dur = rr(900, 2200); f.meet = f.visit; }   // (a visit: a moment side by side, then they dance)
          }
        } else if (f.st === 'sit') {
          moveTo(f, img2scr(f.sp.ix, f.sp.iy));
          let open = 1; if (t > f.fold) { const k = (t - f.fold) / 700; if (k >= 1) f.fold = t + rr(1200, 3800); else open = 1 - 0.75 * Math.sin(k * Math.PI); }   // (now and then its wings close and open)
          show(f, open, false);
          if (u >= 1) {
            const m = f.meet; f.meet = null;
            if (m && m.st === 'sit' && flies.includes(m)) dance(f, m, t);
            else { const r = Math.random(), others = flies.filter(o => o !== f && o.st === 'sit');
              if (others.length && r < 0.35) { const o = others[Math.floor(Math.random() * others.length)], sp = spot(o.sp); if (sp) goTo(f, t, sp, o); else leave(f, t); }
              else if (r < 0.6) { const sp = spot(null); if (sp) goTo(f, t, sp); else leave(f, t); }
              else leave(f, t); }
          }
        } else if (f.st === 'dance') {
          const d = f.d;
          if (!d) { const sp = spot(null); if (sp) goTo(f, t, sp); else leave(f, t); continue; }
          const k = (t - d.t0) / d.dur, s2 = (t - d.t0) / 1000, ease = Math.min(1, k * 4);
          const c = { x: d.c.x + d.v.x * s2, y: d.c.y + d.v.y * s2 }, ang = d.ph + d.spin * s2 * 6.5 + f.side * Math.PI, r = d.r * (1 + 0.35 * Math.sin(s2 * 3.1 + f.side));
          const q = { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r * 0.75 }; moveTo(f, { x: f.from.x + (q.x - f.from.x) * ease, y: f.from.y + (q.y - f.from.y) * ease }); show(f, flap(f), true);
          if (k >= 1 && f.side === 0) for (const o of d.pair) { o.d = null; o.calm = t + 4000; if (Math.random() < 0.55) { const sp = spot(null); if (sp) { goTo(o, t, sp); continue; } } leave(o, t); }
        } else {
          moveTo(f, path(f.a, f.b, Math.pow(u, 1.6), f.wig)); show(f, flap(f), true);
          if (u >= 1) { f.svg.remove(); flies.splice(flies.indexOf(f), 1); }
        }
      }
      // two passing close in the air, now and then: they dance
      const air = flies.filter(f => (f.st === 'in' || f.st === 'out') && t > f.calm && (t - f.t0) > 500);
      for (let i = 0; i < air.length; i++) for (let k2 = i + 1; k2 < air.length; k2++) {
        const A = air[i], B = air[k2];
        if (A.st !== 'dance' && B.st !== 'dance' && Math.hypot(A.pos.x - B.pos.x, A.pos.y - B.pos.y) < 36) { if (Math.random() < 0.5) dance(A, B, t); else { A.calm = B.calm = t + 3000; } }
      }
    };
    requestAnimationFrame(step);
  })();

  const api = { setStickers: () => buildTray(), read: () => setReading(true), get reading() { return reading; }, load, saveNow, reveal, close: closeBook, get key() { return cur && cur.key; }, applyRemote, applyWet, clearWet,
    bookDialog: (k, arg) => { closePop(); if (k === 'sharePage') shareDialog(arg, 'this page'); else if (k === 'about') aboutDialog(); else if (k === 'new') newBookDialog(); else if (k === 'props') propsDialog(); else if (k === 'share') shareDialog(); else if (k === 'delete' && opts.onDeleteBook) ask('Delete Book', 'Delete this book and everything in it? This can’t be undone.', 'Delete', () => opts.onDeleteBook()); }, stackArrived, setStatus, setRemoteCursor, showToast, tell, get editing() { return !!g; } };
  // test / debug hook
  root.__paint = { owner: OWNER, get px() { return px; }, get layers() { return allLayers(); }, openLayers: () => openLayers(), setActive: (i) => setActive(i), addLayer: () => addLayer(), get active() { return active; }, get sel() { return sel; }, setTool, setPattern: (i) => { patIdx = i; syncUI(); }, setLw: (i) => { lw = i; syncUI(); }, setColor: (i) => { fg = i; syncUI(); },
    undo, redo, get view() { return view; }, fatbits, toImg, get undoDepth() { return undoS.length; }, get dirty() { return dirty; }, get key() { return cur && cur.key; }, get turn() { return turn && { dir: turn.dir, p: turn.p, mode: turn.mode, ready: !!turn.b }; }, get reading() { return reading; }, setReading, load, saveNow, close: closeBook };
  window.__paint = root.__paint;
  return api;
}

window.ScorsbyPaint = { open, WHITE, keyCaps, CORNER, SAME, marble, coverPicker, paperPicker, setPaperTint, get paperKey() { return paperOn ? 'p' + paperTint : ''; }, flatten, CLEAR, PALETTE, CARD, cardPage, cardShades, displayCanvas, previewCanvas, bwFrom, freeCanvas, minScale, pagesFromOverlay, readingRect, SIZE: { W, H, PW, half: HALF }, get paperOn() { return paperOn; }, paperPx: () => (paperOn ? paper() : null), paperAlways: () => paper(), PAL32 };
})();
