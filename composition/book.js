/* scorsby's composition book — the cover, the spreads, and where edits are kept.
 *
 * The book opens straight into ScorsbyPaint, which is both the reader and the editor.
 * Each spread is two full-resolution pages (2900x4060 each, see ScorsbyPaint.SIZE).
 *
 * Opened through serve.py, edits are written back into the page files themselves (pages/NNN.webp,
 * lossless; erased ink becomes white), a moment after you stop drawing. Until a page is safely
 * in its file the edit is also kept in this browser as an "overlay" diff, so nothing is lost if
 * the server isn't running. Spreads you add with + have no file and stay in the browser.
 *
 * Edits live behind a tiny Store interface. The default store is IndexedDB (this browser only).
 * To share edits between visitors, set window.COMPOSITION_STORE before this script runs with:
 *   { load(): Promise<{overlays:{[key]:Uint8Array}, added:[{key,after}]}>,
 *     saveOverlay(key, diff:Uint8Array|null): Promise, saveAdded(list): Promise }
 * diff is W*H bytes: 0 = untouched, 1 = black, 2 = white, 3+ = palette colour (value - 1).
 */
(function () {
'use strict';
const { W, H, PW, half: HALF } = ScorsbyPaint.SIZE;
const DIR = HALF ? 'pages_half' : 'pages';   // the public edition's pages (made by make_half.py)
// books of your own: blank pages and your title on the cover. (for now each lives in this browser; once the book is
// online they'll live there, shared.) the list of them is kept here too.
const MY_BOOKS = 'composition-my-books';
const myBooks = () => { try { return JSON.parse(localStorage.getItem(MY_BOOKS) || '[]'); } catch (e) { return []; } };
const saveMyBooks = (l) => { try { localStorage.setItem(MY_BOOKS, JSON.stringify(l)); } catch (e) {} };
// online (?online, or window.COMPOSITION_HEARTH set): the hearth keeps the books, everyone's drawing, and draws it live
const Q0 = new URLSearchParams(location.search);
const HEARTH = window.COMPOSITION_HEARTH || (Q0.has('online') ? (Q0.get('online') || `${location.protocol}//${location.hostname}:8787`) : '');
const ONLINE = !!HEARTH;
// the book at scorsby.us: the app from github, scorsby's pages (and everything drawn) from the hearth (COMPOSITION_FILES).
// while it's a preview, the word is traded at the hearth for a key, kept here and carried on every request (bk): no
// cookie of the hearth's reaches it from another site
const FILES = window.COMPOSITION_FILES || '';
const GATE = 'composition-gate', gateKey = () => { try { return localStorage.getItem(GATE) || ''; } catch (e) { return ''; } };
const gateQ = () => { const k = gateKey(); return k ? '&bk=' + encodeURIComponent(k) : ''; };
const withGate = (u) => { const k = gateKey(); return k ? u + (u.includes('?') ? '&' : '?') + 'bk=' + encodeURIComponent(k) : u; };
const filesFrom = (u) => FILES && typeof u === 'string' && u.startsWith(DIR + '/') ? FILES + u : u;   // (a page file: from the hearth)
const filesGet = (path) => FILES ? withGate(FILES + path) : './' + path;
let BOOK = ONLINE ? null : (() => { const id = Q0.get('book'); return id && myBooks().find(b => b.id === id) || null; })();
const NEW_SPREADS = 8, MAX_SPREADS = 66, SCORSBY_MAX_SPREADS = 999;   // a book starts with 8 spreads and can grow to 66 (scorsby's own, 999: in step with the hearth; anyone can add to it)
const maxSpreads = () => BOOK ? MAX_SPREADS : SCORSBY_MAX_SPREADS;
const VISITOR_SPREADS = false;   // (anyone adding a spread to scorsby's book, at its end: off for now; in step with the hearth)
const PAGE_UNLOCK = false;   // (the sam scorsby layer's lock opening for anyone: ready, off till samuel says, and the hearth's side deployed with it)
const openSpread = (key) => !BOOK && (/^n/.test(key) || /^b\d+$/.test(key));   // scorsby's new and blank spreads: the page there is anyone's to draw on, like its layers (in step with the hearth)
const lightProps = () => ONLINE && !BOOK && !OWNER;   // (scorsby's book, anyone: its cover's colours and its paper; its name and words stay samuel's)
// where the title sits on the cover: the sticker's writing band, as fractions of the cover (from make_blank_nametag.py)
const NAMETAG = { x: 0.3781, y: 0.3073, w: 0.4482, h: 0.1507 };
const TITLE_FONT = 'Caveat, cursive', TITLE_WEIGHT = 600, TITLE_INK = '#24307d';   // (fonts/Caveat.ttf: every book's name is written in it, scorsby's too)
// scorsby's book's own name, cover colours and paper (changed in Book Properties by its owner; kept in layers.json)
let MINE = { title: 'scorsby', colors: [1, 0], paper: 'white' };
const titleOf = () => BOOK ? BOOK.title : MINE.title;
const ABOUT_MAX = 400, cleanAbout = (t) => String(t || '').normalize('NFKC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, ABOUT_MAX);   // (< and > stay: it's only ever shown as text, and <3 is a heart)
const aboutOf = () => cleanAbout(BOOK ? BOOK.about : MINE.about);   // (a book's own few words, from whoever made it)
const aboutOr = () => aboutOf() || (BOOK ? 'a composition book, made on scorsby.us.' : 'scorsby’s composition book. it’s yours to finish.');
const defaultName = () => MINE.title === 'scorsby' ? 'scorsby’s composition' : MINE.title;   // (in the list of books)

let spreads = [];          // {key, kind:'base'|'new', left, right, overlay}
const FIRST = 1;   // spreads[0] is the cover; the book opens on spreads[1]
let startAt = FIRST;   // (a link to one page, ?p=12: the book opens there, by itself, once)
let idx = FIRST, paint = null, opening = false, navBusy = false, navWant = null;
let nbEl, deskEl, liftEl;

/* ---------------- store ---------------- */
// rle2 packs (value, run length) into one uint32: value * 2^22 + length. Old 'rle' saves (2-bit values) still load.
const RUN = 4194304;
function rleEncode(a) {
  const out = []; let i = 0; const n = a.length;
  while (i < n) { const v = a[i]; let j = i + 1; while (j < n && a[j] === v && j - i < RUN - 1) j++; out.push(v * RUN + (j - i)); i = j; }
  return Uint32Array.from(out);
}
function rleDecode(r, n, unit) {
  const a = new Uint8Array(n); let p = 0;
  for (let k = 0; k < r.length; k++) { const v = Math.floor(r[k] / unit), len = r[k] % unit; if (v) a.fill(v, p, p + len); p += len; }
  return a;
}
function memStore() {
  const o = {}; let added = [];
  const meta = {};
  return { async load() { return { overlays: o, added }; }, async saveOverlay(k, d) { if (d) o[k] = d; else delete o[k]; }, async saveAdded(l) { added = l; }, async saveMeta(n, v) { meta[n] = v; }, async loadMeta(n) { return meta[n]; } };
}
function idbStore() {
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => {
    const rq = indexedDB.open('scorsby-composition-' + PW + (BOOK ? '-' + BOOK.id : ''), 1);   // pages lined up with the paper (3124x4060): edits made on earlier page sizes don't line up, so they stay in the older stores
    rq.onupgradeneeded = () => { rq.result.createObjectStore('overlays'); rq.result.createObjectStore('meta'); };
    rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
  }));
  const tx = async (store, mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(store, mode); const r = fn(t.objectStore(store)); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  return {
    db,
    async load() {
      const d = await db(); const overlays = {};
      await new Promise((res, rej) => {
        const t = d.transaction('overlays', 'readonly'); const rq = t.objectStore('overlays').openCursor();
        rq.onsuccess = () => { const c = rq.result; if (c) { const v = c.value; overlays[c.key] = v.rle2 ? rleDecode(v.rle2, W * H, RUN) : rleDecode(v.rle, W * H, 1073741824); c.continue(); } };
        t.oncomplete = res; t.onerror = () => rej(t.error);
      });
      const added = (await tx('meta', 'readonly', s => s.get('added'))) || [];
      return { overlays, added };
    },
    async saveOverlay(k, diff) { if (diff) await tx('overlays', 'readwrite', s => s.put({ rle2: rleEncode(diff), t: Date.now() }, k)); else await tx('overlays', 'readwrite', s => s.delete(k)); },
    async saveAdded(l) { await tx('meta', 'readwrite', s => s.put(l, 'added')); },
    async saveMeta(name, v) { await tx('meta', 'readwrite', s => s.put(v, name)); },
    async loadMeta(name) { return tx('meta', 'readonly', s => s.get(name)); },
  };
}
let Store = window.COMPOSITION_STORE || window.INCOMPLETE_STORE || null;
async function initStore() {
  if (Store) return;
  if (ONLINE) { Store = memStore(); return; }   // (online, nothing is kept in this browser: the hearth has it)
  try { if (!window.indexedDB) throw 0; const s = idbStore(); await s.db(); Store = s; }
  catch (e) { console.warn('IndexedDB unavailable, edits will not persist', e); Store = memStore(); }
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
}

/* ---------------- spreads ---------------- */
const imgCache = new Map(), fileVer = new Map();
const loadImg = (url) => {
  if (!imgCache.has(url)) {
    const v = fileVer.get(url), f = filesFrom(url), far = f !== url, src = far ? withGate(v ? f + '?v=' + v : f) : v ? url + '?v=' + v : url;
    imgCache.set(url, new Promise((res, rej) => { const i = new Image(); i.decoding = 'async'; if (far) i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = src; }).catch((e) => { imgCache.delete(url); throw e; }));   // (from the hearth: read as its own, so the page can be drawn on)
  }
  return imgCache.get(url);
};

/* ---------------- saving into the page files (when served by serve.py) ---------------- */
let fileSaving = false;
async function detectFileSaving() {
  if (ONLINE) { fileSaving = false; return; }
  try { const r = await fetch('./__composition/ping', { cache: 'no-store' }); fileSaving = r.ok && (await r.json()).ok === true; }
  catch (e) { fileSaving = false; }
}
async function writePage(url, canvas) {
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));   // lossless; the server stores it as lossless webp
  const r = await fetch('./__composition/save?file=' + encodeURIComponent(url), { method: 'POST', body: blob });
  if (!r.ok) throw new Error('save ' + url + ': ' + r.status + ' ' + (await r.text()));
  fileVer.set(url, Date.now()); imgCache.delete(url);
}
const saving = new Map();   // key -> promise, so saves of one spread happen in order
const filesFor = (sp) => !!sp && (sp.kind === 'base' || (sp.kind === 'cover' && !BOOK));   // (a book you made lives in the browser)
// the heavy part of saving (packing the pages, writing them) waits until a page turn has finished animating;
// what's saved is already in hand, so turning back meanwhile shows it
const quietMoment = () => document.hidden ? Promise.resolve() : new Promise(r => setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 900 }) : r()), 620));
function saveSpread(key, diff, pages) {
  const prev = saving.get(key) || Promise.resolve();
  const job = prev.catch(() => {}).then(async () => {
    const sp = spreads.find(s => s.key === key); if (sp) { sp.overlay = diff; sp.ver = (sp.ver || 0) + 1; }
    await quietMoment();
    try { await Store.saveOverlay(key, diff); } catch (e) { console.warn('browser save failed', e); }   // safety copy first
    if (!fileSaving || !sp || sp.kind !== 'base') return { browser: true };
    if (!diff) return { files: [] };
    const [l, r] = pages(), files = [];
    if (l && sp.left) { await writePage(sp.left, l); files.push(sp.left); }
    if (r && sp.right) { await writePage(sp.right, r); files.push(sp.right); }
    sp.ver = (sp.ver || 0) + 1;
    if (sp.overlay === diff) { sp.overlay = null; try { await Store.saveOverlay(key, null); } catch (e) {} }   // it's in the files now
    return { files };
  });
  saving.set(key, job); return job;
}
// edits made while the book was served without serve.py live only in this browser; write them into the files
async function flushBrowserEdits() {
  for (const [k, px] of [...pendingLayers]) {
    const [key, id] = k.split('#L'), sp = spreads.find(s => s.key === key); if (!filesFor(sp)) continue;
    if (!sp.layers) applyLayerMeta(sp);
    const L = sp.layers.find(l => l.id === id); if (!L) continue;
    try { await saveLayer(key, L, px, () => [layerPage(px, 0), layerPage(px, 1)]); console.log('composition: wrote a browser-kept layer into', k); } catch (e) { console.warn('could not write layer', k, e); }
  }
  for (const sp of spreads) {
    if (sp.kind !== 'base' || !sp.overlay || (paint && paint.key === sp.key)) continue;
    try {
      const base = await composeBase(sp), ov = sp.overlay;
      const res = await saveSpread(sp.key, ov, () => ScorsbyPaint.pagesFromOverlay(base, ov));
      if (res && res.files && res.files.length) console.log('composition: wrote browser edits into', res.files.join(', '));
    } catch (e) { console.warn('could not write browser edits for', sp.key, e); }
  }
}
async function composeBase(sp) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  try {
    if (sp.left) x.drawImage(await loadImg(sp.left), 0, 0, PW, H);
    if (sp.right) x.drawImage(await loadImg(sp.right), PW, 0, PW, H);
  } catch (e) { console.warn('page failed', sp.key, sp.left, sp.right, (e && e.message) || (e && e.type) || e); }
  return c;
}

/* ---------------- unpacking pages ahead of time ---------------- */
// turning to a spread means decoding two big page images and reading every pixel. A worker does that
// off to the side for the spreads either side of the open one, so a turn only has to copy the result.
// It also makes a small picture of the ink (averaged, see-through where there's none) to lay over a
// small picture of the paper: that's what a page turn flips.
const WORKER_SRC = `
let EXACT = null;
onmessage = async (e) => {
  const { id, urls, W, H, PW, pal, s } = e.data;
  if (!EXACT) EXACT = new Map(pal.map((v, i) => [v, i]));
  try {
    const c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    for (const [u, ox] of urls) {
      if (!u) continue;
      const r = await fetch(u); if (!r.ok) throw new Error(u + ': ' + r.status);
      const bm = await createImageBitmap(await r.blob()); x.drawImage(bm, ox, 0, PW, H); bm.close();
    }
    const d = x.getImageData(0, 0, W, H).data, bw = new Uint8Array(W * H);
    for (let i = 0, o = 0, n = W * H; i < n; i++, o += 4) {   // same rule as pixelIndex in paint.js
      const r = d[o], g = d[o + 1], b = d[o + 2];
      if (r === 255 && g === 255 && b === 255) continue;
      if (r === 0 && g === 0 && b === 0) { bw[i] = 1; continue; }
      const k = EXACT.get((r << 16) | (g << 8) | b);
      bw[i] = k !== undefined ? k : (r * 0.3 + g * 0.59 + b * 0.11) < 165 ? 1 : 0;
    }
    const w = Math.ceil(W / s), h = Math.ceil(H / s), sum = new Uint32Array(w * h * 4), cb = new Uint32Array(W);
    for (let xx = 0; xx < W; xx++) cb[xx] = (xx / s) | 0;
    for (let y = 0, i = 0; y < H; y++) {
      const rb = ((y / s) | 0) * w;
      for (let xx = 0; xx < W; xx++, i++) { const v = bw[i]; if (!v) continue; const q = (rb + cb[xx]) * 4, col = pal[v]; sum[q] += col >> 16; sum[q + 1] += (col >> 8) & 255; sum[q + 2] += col & 255; sum[q + 3]++; }
    }
    const oc = new OffscreenCanvas(w, h), octx = oc.getContext('2d'), id2 = octx.createImageData(w, h), dd = id2.data;
    for (let by = 0; by < h; by++) for (let bx = 0; bx < w; bx++) {
      const q = (by * w + bx) * 4, n = sum[q + 3]; if (!n) continue;
      const area = (Math.min(H, by * s + s) - by * s) * (Math.min(W, bx * s + s) - bx * s);
      dd[q] = sum[q] / n; dd[q + 1] = sum[q + 1] / n; dd[q + 2] = sum[q + 2] / n; dd[q + 3] = Math.round(255 * n / area);
    }
    octx.putImageData(id2, 0, 0); const ink = oc.transferToImageBitmap();
    postMessage({ id, bw, ink, s }, [bw.buffer, ink]);
  } catch (err) { postMessage({ id, error: String((err && err.message) || err) }); }
};`;
let worker = null, wseq = 0;
const wjobs = new Map();
function getWorker() {
  if (worker === false) return null;
  if (!worker) {
    try {
      worker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' })));
      worker.onmessage = (e) => { const j = wjobs.get(e.data.id); if (!j) return; wjobs.delete(e.data.id); if (e.data.bw) j.res(e.data); else j.rej(new Error(e.data.error)); };
      worker.onerror = (e) => { console.warn('page worker failed, unpacking pages here instead', e.message); worker.terminate(); worker = false; for (const j of wjobs.values()) j.rej(new Error('worker')); wjobs.clear(); };
    } catch (e) { worker = false; return null; }
  }
  return worker;
}
const PAL_RGB = ScorsbyPaint.PALETTE.map(h => parseInt(h.slice(1), 16));
const fileUrl = (u) => { const v = fileVer.get(u), f = filesFrom(u), s = v ? f + '?v=' + v : f; return new URL(f !== u ? withGate(s) : s, location.href).href; };
const bwKey = (sp) => [sp.left, sp.right].map(u => u ? u + '@' + (fileVer.get(u) || 0) : '-').join('|') + '#' + cardSides(sp).map(Number).join('');
// the insides of the covers, grey card: scorsby's are scans (i0's left page, the last spread's right); in a book you
// made, the first spread's left page and the last spread's right are plain card (a new spread goes in before the last)
function cardSides(sp) {
  if (!sp || sp.kind === 'cover') return [false, false];
  if (!BOOK) return [sp.left === INSIDE.front, sp.right === INSIDE.back];
  const i = spreads.indexOf(sp), first = spreads.findIndex(s => s.kind !== 'cover');
  return [i === first, i === spreads.length - 1];
}
function withCard(sp, bw) {   // card sides get their recycled texture: wherever a scan is card grey, or all of a plain page
  const [l, r] = cardSides(sp); if (!l && !r) return bw;
  const tex = ScorsbyPaint.cardPage(), CARD = ScorsbyPaint.CARD;
  [[l, 0, sp.left], [r, PW, sp.right]].forEach(([on, ox, file]) => {
    if (!on) return;
    for (let y = 0; y < H; y++) { const o = y * W + ox, t = y * PW; for (let x = 0; x < PW; x++) if (file ? bw[o + x] === CARD : !bw[o + x]) bw[o + x] = tex[t + x]; }
  });
  return bw;
}
const previewScale = () => { const r = ScorsbyPaint.readingRect(innerWidth, innerHeight); return Math.max(ScorsbyPaint.minScale(), Math.floor(W / (r.w * (window.devicePixelRatio || 1)))); };
const letGo = (c) => setTimeout(() => ScorsbyPaint.freeCanvas(c), 2000);   // (a picture no longer kept: its memory goes, once any page turn showing it is done)
const unpacked = new Map();   // bwKey -> Promise<{bw: palette index per pixel, ink?: small ImageBitmap, s}> for the spreads around the open one
function unpack(sp) {
  const key = bwKey(sp); let p = unpacked.get(key);
  if (p) return p;
  if (sp.kind === 'cover' || (!sp.left && !sp.right)) p = Promise.resolve({ bw: withCard(sp, new Uint8Array(W * H)), blank: !cardSides(sp).some(Boolean) });   // a spread you added (or the cover)
  else {
    const w = getWorker();
    p = (w ? new Promise((res, rej) => {
      const id = ++wseq; wjobs.set(id, { res, rej });
      w.postMessage({ id, urls: [[sp.left && fileUrl(sp.left), 0], [sp.right && fileUrl(sp.right), PW]], W, H, PW, pal: PAL_RGB, s: previewScale() });
    }) : Promise.reject(new Error('no worker'))).catch(async () => { const c = await composeBase(sp), bw = ScorsbyPaint.bwFrom(c); ScorsbyPaint.freeCanvas(c); return { bw }; }).then((u) => { withCard(sp, u.bw); return u; });
  }
  unpacked.set(key, p); p.catch(() => unpacked.delete(key));
  trimCaches();
  return p;
}
const bwFor = (sp) => !ONLINE ? unpack(sp).then(u => u.bw) : Promise.all([unpack(sp), snapFor(sp).catch(() => {})]).then(([u]) => {   // (online: the scan, with what's drawn on the page itself)
  if (!sp.pageEdits) return u.bw;
  if (!sp.bwMerged) { const b = u.bw.slice(), e = sp.pageEdits; for (let i = 0; i < b.length; i++) if (e[i] !== CLEAR) b[i] = e[i]; sp.bwMerged = b; }
  return sp.bwMerged;
});
// a small finished picture of a spread (paper and edits) for the page turn: the paper underneath, the worker's ink on top
let paperPic = null;
function paperFor(s) {
  const k = s + ScorsbyPaint.paperKey;
  if (!paperPic || paperPic.k !== k) paperPic = { k, c: ScorsbyPaint.previewCanvas(new Uint8Array(W * H), null, s) };   // made once
  return paperPic.c;
}
const pvCache = new Map();   // spread key -> {k, c}
const previewKey = (sp) => bwKey(sp) + '#' + (sp.ver || 0) + ScorsbyPaint.paperKey + previewScale();
function cachedPreview(sp) { const hit = pvCache.get(sp.key); return hit && hit.k === previewKey(sp) ? hit.c : null; }
async function makePreview(sp) {
  if (cachedPreview(sp)) return;
  const u = await unpack(sp), k = previewKey(sp), s = previewScale();
  let c;
  if (sp.kind === 'cover') {   // the cover, as it looks right now, with what's drawn on it
    c = document.createElement('canvas'); c.width = Math.ceil(W / s); c.height = Math.ceil(H / s);
    const x = c.getContext('2d'); coverArt(x, 0, 0, c.width, c.height, performance.now() / 1000);
    await layersFor(sp); for (const half of [0, 1]) { const ink = coverInkCanvas(sp, half, s); if (ink) x.drawImage(ink, half * c.width / 2, 0, c.width / 2, c.height); }
  } else if (!needsFlatten(sp) && !sp.overlay && !sp.pageEdits && (u.blank || (u.ink && u.s === s)) && !cardSides(sp).some(Boolean)) {   // (card sides: the full picture, texture and shadow and all, so nothing changes as the book opens. drawn on online, on the page itself: the full picture too, or the turn shows the scan as it first was)
    const pp = paperFor(s); c = document.createElement('canvas'); c.width = pp.width; c.height = pp.height;
    const x = c.getContext('2d'); x.drawImage(pp, 0, 0); if (u.ink) x.drawImage(u.ink, 0, 0);
  } else {   // layers, or edits not in the files yet: put together and made small in a worker, so a page turn never waits on it
    c = await previewOffThread(sp, s).catch(() => null);
    if (!c) c = needsFlatten(sp) ? ScorsbyPaint.previewCanvas(await flatFor(sp), null, s) : ScorsbyPaint.previewCanvas(u.bw, sp.overlay, s);
  }
  const old = pvCache.get(sp.key); if (old && old.c !== c) letGo(old.c);
  pvCache.set(sp.key, { k, c });
  trimCaches();
}
// the picture worker: the spread's page, edits and shown layers stacked (as flatten does), then each s x s block averaged
// onto the paper (as previewCanvas does), all away from the page so turning stays smooth
const PV_SRC = `let paper = null, paperK = '';
onmessage = (e) => {
  const m = e.data; if (m.paper !== undefined) { paper = m.paper; paperK = m.pk; }
  if (!m.id) return;
  try {
    const { W, H, s, pal, bw, overlay, layers, at, baseVisible } = m, P = m.pk ? paper : null, n = W * H, out = new Uint8Array(n);
    const lay = (a) => { for (let i = 0; i < n; i++) { const v = a[i]; if (v !== 255) out[i] = v; } };
    for (let k = 0; k < at; k++) lay(layers[k]);
    if (baseVisible) { if (overlay) for (let i = 0; i < n; i++) { const o = overlay[i], v = o ? (o === 1 ? 1 : o === 2 ? 0 : o - 1) : bw[i]; if (v && (v < m.card || !out[i])) out[i] = v; } else for (let i = 0; i < n; i++) { const v = bw[i]; if (v && (v < m.card || !out[i])) out[i] = v; } }   // (card is ground: what's drawn below shows on it)
    for (let k = at; k < layers.length; k++) lay(layers[k]);
    if (baseVisible && at < layers.length) for (let i = 0; i < n; i++) if (!out[i]) { const o = overlay ? overlay[i] : 0, v = o ? (o === 1 ? 1 : o === 2 ? 0 : o - 1) : bw[i]; if (v >= m.card) out[i] = v; }   // (paper-white on card: the card)
    const w = Math.ceil(W / s), h = Math.ceil(H / s), d = new Uint8ClampedArray(w * h * 4), acc = new Uint32Array(w * 3), qx = new Int32Array(W);
    for (let x = 0; x < W; x++) qx[x] = ((x / s) | 0) * 3;
    for (let by = 0; by < h; by++) {
      acc.fill(0); const ya = by * s, yb = Math.min(H, ya + s);
      for (let y = ya; y < yb; y++) for (let x = 0, i = y * W; x < W; x++, i++) { const v = out[i], col = P && !v ? P[i] : v >= m.card ? m.csh[(v - m.card) * W + x] : pal[v], q = qx[x]; acc[q] += col & 255; acc[q + 1] += (col >>> 8) & 255; acc[q + 2] += (col >>> 16) & 255; }
      for (let bx = 0; bx < w; bx++) { const c = (yb - ya) * (Math.min(W, bx * s + s) - bx * s), q = bx * 3, o = (by * w + bx) * 4; d[o] = acc[q] / c; d[o + 1] = acc[q + 1] / c; d[o + 2] = acc[q + 2] / c; d[o + 3] = 255; }
    }
    postMessage({ id: m.id, w, h, d }, [d.buffer]);
  } catch (err) { postMessage({ id: m.id, err: String(err) }); }
};`;
let pvWorker = null, pvSeq = 0, pvPaperK = null; const pvJobs = new Map();
function getPvWorker() {
  if (pvWorker !== null) return pvWorker;
  try {
    pvWorker = new Worker(URL.createObjectURL(new Blob([PV_SRC], { type: 'text/javascript' })));
    pvWorker.onmessage = (e) => { const j = pvJobs.get(e.data.id); pvJobs.delete(e.data.id); if (j) (e.data.err ? j.rej(new Error(e.data.err)) : j.res(e.data)); };
    pvWorker.onerror = () => { pvWorker = false; for (const j of pvJobs.values()) j.rej(new Error('picture worker')); pvJobs.clear(); };
  } catch (e) { pvWorker = false; }
  return pvWorker;
}
async function previewOffThread(sp, s) {
  const w = getPvWorker(); if (!w) throw new Error('no worker');
  const [bw, layers] = await Promise.all([bwFor(sp), layersFor(sp)]), ls = layers || [], meta = sp.baseMeta || { visible: true, at: 0 };
  const at = Math.max(0, Math.min(ls.length, meta.at || 0)), shown = (L) => L.visible && L.px;
  const below = ls.slice(0, at).filter(shown).map(L => L.px), above = ls.slice(at).filter(shown).map(L => L.px);
  const msg = { id: ++pvSeq, W, H, s, pal: ScorsbyPaint.PAL32, bw, overlay: sp.overlay || null, layers: below.concat(above), at: below.length, baseVisible: meta.visible !== false, pk: ScorsbyPaint.paperKey, card: ScorsbyPaint.CARD, csh: ScorsbyPaint.cardShades() };   // (the card, with the gutter's shadow)
  if (pvPaperK !== msg.pk) { msg.paper = ScorsbyPaint.paperPx(); pvPaperK = msg.pk; }   // (the paper goes over once, then stays there)
  const r = await new Promise((res, rej) => { pvJobs.set(msg.id, { res, rej }); w.postMessage(msg); });
  const c = document.createElement('canvas'); c.width = r.w; c.height = r.h; c.getContext('2d').putImageData(new ImageData(r.d, r.w, r.h), 0, 0);
  return c;
}
// spreads added or taken out at home: the files are renumbered, so the page list again, and everything kept of the old
// pages' pictures let go; the book stays open, on spread i
async function refreshFromFiles(i) {
  const list = await (await fetch(`./${DIR}/manifest.json`, { cache: 'no-store' })).json();
  try { const r = await fetch(`./${DIR}/keys.json`, { cache: 'no-store' }); SPREAD_KEYS = r.ok ? await r.json() : []; } catch (e) { SPREAD_KEYS = []; }
  imgCache.clear(); fileVer.clear(); unpacked.clear();
  for (const v of pvCache.values()) letGo(v.c); pvCache.clear();
  const cover = spreads.find(s => s.kind === 'cover'), fresh = notebookSpreads(list);
  fresh.forEach(applyLayerMeta);
  spreads.splice(0, spreads.length, ...(cover ? [cover] : []), ...fresh);
  await show(Math.max(FIRST, Math.min(spreads.length - 1, i)), 0);
}
function trimCaches() {   // (around where you are, and where you're going: a spread jumped to keeps what's just come in for it)
  const to = navWant !== null ? navWant : idx, near = [...new Set([idx - 1, idx, idx + 1, idx + 2, to - 1, to, to + 1, to + 2])].map(k => spreads[k]).filter(Boolean);
  const pk = spreads.find(s => s.key === peekKey); if (pk) near.push(pk);   // (and one being riffled to)
  const keepBw = new Set(near.map(bwKey)), keepPv = new Set(near.map(s => s.key));
  for (const k of [...unpacked.keys()]) if (unpacked.size > 4 && !keepBw.has(k)) unpacked.delete(k);
  for (const k of [...pvCache.keys()]) if (!keepPv.has(k)) { letGo(pvCache.get(k).c); pvCache.delete(k); }
  if (ONLINE) spreads.forEach((sp, k) => {   // (online: spreads further off let go of what's drawn on them; it comes again from the room when you're near)
    if (Math.abs(k - idx) <= 3 || Math.abs(k - to) <= 3 || !sp.snapP || (paint && paint.key === sp.key) || sp.key === peekKey) return;
    sp.snapP = null; sp.pageEdits = null; sp.bwMerged = null; sp.ver = (sp.ver || 0) + 1;
    for (const L of sp.layers || []) { L.px = null; L.committed = null; }
  });
}
// get the neighbours ready: unpacked in the worker, then (once the turn has finished animating) their small pictures
const afterTurn = () => new Promise(r => setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 1200 }) : r()), 650));
let prefetchGen = 0, peekKey = null;
// the spreads either side, kept up to date while you read: what someone drew there shows as the page turns, not after
const NEAR_FRESH = 15000;
function freshen(s) { return refreshSnap(s).then(() => { if (paint && !s.overlay) return makePreview(s); }).catch(() => {}); }
setInterval(() => {
  if (!ONLINE || !paint || document.visibilityState !== 'visible' || (paint.turn)) return;
  [spreads[idx + 1], spreads[idx - 1]].forEach(s => { if (s && s.kind !== 'cover' && s.snapAt && Date.now() - s.snapAt > 25000) freshen(s); });
}, 30000);
async function prefetch(i) {
  const gen = ++prefetchGen; trimCaches();
  const near = [i + 1, i - 1, i + 2].map(k => spreads[k]).filter(Boolean);
  // a picture from the worker's ink takes a moment, so make it as soon as the spread arrives;
  // spreads with edits still in the browser need the slower one, which waits until the turn has finished
  near.forEach(s => Promise.all([unpack(s), ONLINE ? snapFor(s) : null]).then(() => { if (!s.overlay && paint) return makePreview(s); }).catch(() => {}));   // (online: what's drawn there too, from its room)
  if (ONLINE) near.slice(0, 2).forEach(s => { if (s.snapAt && Date.now() - s.snapAt > NEAR_FRESH) freshen(s); });   // (and anything drawn there since we last asked)
  await afterTurn();
  for (const s of near.slice(0, 2)) { if (gen !== prefetchGen || !paint) return; if (s.overlay) try { await makePreview(s); } catch (e) {} }
}

async function persistAdded() {
  if (BOOK) { try { await Store.saveMeta('order', spreads.filter(s => s.kind !== 'cover').map(s => s.key)); } catch (e) { console.warn(e); } return; }
  const list = []; spreads.forEach((s, i) => { if (s.kind === 'new' && !s.fixed) list.push({ key: s.key, after: spreads[i - 1].key }); });
  try { await Store.saveAdded(list); } catch (e) { console.warn(e); }
}

/* ---------------- layers ---------------- */
// The book has one stack of layers, the same on every spread: their names, order, where the page sits among them,
// and which are hidden or locked (lock or hide a layer and it's locked or hidden on every page). Each spread has its
// own drawing on them, in pages/layers/: NNN-<id>.webp for each page (see-through where the layer is empty).
// layers.json holds the stack, and which spreads have drawing on which layers. Until a layer is safely in its
// files (or when served without serve.py) it's also kept in this browser, like edits to the page.
const CLEAR = ScorsbyPaint.CLEAR, EXACT_IDX = new Map(ScorsbyPaint.PALETTE.map((h, i) => [parseInt(h.slice(1), 16), i]));
let layerMeta = { t: 0, spreads: {} };
const usualStack = () => ({ base: { visible: true, locked: false, at: 1 }, layers: [{ id: 'l1', name: 'layer 1', visible: true, locked: false }, { id: 'l2', name: 'layer 2', visible: true, locked: false }] });
let STACK = usualStack();   // the book's stack: base (the page: visible, locked, at) and layers [{id, name, visible, locked}], bottom to top
// a spread's own layer: its name, visibility and lock are the book's (shared), its pixels its own
function bindLayer(L, d) {
  for (const k of ['name', 'visible', 'locked']) Object.defineProperty(L, k, { get: () => d[k], set: (v) => { d[k] = v; }, enumerable: true, configurable: true });
  L.d = d; return L;
}
const layerFor = (sp, d) => bindLayer({ id: d.id, drawn: !!(layerMeta.spreads[sp.key] && (layerMeta.spreads[sp.key].drawn || []).includes(d.id)), px: null }, d);
const pendingLayers = new Map();   // `${spreadKey}#L${id}` -> Uint8Array, kept in this browser
const layerUrl = (pageUrl, id) => pageUrl.replace(/^pages(_half)?\//, DIR + '/layers/').replace(/\.webp$/, `-${id}.webp`);
function applyLayerMeta(sp) {   // (layers nobody has drawn on cost nothing)
  sp.baseMeta = STACK.base; sp.layers = STACK.layers.map(d => layerFor(sp, d));
}
// the stack changed on one spread (a layer added, deleted, moved, renamed, hidden or locked): every spread gets it
function spreadStack(from) {
  STACK.layers = from.layers.map(L => L.d || bindLayer(L, { id: L.id, name: L.name, visible: L.visible, locked: L.locked }).d);
  for (const sp of spreads) {
    sp.ver = (sp.ver || 0) + 1;   // (its pictures change if a layer was hidden or shown)
    if (sp === from || !sp.layers) continue;
    const mine = new Map(sp.layers.map(L => [L.id, L]));
    sp.layers.length = 0; sp.layers.push(...STACK.layers.map(d => mine.get(d.id) || layerFor(sp, d)));
  }
}
// layers.json from before the stack was the book's (a stack per spread): the stack most spreads had, and what's drawn where
function readLayerMeta(m) {
  if (m.stack && m.stack.layers) {
    const b = m.stack.base || {}, ls = m.stack.layers.slice(0, 6).map(l => ({ id: String(l.id), name: String(l.name || 'layer'), visible: l.visible !== false, locked: !!l.locked }));
    STACK = { base: { visible: b.visible !== false, locked: !!b.locked, at: Number.isInteger(b.at) ? Math.max(0, Math.min(ls.length, b.at)) : 1 }, layers: ls };
    return m;
  }
  const votes = new Map(), drawn = {};
  for (const [key, e] of Object.entries(m.spreads || {})) {
    if (!e || !Array.isArray(e.layers)) continue;
    const st = { base: { visible: !e.base || e.base.visible !== false, locked: !!(e.base && e.base.locked), at: e.base && Number.isInteger(e.base.at) ? e.base.at : 0 }, layers: e.layers.map(l => ({ id: String(l.id), name: String(l.name || 'layer'), visible: l.visible !== false, locked: !!l.locked })) };
    const k = JSON.stringify(st); votes.set(k, (votes.get(k) || 0) + 1);
    const d = e.layers.filter(l => l.drawn).map(l => String(l.id)); if (d.length) drawn[key] = { drawn: d };
  }
  const best = [...votes].sort((a, b) => b[1] - a[1])[0];
  STACK = best ? JSON.parse(best[0]) : usualStack();
  // (every layer anyone drew on stays in the stack)
  for (const e of Object.values(m.spreads || {})) for (const l of (e && e.layers) || []) if (l.drawn && !STACK.layers.some(x => x.id === String(l.id)) && STACK.layers.length < 6) STACK.layers.push({ id: String(l.id), name: String(l.name || 'layer'), visible: l.visible !== false, locked: !!l.locked });
  return { t: m.t || 0, spreads: drawn };
}
async function loadLayerMeta() {
  if (ONLINE) return;   // (online, each room says the book's stack)
  let fileM = null, idbM = null;
  try { const r = await fetch(`./${DIR}/layers/layers.json`, { cache: 'no-store' }); if (r.ok) fileM = await r.json(); } catch (e) {}
  try { if (Store.loadMeta) idbM = await Store.loadMeta('layers'); } catch (e) {}
  const pick = fileSaving && fileM && fileM.spreads ? fileM : [fileM, idbM].filter(m => m && m.spreads).sort((a, b) => (b.t || 0) - (a.t || 0))[0];   // (with serve.py, the file is the book: this browser's copy is only for when it isn't)
  if (pick) layerMeta = readLayerMeta(pick);
  const bk = pick && pick.book;
  if (!BOOK && bk) { MINE = { title: cleanTitle(bk.title || '') || 'scorsby', colors: cleanColors(bk.colors), paper: cleanPaper(bk.paper), about: cleanAbout(bk.about) }; ScorsbyPaint.setPaperTint(MINE.paper); }
}
const hasPx = (sp, L) => !!(L.px || L.drawn || pendingLayers.has(sp.key + '#L' + L.id));
const needsFlatten = (sp) => { if (!sp.layers) applyLayerMeta(sp); return sp.baseMeta.visible === false || sp.layers.some(L => L.visible && hasPx(sp, L)); };
async function decodeLayerHalf(url, out, x0) {   // one page of a layer into the spread's array (a missing file is an empty layer)
  let im; try { im = await loadImg(url); } catch (e) { return; }
  const c = document.createElement('canvas'); c.width = PW; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, PW, H);
  const d = x.getImageData(0, 0, PW, H).data;
  for (let y = 0; y < H; y++) for (let xx = 0, o = y * PW * 4, i = y * W + x0; xx < PW; xx++, o += 4, i++) {
    if (d[o + 3] < 128) continue;
    const e = EXACT_IDX.get((d[o] << 16) | (d[o + 1] << 8) | d[o + 2]);
    out[i] = e !== undefined ? e : (d[o] * 0.3 + d[o + 1] * 0.59 + d[o + 2] * 0.11) < 165 ? 1 : 0;
  }
}
function layersFor(sp) {   // the spread's layers, with their pixels (loaded once)
  if (ONLINE) return snapFor(sp);
  if (!sp.layers) applyLayerMeta(sp);
  if (!sp.layersReady) sp.layersReady = (async () => {
    for (const L of sp.layers) {
      if (L.px) continue;
      const pend = pendingLayers.get(sp.key + '#L' + L.id); if (pend) { L.px = pend; continue; }
      if (!L.drawn) continue;   // never drawn on: no files, no pixels yet
      const a = new Uint8Array(W * H).fill(CLEAR);
      if (filesFor(sp)) { if (sp.left) await decodeLayerHalf(layerUrl(sp.left, L.id), a, 0); if (sp.right) await decodeLayerHalf(layerUrl(sp.right, L.id), a, PW); }
      L.px = a;
    }
    return sp.layers;
  })();
  return sp.layersReady;
}
// the spread as it looks (page, edits, shown layers): a palette index per pixel
async function flatFor(sp) {
  const bw = await bwFor(sp);
  if (!needsFlatten(sp)) return sp.overlay ? ScorsbyPaint.flatten(bw, sp.overlay, null, []) : bw;
  return ScorsbyPaint.flatten(bw, sp.overlay, sp.baseMeta, await layersFor(sp));
}
function layerPage(src, half) {   // one page of a layer as a see-through canvas (for its file)
  const c = document.createElement('canvas'); c.width = PW; c.height = H;
  const x = c.getContext('2d'), id = x.createImageData(PW, H), d = id.data, x0 = half * PW;
  for (let y = 0; y < H; y++) for (let xx = 0, i = y * W + x0, o = y * PW * 4; xx < PW; xx++, i++, o += 4) { const v = src[i]; if (v === CLEAR) continue; const n = PAL_RGB[v]; d[o] = n >> 16; d[o + 1] = (n >> 8) & 255; d[o + 2] = n & 255; d[o + 3] = 255; }
  x.putImageData(id, 0, 0); return c;
}
function saveLayer(key, L, snap, pages) {
  const k = key + '#L' + L.id, prev = saving.get(k) || Promise.resolve();
  const job = prev.catch(() => {}).then(async () => {
    const sp = spreads.find(s => s.key === key); if (!sp) return {};
    sp.ver = (sp.ver || 0) + 1; pendingLayers.set(k, snap);
    if (sp.kind === 'cover') paintCoverInk();   // (the closed book's cover shows it too)
    await quietMoment();
    try { await Store.saveOverlay(k, snap); } catch (e) { console.warn('browser save failed', e); }   // safety copy first
    if (!fileSaving || !filesFor(sp) || !sp.layers.includes(L)) return { browser: true };
    const [l, r] = pages(), files = [];
    if (sp.left) { const u = layerUrl(sp.left, L.id); await writePage(u, l); files.push(u); }
    if (sp.right) { const u = layerUrl(sp.right, L.id); await writePage(u, r); files.push(u); }
    L.drawn = true; await saveLayerMetaNow();
    if (pendingLayers.get(k) === snap) { pendingLayers.delete(k); try { await Store.saveOverlay(k, null); } catch (e) {} }   // it's in its files now
    return { files };
  });
  saving.set(k, job); return job;
}
let metaTimer = 0;
function layersMetaChanged(key) {
  const sp = spreads.find(s => s.key === key); if (sp && sp.layers) spreadStack(sp);
  if (ONLINE) { liveSendMeta(); return; }   // (the room keeps it, and tells every spread)
  clearTimeout(metaTimer); metaTimer = setTimeout(() => saveLayerMetaNow().catch(e => console.warn('layers save failed', e)), 250);
}
async function saveLayerMetaNow() {
  clearTimeout(metaTimer);
  // the book's stack, and for each spread the layers that have drawing on them ("spreads" stays a map, for serve.py)
  const b = STACK.base, out = { t: Date.now(), v: 2, ...(BOOK ? {} : { book: MINE }), stack: { base: { visible: b.visible !== false, locked: !!b.locked, at: b.at || 0 }, layers: STACK.layers.map(d => ({ id: d.id, name: d.name, visible: !!d.visible, locked: !!d.locked })) }, spreads: {} };
  for (const sp of spreads) {
    if (!sp.layers) { if (layerMeta.spreads[sp.key]) out.spreads[sp.key] = layerMeta.spreads[sp.key]; continue; }
    const d = sp.layers.filter(L => L.drawn).map(L => L.id); if (d.length) out.spreads[sp.key] = { drawn: d };
  }
  layerMeta = out;
  try { if (Store.saveMeta) await Store.saveMeta('layers', out); } catch (e) {}
  if (fileSaving) {
    const r = await fetch('./__composition/save?file=' + encodeURIComponent(DIR + '/layers/layers.json'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(out, null, 1) });
    if (!r.ok) throw new Error('layers.json: ' + r.status);
  }
}
async function deleteLayer(key, L) {   // it's the book's layer: it goes from every spread, with whatever's drawn on it
  if (ONLINE) return;   // (the new stack, sent to the room, takes it away there)
  for (const sp of spreads) {
    const k = sp.key + '#L' + L.id, there = sp.layers ? sp.layers.find(x => x.id === L.id) : null, e = layerMeta.spreads[sp.key];
    const drawn = (there && (there.px || there.drawn)) || pendingLayers.has(k) || !!(e && (e.drawn || []).includes(L.id)) || sp.key === key;
    if (e && e.drawn) e.drawn = e.drawn.filter(x => x !== L.id);
    if (!drawn) continue;
    pendingLayers.delete(k); try { await Store.saveOverlay(k, null); } catch (er) {}
    if (fileSaving && filesFor(sp)) for (const u of [sp.left, sp.right]) if (u) {
      try { await fetch('./__composition/delete?file=' + encodeURIComponent(layerUrl(u, L.id)), { method: 'POST' }); } catch (er) {}
    }
  }
}

/* ---------------- your own books: the title on the cover, and the menu of books ---------------- */
// a title on the sticker: one, two or three lines, whichever lets the writing be biggest. long titles break between
// words where the lines come out most even. returns { lines, size } for the band's width w and height h.
function layoutTitle(measure, text, w, h) {
  const words = text.split(' ').filter(Boolean), best = { lines: [text], size: 0 };
  const width = (line, s) => measure(line, s);
  const tryLines = (lines) => {
    const n = lines.length; let size = n === 1 ? h * 0.62 : h * 0.86 / (n * 1.02);   // (several lines sit a little tighter)
    while (size > 6 && Math.max(...lines.map(l => width(l, size))) > w * 0.9) size *= 0.95;
    const ws = lines.map(l => width(l, 10)), spread = Math.max(...ws) - Math.min(...ws);   // how uneven the lines are
    // bigger writing wins; where it's about the same size, the most even lines
    if (size > best.size * 1.01 || (size >= best.size * 0.99 && spread < (best.spread ?? Infinity))) { best.lines = lines; best.size = size; best.spread = spread; }
  };
  tryLines([words.join(' ')]);
  for (let i = 1; i < words.length; i++) tryLines([words.slice(0, i).join(' '), words.slice(i).join(' ')]);
  for (let i = 1; i < words.length; i++) for (let j = i + 1; j < words.length; j++) tryLines([words.slice(0, i).join(' '), words.slice(i, j).join(' '), words.slice(j).join(' ')]);
  return best;
}
async function drawTitle(x, cw, ch, text) {   // onto a canvas of the whole cover (the PDF)
  try { await document.fonts.load(`${TITLE_WEIGHT} 40px Caveat`); } catch (e) {}
  const w = NAMETAG.w * cw, h = NAMETAG.h * ch, cx = (NAMETAG.x + NAMETAG.w / 2) * cw, cy = (NAMETAG.y + NAMETAG.h / 2) * ch;
  const { lines, size } = layoutTitle((l, s) => { x.font = `${TITLE_WEIGHT} ${s}px ${TITLE_FONT}`; return x.measureText(l).width; }, text, w, h);
  x.font = `${TITLE_WEIGHT} ${size}px ${TITLE_FONT}`; x.fillStyle = TITLE_INK; x.textAlign = 'center'; x.textBaseline = 'middle';
  const lh = size * 1.02; lines.forEach((l, k) => x.fillText(l, cx, cy + (k - (lines.length - 1) / 2) * lh + size * 0.06));
}
function showTitle() {
  document.body.classList.toggle('own', !!BOOK);
  const tag = document.getElementById('title-tag'); if (!tag) return;
  const t = titleOf(); if (BOOK) document.title = BOOK.title + ' · a composition book';
  const fit = () => {   // as big as the sticker allows, on as many lines (up to three) as that takes
    const w = tag.offsetWidth, h = tag.offsetHeight; if (!w) return;
    const m = document.createElement('canvas').getContext('2d');
    const { lines, size } = layoutTitle((l, s) => { m.font = `${TITLE_WEIGHT} ${s}px ${TITLE_FONT}`; return m.measureText(l).width; }, t, w, h);
    tag.replaceChildren(...lines.map((l) => { const d = document.createElement('div'); d.textContent = l; return d; }));
    tag.style.fontSize = size + 'px';
  };
  fit(); window.addEventListener('resize', fit);
  return document.fonts ? document.fonts.load(`${TITLE_WEIGHT} 40px Caveat`).then(fit, fit) : Promise.resolve();
}
// the books: scorsby's, and the ones made here. (once the book is online this asks the hearth for everyone's)
const bookUrl = (id) => { const q = new URLSearchParams(location.search); q.delete('p'); if (id) q.set('book', id); else q.delete('book'); q.delete('half'); if (!id && HALF && !BOOK) q.set('half', ''); const s = q.toString().replace(/=(&|$)/g, '$1'); return location.pathname + (s ? '?' + s : ''); };
// a link to give someone: never your keys, and (online) at the book's public address, window.COMPOSITION_SHARE (set by publish_book.py)
function shareLink(u) {
  const x = new URL(u, location.href);
  for (const k of ['mod', 'key', 'online', 'visitor']) x.searchParams.delete(k);
  if (ONLINE) x.searchParams.delete('half');
  const out = window.COMPOSITION_SHARE ? new URL(x.search + x.hash, window.COMPOSITION_SHARE) : x;
  return out.href.replace(/=(&|$)/g, '$1');
}
const STATS = 'composition-book-stats';   // book id ('scorsby' for scorsby's) -> { edits, updated }
const bookStats = () => { try { return JSON.parse(localStorage.getItem(STATS) || '{}'); } catch (e) { return {}; } };
let statsTimer = 0, statsPending = 0;
function countEdit() {   // one more edit in the open book (written down now and then, not on every stroke)
  statsPending++; clearTimeout(statsTimer);
  statsTimer = setTimeout(() => {
    const all = bookStats(), id = BOOK ? BOOK.id : 'scorsby', s = all[id] || { edits: 0 };
    s.edits = (s.edits || 0) + statsPending; s.updated = new Date().toISOString(); all[id] = s; statsPending = 0;
    try { localStorage.setItem(STATS, JSON.stringify(all)); } catch (e) {}
  }, 800);
}
function allBooks() {
  if (ONLINE) return onlineBooks.map(b => ({ id: b.id === 'scorsby' ? null : b.id, title: b.id === 'scorsby' ? defaultName() : b.title, scorsby: b.id === 'scorsby', mine: !!bookKeys()[b.id], current: (BOOK ? BOOK.id : 'scorsby') === b.id, edits: b.edits || 0, updated: b.updated || null }));
  const st = bookStats(), with_ = (b, id) => ({ ...b, edits: (st[id] || {}).edits || 0, updated: (st[id] || {}).updated || null });
  return [with_({ id: null, title: defaultName(), scorsby: true, current: !BOOK }, 'scorsby'), ...myBooks().map(b => with_({ id: b.id, title: b.title, mine: true, current: !!(BOOK && BOOK.id === b.id) }, b.id))];
}
const sameTitle = (t) => String(t).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase().replace(/[’']/g, "'");
function titleTaken(title, except) {   // no two books share a title (scorsby's included, whatever it's called)
  const t = sameTitle(title);
  if (except !== 'scorsby' && (t === 'scorsby' || t === "scorsby's book" || t === "scorsby's composition" || t === sameTitle(MINE.title))) return true;
  return myBooks().some(b => b.id !== except && sameTitle(b.title) === t);
}
const NCOL = ScorsbyPaint.PALETTE.length;
const cleanColors = (c) => Array.isArray(c) && c.length === 2 && c.every(v => Number.isInteger(v) && v >= 0 && v < ScorsbyPaint.CARD) ? c.slice() : [1, 0];
const coverColors = () => BOOK ? cleanColors(BOOK.colors) : cleanColors(MINE.colors);
const PAPERS = ['white', 'cream', 'blush', 'mint', 'sky', 'lilac', 'grey', 'kraft'], cleanPaper = (t) => PAPERS.includes(t) ? t : 'white';
const paperOf = () => cleanPaper(BOOK ? BOOK.paper : MINE.paper);
ScorsbyPaint.setPaperTint(paperOf());
const cleanTitle = (t) => String(t).normalize('NFKC').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
// Book Properties: a new name (still its own) and colours for your book
function setBookProps({ title, colors, paper, about, look }) {
  if (about === undefined) about = aboutOf();
  if (ONLINE) return hearthCall('/props', lightProps() ? { colors: cleanColors(colors), paper: cleanPaper(paper) } : { title: cleanTitle(title), colors: cleanColors(colors), paper: cleanPaper(paper), about: cleanAbout(about), ...(look === undefined ? {} : { look: !!look }) }).then((j) => {
    if (j.look !== undefined) LOOK = !!j.look;
    const v = { title: j.title, colors: cleanColors(j.colors), paper: cleanPaper(j.paper), about: cleanAbout(j.about) };
    if (BOOK) Object.assign(BOOK, v); else MINE = v;
    ScorsbyPaint.setPaperTint(v.paper); for (const sp of spreads) sp.ver = (sp.ver || 0) + 1;
    showTitle(); booksMenu(); return '';
  }, (e) => e.why || 'that didn’t work. try again in a moment.');
  title = cleanTitle(title);
  if (!/[\p{L}\p{N}]/u.test(title)) return 'give it a name first';
  if (titleTaken(title, BOOK ? BOOK.id : 'scorsby')) return 'there’s already a book called that. try another name.';
  if (!BOOK) {   // scorsby's book: written down with its layers
    MINE = { title, colors: cleanColors(colors), paper: cleanPaper(paper), about: cleanAbout(about) }; ScorsbyPaint.setPaperTint(MINE.paper);
    for (const sp of spreads) sp.ver = (sp.ver || 0) + 1;
    saveLayerMetaNow().catch((e) => console.warn('book properties save failed', e));
    showTitle(); booksMenu(); return;
  }
  BOOK.title = title; BOOK.colors = cleanColors(colors); BOOK.paper = cleanPaper(paper); BOOK.about = cleanAbout(about); ScorsbyPaint.setPaperTint(BOOK.paper);
  saveMyBooks(myBooks().map(b => b.id === BOOK.id ? { ...b, title, colors: BOOK.colors, paper: BOOK.paper, about: BOOK.about } : b));
  showTitle(); booksMenu();
}
function makeBook(title, colors, paper) {   // returns why not, if it can't be made
  if (ONLINE) return hearthCall('/new', { title: cleanTitle(title), colors: cleanColors(colors), paper: cleanPaper(paper) }).then((j) => {
    const k = bookKeys(); k[j.id] = j.key; try { localStorage.setItem(KEYS, JSON.stringify(k)); } catch (e) {}   // (this browser holds the key that makes you its owner)
    location.href = bookUrl(j.id); return '';
  }, (e) => e.why || 'that didn’t work. try again in a moment.');
  title = cleanTitle(title);
  if (!/[\p{L}\p{N}]/u.test(title)) return 'give it a name first';
  if (titleTaken(title)) return 'there’s already a book called that. try another name.';
  const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
  saveMyBooks([...myBooks(), { id, title, colors: cleanColors(colors), paper: cleanPaper(paper), made: new Date().toISOString() }]);
  location.href = bookUrl(id);
}
// a book with nothing in it, a day after it was made, is cleared away (not the one that's open)
const EMPTY_FOR = 24 * 60 * 60 * 1000;
async function sweepEmptyBooks() {
  if (ONLINE) return;   // (the hearth clears away its own empty books)
  for (const b of myBooks()) {
    if ((BOOK && BOOK.id === b.id) || !b.made || Date.now() - Date.parse(b.made) < EMPTY_FOR) continue;
    let n = -1;
    try {
      n = await new Promise((res) => {
        const rq = indexedDB.open('scorsby-composition-1562-' + b.id, 1); let fresh = false;
        rq.onupgradeneeded = () => { fresh = true; rq.result.createObjectStore('overlays'); rq.result.createObjectStore('meta'); };
        rq.onsuccess = () => {
          const d = rq.result; if (fresh) { d.close(); res(0); return; }
          try { const c = d.transaction('overlays', 'readonly').objectStore('overlays').count(); c.onsuccess = () => { d.close(); res(c.result); }; c.onerror = () => { d.close(); res(-1); }; } catch (e) { d.close(); res(-1); }
        };
        rq.onerror = () => res(-1);
      });
    } catch (e) {}
    if (n === 0) { console.log('composition: cleared away an empty book,', b.title); deleteBook(b.id); }
  }
}
function deleteBook(id) {   // only ones you made; everything in it goes (its pages, layers and drawings in this browser)
  if (ONLINE) { hearthCall('/delete', {}, id).then(() => { onlineBooks = onlineBooks.filter(b => b.id !== id); if (BOOK && BOOK.id === id) location.href = bookUrl(null); else booksMenu(); }, (e) => { if (paint) paint.showToast(e.why || 'couldn’t delete it just now'); }); return; }
  const b = myBooks().find(x => x.id === id); if (!b) return;
  saveMyBooks(myBooks().filter(x => x.id !== id));
  try { indexedDB.deleteDatabase('scorsby-composition-1562-' + id); indexedDB.deleteDatabase('scorsby-composition-3124-' + id); } catch (e) {}
  if (BOOK && BOOK.id === id) location.href = bookUrl(null);
}
const BUY_URL = 'https://www.ebay.com/itm/377711392563';   // (the paper book, for sale)
const BUY_SHOWN = false;   // (hidden for now, till samuel says to bring it back: then true)
function booksMenu() {
  const host = document.getElementById('books'); if (!host) return;
  const here = bookUrl, keys = bookKeys(), byNew = (a, b) => String(b.updated || b.said || '').localeCompare(String(a.updated || a.said || ''));
  // scorsby's first (always), then the one you're reading, then a few of yours, newest first; every other book is on the shelf
  const yours = (ONLINE ? onlineBooks.filter(b => b.id !== 'scorsby' && keys[b.id]) : myBooks()).slice().sort(byNew);
  const list = [...(BOOK && !yours.some(b => b.id === BOOK.id) ? [BOOK] : []), ...yours.slice(0, 8)];
  host.innerHTML = '';
  const btn = document.createElement('button'); btn.className = 'bm-btn'; btn.textContent = BOOK ? BOOK.title : defaultName(); btn.title = 'the books'; host.appendChild(btn);
  const menu = document.createElement('div'); menu.className = 'bm-menu'; host.appendChild(menu);
  const item = (label, href, on) => { const a = document.createElement('a'); a.textContent = label; a.href = href; if (on) a.className = 'on'; menu.appendChild(a); };
  item(defaultName(), here(null), !BOOK);
  for (const b of list) item(b.title, here(b.id), BOOK && BOOK.id === b.id);
  const shelfBtn = document.createElement('button'); shelfBtn.className = 'bm-make'; shelfBtn.textContent = 'open a book…'; menu.appendChild(shelfBtn);
  shelfBtn.addEventListener('click', () => { host.classList.remove('open'); openShelf(); });
  const mk = document.createElement('button'); mk.textContent = '+ make a book of your own'; if (canMakeBook()) menu.appendChild(mk);
  btn.addEventListener('click', (e) => { e.stopPropagation(); host.classList.toggle('open'); });
  document.addEventListener('pointerdown', (e) => { if (!host.contains(e.target)) host.classList.remove('open'); });
  mk.addEventListener('click', () => {
    host.classList.remove('open');
    if (paint) { paint.bookDialog('new'); return; }   // (the book's open: its own box)
    const pick = ScorsbyPaint.coverPicker([1, 0]), ppick = ScorsbyPaint.paperPicker('white');
    deskCard({ text: 'a book of your own: blank pages, and its name on the cover.', input: { placeholder: 'what’s it called?' }, extra: [pick.el, ppick.el], note: 'you can change the name, colours and paper any time in book properties.',
      buttons: [['cancel'], ['make it', async ({ inp, err }) => { const why = makeBook(inp.value, pick.get(), ppick.get()); if (why && why.then) { err.textContent = '…'; err.textContent = (await why) || ''; return false; } if (why) { err.textContent = why; return false; } return true; }]] });
  });
  // and this book itself: send it to someone; and, if it's yours, its name, colours and paper, or away with it
  const sep = document.createElement('div'); sep.className = 'bm-sep'; menu.appendChild(sep);
  const act = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.addEventListener('click', () => { host.classList.remove('open'); fn(); }); menu.appendChild(b); };
  const shareUrl = shareLink(bookUrl(BOOK ? BOOK.id : null)), mine = ONLINE ? OWNER : !!BOOK || !/[?&]visitor\b/.test(location.search);
  act('share this book…', () => {
    if (paint) { paint.bookDialog('share'); return; }
    deskCard({ text: 'send this link and they’ll open this book:', input: { value: shareUrl, readOnly: true }, buttons: [['close'],
      ...(navigator.share ? [['share…', () => { navigator.share({ title: titleOf(), url: shareUrl }).catch(() => {}); return false; }]] : []),
      ['copy link', async ({ inp, err }) => { try { await navigator.clipboard.writeText(shareUrl); err.textContent = 'copied ✓'; } catch (e) { inp.focus(); inp.select(); err.textContent = ScorsbyPaint.keyCaps('press Ctrl+C (⌘C) to copy it'); } return false; }]] });
  });
  if (!BOOK && BUY_SHOWN) act('purchase this book ↗', () => window.open(BUY_URL, '_blank', 'noopener'));   // (scorsby's own, the paper one)
  if (ONLINE && BOOK && !mine) act('report this book…', reportWindow);   // (someone else's book only: never scorsby's own, or yours)
  act('about this book…', () => {
    aboutWindow();
  });
  if (mine || lightProps()) act(lightProps() ? 'cover & paper…' : 'book properties…', () => {
    if (paint) { paint.bookDialog('props'); return; }
    if (lightProps()) {   // (scorsby's book, anyone: its cover's colours and its paper)
      const pick = ScorsbyPaint.coverPicker(coverColors()), ppick = ScorsbyPaint.paperPicker(paperOf());
      deskCard({ text: 'scorsby’s cover colours and its paper. anyone can change them:', extra: [pick.el, ppick.el],
        buttons: [['cancel'], ['save', async ({ err }) => { err.textContent = '…'; const w = await setBookProps({ colors: pick.get(), paper: ppick.get() }); if (w) { err.textContent = w; return false; } return true; }]] });
      return;
    }
    const pick = ScorsbyPaint.coverPicker(coverColors()), ppick = ScorsbyPaint.paperPicker(paperOf()), ab = Object.assign(document.createElement('textarea'), { className: 'mb-abouted', maxLength: ABOUT_MAX, rows: 3, placeholder: 'a few words about it (shown in “about this book”)', value: aboutOf() });
    ab.addEventListener('keydown', (e) => e.stopPropagation());
    const lk = document.createElement('label'); lk.className = 'mb-look'; lk.innerHTML = '<input type="checkbox"> only I can draw in it (everyone else can still read it)'; lk.firstChild.checked = LOOK; if (!ONLINE) lk.hidden = true;
    deskCard({ text: 'this book’s name, its cover’s colours and its paper:', input: { value: titleOf() }, extra: [ab, lk, pick.el, ppick.el],
      buttons: [['cancel'], ['save', async ({ inp, err }) => { const why = setBookProps({ title: inp.value, colors: pick.get(), paper: ppick.get(), about: ab.value, look: ONLINE ? lk.firstChild.checked : undefined }); const w = why && why.then ? (err.textContent = '…', await why) : why; if (w) { err.textContent = w; return false; } return true; }]] });
  });
  if (mine && BOOK) act('delete this book…', () => {
    if (paint) { paint.bookDialog('delete'); return; }
    deskCard({ text: 'delete this book and everything in it? this can’t be undone.', buttons: [['cancel'], ['delete', () => { deleteBook(BOOK.id); return true; }]] });
  });
}
// a book's library card, for "about this book": when it was made, how much it's been drawn in, and when last, and its size
const whenText = (t) => { const d = new Date(t), now = new Date();
  return (d.toDateString() === now.toDateString() ? 'today' : d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })) + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
async function bookFacts() {
  let said = null, edits = null, updated = null;
  if (ONLINE) { try { const j = await hearthCall('/info'); said = j.said; edits = j.edits || 0; updated = j.updated; } catch (e) {} }
  else { const st = bookStats()[BOOK ? BOOK.id : 'scorsby'] || {}; edits = st.edits || 0; updated = st.updated || null; }
  const out = [];
  if (said && BOOK) { const d = new Date(said); out.push('made ' + d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })); }   // (scorsby's own was made long before any of this)
  if (edits !== null) out.push(edits ? `${edits.toLocaleString()} ${edits === 1 ? 'edit' : 'edits'}` : 'not drawn in yet');
  if (edits && updated) out.push('last drawn in ' + whenText(updated));
  const n = pageCount();
  const whole = (t) => t.replace(/ /g, ' ');   // (a fact never splits across lines: they only break between facts)
  return [...out, `${n} ${n === 1 ? 'spread' : 'spreads'}`].map(whole);   // (the facts, each kept whole; the window lays them out)
}
// "about this book": a little window, like the letters one on the rest of the site. its name, its few words, its library card
function aboutWindow() {
  document.getElementById('aboutwin')?.remove();
  const w = document.createElement('section'); w.id = 'aboutwin'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'about this book');
  w.innerHTML = '<div class="bar"><span>about.txt</span><button type="button" class="x" aria-label="close">\u00d7</button></div>'
    + '<div class="body"><p class="ab-t"></p><p class="ab-d"></p><p class="ab-f">\u2026</p><a class="ab-l" href="https://www.scorsby.us" target="_blank" rel="noopener">scorsby.us \u2197</a></div>';
  w.querySelector('.ab-t').textContent = BOOK ? titleOf() : defaultName();
  w.querySelector('.ab-d').textContent = aboutOr();
  if (UNLISTED && OWNER) w.querySelector('.ab-f').insertAdjacentHTML('beforebegin', '<p class="ab-u">this book was taken off the shelf after some reports. it still opens for anyone with its link.</p>');
  // the facts: on as few lines as fit, shared out evenly between them (a dot only between two facts, never at a line's end)
  const f = w.querySelector('.ab-f'), lay = (facts) => {
    for (let k = 1; k <= facts.length; k++) {
      const lines = [], base = Math.floor(facts.length / k), extra = facts.length % k; let at = 0;
      for (let i = 0; i < k; i++) { const m = base + (i < extra ? 1 : 0); lines.push(facts.slice(at, at += m)); }
      f.replaceChildren(...lines.map(g => Object.assign(document.createElement('div'), { textContent: g.join(' · ') })));
      if ([...f.children].every(d => d.scrollWidth <= f.clientWidth + 1)) return;
    }
  };
  bookFacts().then(lay, () => f.remove());
  document.body.appendChild(w); winBehave(w);
}
// a little window's ways: × or Escape or a tap elsewhere puts it away, and held by its bar it moves (kept on the screen)
function winBehave(w) {
  const close = () => { w.remove(); window.removeEventListener('keydown', esc, true); document.removeEventListener('pointerdown', away, true); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
  const away = (e) => { if (!w.contains(e.target)) close(); };   // (a tap anywhere else puts it away)
  w.querySelector('.x').onclick = close;
  w.addEventListener('pointerdown', (e) => e.stopPropagation());
  const bar = w.querySelector('.bar');   // (held by its bar, it moves: kept on the screen)
  bar.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.x') || e.button > 0) return; e.preventDefault();
    const r = w.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top; bar.setPointerCapture(e.pointerId); bar.classList.add('held');
    const move = (ev) => { w.style.transform = 'none'; w.style.left = Math.max(0, Math.min(innerWidth - r.width, ev.clientX - dx)) + 'px'; w.style.top = Math.max(0, Math.min(innerHeight - 24, ev.clientY - dy)) + 'px'; };
    const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); bar.classList.remove('held'); };
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
  });
  window.addEventListener('keydown', esc, true); setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
  return close;
}
// a link that opens this book at the page you're on
function pageLink() { const u = new URL(bookUrl(BOOK ? BOOK.id : null), location.href); u.searchParams.set('p', idx); return shareLink(u.href); }
// report this book: something in it that shouldn't be? scorsby is told (with the page you were on, if it's open)
function reportWindow() {
  document.getElementById('reportwin')?.remove();
  const sp = document.body.classList.contains('book-open') ? spreads[idx] : spreads[0], w = document.createElement('section'); w.id = 'reportwin'; w.className = 'bwin'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'report this book');
  w.innerHTML = '<div class="bar"><span>report.txt</span><button type="button" class="x" aria-label="close">\u00d7</button></div>'
    + '<div class="body"><p>is something on this page that shouldn\u2019t be? tell scorsby, and it\u2019ll be looked at.</p>'
    + '<textarea maxlength="300" rows="3" placeholder="what\u2019s wrong? (you don\u2019t have to say)"></textarea><p class="why"></p><button type="button" class="send">send</button></div>';
  w.querySelector('.body p').textContent = 'is something in this book that shouldn\u2019t be? tell scorsby, and it\u2019ll be looked at.';
  w.querySelector('textarea').placeholder = 'what\u2019s wrong, and where? (you don\u2019t have to say)';
  document.body.appendChild(w); const close = winBehave(w), ta = w.querySelector('textarea'), why = w.querySelector('.why'), send = w.querySelector('.send');
  ta.addEventListener('keydown', (e) => e.stopPropagation());
  send.onclick = async () => {
    send.disabled = true; why.textContent = '\u2026';
    try {
      const r = await fetch(`${HEARTH}/book/report?b=${encodeURIComponent(bookIdNow())}&s=${encodeURIComponent(sp.key)}${gateQ()}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ why: ta.value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) { why.textContent = j.why || 'that didn\u2019t send. try again in a moment.'; send.disabled = false; return; }
      close(); if (paint) paint.showToast('thank you. scorsby will take a look.');
    } catch (e) { why.textContent = 'that didn\u2019t send. try again in a moment.'; send.disabled = false; }
  };
}

// the shelf: every book, found by its name, the newest (or the most drawn in) first, a page at a time. scorsby's on top.
function openShelf() {
  document.getElementById('shelf')?.remove();
  const sh = document.createElement('div'); sh.id = 'shelf';
  sh.innerHTML = '<div class="sh-card" role="dialog" aria-label="open a book"><div class="sh-head"><b>open a book</b><button class="sh-x" aria-label="close">✕</button></div>'
    + '<input type="search" placeholder="find a book by its name" autocomplete="off" spellcheck="false" maxlength="60">'
    + '<div class="sh-sort"><span>sort by</span><button data-s="recent">last edited</button><button data-s="edits">most edits</button><button data-s="new">newest</button><button class="sh-rand" title="any book, at random">random</button></div>'
    + '<div class="sh-list"></div><button class="sh-more">more books</button></div>';
  document.body.appendChild(sh);
  const inp = sh.querySelector('input'), listEl = sh.querySelector('.sh-list'), more = sh.querySelector('.sh-more'), keys = bookKeys();
  let sort = 'recent'; try { sort = localStorage.getItem('composition-books-sort') || 'recent'; } catch (e) {}
  let q = '', offset = 0, seq = 0;
  const when = (t) => { if (!t) return 'not drawn in yet'; const d = new Date(t), now = new Date();
    return (d.toDateString() === now.toDateString() ? 'today' : d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })) + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  const row = (b) => {
    const isS = b.id === 'scorsby' || b.scorsby, a = document.createElement('a'); a.className = 'sh-row' + ((isS ? !BOOK : BOOK && BOOK.id === b.id) ? ' on' : ''); a.href = bookUrl(isS ? null : b.id);
    const nm = document.createElement('span'); nm.className = 'sh-name'; nm.textContent = isS ? defaultName() : b.title;
    if (!isS && (keys[b.id] || b.mine)) { const t = document.createElement('span'); t.className = 'sh-tag'; t.textContent = 'yours'; nm.appendChild(t); }
    let desc = null; const ab = cleanAbout(b.about || (isS ? MINE.about : '') || '');
    if (ab) { desc = document.createElement('span'); desc.className = 'sh-desc'; desc.textContent = ab.replace(/\n+/g, ' · '); a.title = ab; }
    const n = b.edits || 0, inf = document.createElement('span'); inf.className = 'sh-info'; inf.textContent = `${n.toLocaleString()} ${n === 1 ? 'edit' : 'edits'} · ${sort === 'new' && b.said ? 'made ' + when(b.said) : when(b.updated)}`;
    a.append(nm, inf); if (desc) a.appendChild(desc); return a;   // (its name and date on a line, its words across the whole row below)
  };
  const local = () => {   // (not online: the books in this browser)
    const all = allBooks().filter(b => !q || String(b.scorsby ? defaultName() : b.title).toLowerCase().includes(q.toLowerCase()));
    const s = all.filter(b => b.scorsby), rest = all.filter(b => !b.scorsby).sort((a, b) => sort === 'edits' ? (b.edits || 0) - (a.edits || 0) : sort === 'new' ? String(b.said || b.id).localeCompare(String(a.said || a.id)) : String(b.updated || '').localeCompare(String(a.updated || '')));
    return { books: [...s, ...rest], more: false };
  };
  const load = async (reset) => {
    const my = ++seq; if (reset) { offset = 0; listEl.replaceChildren(); listEl.scrollTop = 0; }
    sh.querySelectorAll('.sh-sort button[data-s]').forEach(b => b.classList.toggle('on', b.dataset.s === sort));
    more.disabled = true; more.textContent = '…';
    let j; try { j = ONLINE ? await listBooks({ q, sort, offset }) : local(); } catch (e) { j = { books: [], more: false, failed: true }; }
    if (my !== seq || !sh.isConnected) return;
    for (const b of j.books) listEl.appendChild(row(b));
    if (!listEl.children.length) { const e = document.createElement('div'); e.className = 'sh-empty'; e.textContent = j.failed ? 'couldn’t reach the books just now.' : q ? 'no book by that name.' : 'no books yet.'; listEl.appendChild(e); }
    offset += j.books.filter(b => b.id !== 'scorsby' && !b.scorsby).length;
    more.style.display = j.more ? '' : 'none'; more.disabled = false; more.textContent = 'more books';
  };
  const close = () => { sh.remove(); window.removeEventListener('keydown', esc, true); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
  window.addEventListener('keydown', esc, true);
  sh.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (e.target === sh) close(); });
  sh.querySelector('.sh-x').onclick = close;
  sh.querySelectorAll('.sh-sort button[data-s]').forEach(b => b.onclick = () => { sort = b.dataset.s; try { localStorage.setItem('composition-books-sort', sort); } catch (e) {} load(true); });
  let typing = 0; inp.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => { q = inp.value.trim(); load(true); }, 250); });
  inp.addEventListener('keydown', (e) => e.stopPropagation());
  more.onclick = () => load(false);
  const rand = sh.querySelector('.sh-rand');   // any book at all (not the one you're on), straight there
  rand.onclick = async () => {
    rand.disabled = true; rand.textContent = '…'; const here = BOOK ? BOOK.id : 'scorsby';
    try {
      let id;
      if (ONLINE) { const u = new URL(`${HEARTH}/book/list`); u.searchParams.set('b', 'scorsby'); if (gateKey()) u.searchParams.set('bk', gateKey()); u.searchParams.set('random', '1'); u.searchParams.set('not', here); const j = await (await fetch(u.href, { cache: 'no-store' })).json(); id = j.book && j.book.id; }
      else { const all = allBooks().map(b => b.scorsby ? 'scorsby' : b.id).filter(x => x !== here); id = all[Math.floor(Math.random() * all.length)]; }
      if (id) { location.href = bookUrl(id === 'scorsby' ? null : id); return; }
      rand.textContent = 'none yet';
    } catch (e) { rand.textContent = 'can’t reach'; }
    setTimeout(() => { rand.disabled = false; rand.textContent = 'random'; }, 1800);
  };
  if (!(matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600)) setTimeout(() => inp.focus(), 30);   // (a phone: the keyboard waits till you tap the line)
  load(true);
}
// a little card over the desk (the book closed): some words, maybe a line to write on, and its buttons (the last one's the main one)
function gatePrompt() {   // the book at scorsby.us, while it's a preview: the word, traded at the hearth for its key (kept here)
  try { localStorage.removeItem(GATE); } catch (e) {}
  deskCard({ text: 'the book isn’t open yet. if you were given the word, write it here.', input: { type: 'password', placeholder: 'the word' }, buttons: [['open', async ({ inp, err }) => {
    err.textContent = '\u2026';
    try {
      const r = await fetch(`${HEARTH}/book/gate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ word: inp.value }) }), j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) { err.textContent = j.why || 'that didn’t work. try again in a moment.'; return false; }
      try { localStorage.setItem(GATE, j.key || ''); } catch (e) {}
      location.reload(); return false;
    } catch (e) { err.textContent = 'the book couldn’t reach the hearth just now. try again in a moment.'; return false; }
  }]] });
}
function deskCard({ text, input, extra, note, buttons }) {
  const dlg = document.getElementById('makebook'), card = dlg.querySelector('.mb-card'), mk = (t, cls, txt) => { const e = document.createElement(t); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; };
  card.replaceChildren(mk('p', null, text));
  let inp = null;
  if (input) { inp = mk('input'); Object.assign(inp, { type: input.type || 'text', maxLength: 60, autocomplete: input.type === 'password' ? 'current-password' : 'off', spellcheck: false, placeholder: input.placeholder || '', value: input.value || '', readOnly: !!input.readOnly }); card.appendChild(inp); }
  for (const x of extra || []) card.appendChild(x);
  if (note) card.appendChild(mk('p', 'cpick later', note));
  const err = mk('p', 'mb-err'), row = mk('div', 'mb-row'); card.append(err, row);
  const close = () => dlg.classList.remove('open');
  buttons.forEach(([label, fn], i) => { const b = mk('button', i === buttons.length - 1 && buttons.length > 1 ? 'mb-go' : 'mb-no', label); b.onclick = async () => { if (!fn || (await fn({ inp, err })) !== false) close(); }; row.appendChild(b); });
  dlg.classList.add('open');
  if (inp) {
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') row.lastChild.click(); else if (e.key === 'Escape') close(); };
    if (input.readOnly) inp.addEventListener('focus', () => inp.select());
    else if (!(matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600)) { inp.focus(); setTimeout(() => inp.focus(), 50); }   // (a phone: the keyboard waits till you tap the line)
  }
}

/* ---------------- the whole book as a PDF ---------------- */
// written here, with no library: each page is a lossless (deflate) RGB image, the cover photos are JPEGs.
// Pages are 7.5 x 9.75 in (540 x 702 pt); spreads are two of them side by side.
// zlib (deflate) in plain script, for browsers without CompressionStream / DecompressionStream (Safari before 16.4).
// inflate reads any zlib stream (the hearth's); deflate writes fixed-Huffman blocks with runs as copies one byte back,
// which is most of what a stroke is (the same value again and again)
const ZLite = (() => {
  const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DX = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const ORD = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
  function build(lens) {   // canonical Huffman: how many codes of each length, and the symbols in code order
    const count = new Uint16Array(16), offs = new Uint16Array(16), sym = new Uint16Array(lens.length);
    for (let i = 0; i < lens.length; i++) count[lens[i]]++;
    count[0] = 0; for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + count[i - 1];
    for (let s = 0; s < lens.length; s++) if (lens[s]) sym[offs[lens[s]]++] = s;
    return { count, sym };
  }
  const fixedL = build(Uint8Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8));
  const fixedD = build(new Uint8Array(30).fill(5));
  function inflate(src) {
    let pos = 2, bit = 0, op = 0, out = new Uint8Array(Math.max(4096, src.length * 8));
    const room = (n) => { if (op + n <= out.length) return; let L = out.length * 2; while (L < op + n) L *= 2; const o = new Uint8Array(L); o.set(out.subarray(0, op)); out = o; };
    const bits = (n) => { let v = 0; for (let i = 0; i < n; i++) { v |= ((src[pos] >> bit) & 1) << i; if (++bit === 8) { bit = 0; pos++; } } return v; };
    const decode = (h) => {
      let code = 0, first = 0, index = 0;
      for (let len = 1; len < 16; len++) {
        code |= (src[pos] >> bit) & 1; if (++bit === 8) { bit = 0; pos++; }
        const c = h.count[len]; if (code - c < first) return h.sym[index + (code - first)];
        index += c; first = (first + c) << 1; code <<= 1;
      }
      throw new Error('inflate: bad code');
    };
    let last;
    do {
      last = bits(1); const type = bits(2);
      if (type === 0) {   // stored
        if (bit) { bit = 0; pos++; }
        const len = src[pos] | (src[pos + 1] << 8); pos += 4; room(len); out.set(src.subarray(pos, pos + len), op); op += len; pos += len;
        continue;
      }
      let lt = fixedL, dt = fixedD;
      if (type === 2) {
        const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4, cl = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) cl[ORD[i]] = bits(3);
        const ct = build(cl), lens = new Uint8Array(hlit + hdist);
        for (let i = 0; i < hlit + hdist;) {
          const s = decode(ct);
          if (s < 16) { lens[i++] = s; continue; }
          let rep, v = 0;
          if (s === 16) { v = lens[i - 1]; rep = 3 + bits(2); } else if (s === 17) rep = 3 + bits(3); else rep = 11 + bits(7);
          while (rep--) lens[i++] = v;
        }
        lt = build(lens.subarray(0, hlit)); dt = build(lens.subarray(hlit));
      } else if (type !== 1) throw new Error('inflate: bad block');
      for (;;) {
        const s = decode(lt);
        if (s < 256) { room(1); out[op++] = s; continue; }
        if (s === 256) break;
        const k = s - 257, len = LB[k] + bits(LX[k]), d = decode(dt), dist = DB[d] + bits(DX[d]);
        room(len); for (let i = 0; i < len; i++, op++) out[op] = out[op - dist];
      }
    } while (!last);
    return out.slice(0, op);
  }
  const rev = (c, n) => { let r = 0; for (let i = 0; i < n; i++) { r = (r << 1) | (c & 1); c >>= 1; } return r; };
  const LIT = new Uint16Array(288), LITN = new Uint8Array(288);   // the fixed codes, bit-reversed for writing
  for (let s = 0; s < 288; s++) { const [c, n] = s < 144 ? [0x30 + s, 8] : s < 256 ? [0x190 + s - 144, 9] : s < 280 ? [s - 256, 7] : [0xc0 + s - 280, 8]; LIT[s] = rev(c, n); LITN[s] = n; }
  function deflate(src) {
    let out = new Uint8Array(1024 + (src.length >> 2)), o = 0, acc = 0, nb = 0;
    const byte = (b) => { if (o >= out.length) { const x = new Uint8Array(out.length * 2); x.set(out); out = x; } out[o++] = b; };
    const put = (v, n) => { acc |= v << nb; nb += n; while (nb >= 8) { byte(acc & 255); acc >>>= 8; nb -= 8; } };
    byte(0x78); byte(0x01); put(1, 1); put(1, 2);   // zlib header; one final block, fixed codes
    const n = src.length;
    for (let i = 0; i < n;) {
      const v = src[i++]; put(LIT[v], LITN[v]);
      let run = 0; while (i + run < n && src[i + run] === v && run < 1 << 30) run++;
      while (run >= 3) {
        const len = Math.min(run, 258); let k = 28; while (LB[k] > len) k--;
        put(LIT[257 + k], LITN[257 + k]); if (LX[k]) put(len - LB[k], LX[k]); put(0, 5);   // (length, then distance 1: code 0)
        i += len; run -= len;
      }
    }
    put(LIT[256], LITN[256]); if (nb) byte(acc & 255);
    let a = 1, b = 0;
    for (let i = 0; i < n;) { const e = Math.min(n, i + 3800); for (; i < e; i++) { a += src[i]; b += a; } a %= 65521; b %= 65521; }
    byte(b >>> 8); byte(b & 255); byte(a >>> 8); byte(a & 255);
    return out.slice(0, o);
  }
  return { inflate, deflate };
})();
const deflate = async (u8) => typeof CompressionStream !== 'function' ? ZLite.deflate(u8) : new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
function pdfWriter() {
  const enc = new TextEncoder(), objs = [];
  return {
    add(...parts) { objs.push(parts.map(p => typeof p === 'string' ? enc.encode(p) : p)); return objs.length; },
    set(id, ...parts) { objs[id - 1] = parts.map(p => typeof p === 'string' ? enc.encode(p) : p); },
    reserve() { objs.push(null); return objs.length; },
    blob(root) {
      const out = [], offs = []; let len = 0; const put = (b) => { out.push(b); len += b.length; };
      put(enc.encode('%PDF-1.4\n')); put(new Uint8Array([37, 226, 227, 207, 211, 10]));
      objs.forEach((parts, i) => { offs.push(len); put(enc.encode(`${i + 1} 0 obj\n`)); parts.forEach(put); put(enc.encode('\nendobj\n')); });
      const x = len; let t = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
      offs.forEach(o => { t += String(o).padStart(10, '0') + ' 00000 n \n'; });
      t += `trailer\n<< /Size ${objs.length + 1} /Root ${root} 0 R >>\nstartxref\n${x}\n%%EOF\n`; put(enc.encode(t));
      return new Blob(out, { type: 'application/pdf' });
    },
  };
}
async function pdfImageFromCanvas(pdf, c, x0, w) {   // a slice of a canvas (columns x0..x0+w) as a lossless image object
  const h = c.height, d = c.getContext('2d').getImageData(x0, 0, w, h).data, rgb = new Uint8Array(w * h * 3);
  for (let i = 0, o = 0; i < d.length; i += 4, o += 3) { rgb[o] = d[i]; rgb[o + 1] = d[i + 1]; rgb[o + 2] = d[i + 2]; }
  const z = await deflate(rgb);
  return pdf.add(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${z.length} >>\nstream\n`, z, '\nendstream');
}
// the PDF, small without losing anything: each page's drawing (every layer together) as a lossless palette image, in the book's
// own colours, with the paper showing through it; the notebook paper itself once, as a photo-quality picture every page shares
function pdfPalette(pdf) {   // the book's colours, as one colour space every page's drawing uses
  const PAL = ScorsbyPaint.PAL32, CARD = ScorsbyPaint.CARD; let hex = '';
  for (let i = 0; i < 256; i++) { const c = i < CARD && PAL[i] !== undefined ? PAL[i] : 0xffffff; hex += [c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map(v => v.toString(16).padStart(2, '0')).join(''); }
  return pdf.add(`[/Indexed /DeviceRGB 255 <${hex}>]`);
}
async function pdfInk(pdf, flat, x0, w, pal) {   // columns x0..x0+w of a spread's drawing; the paper (0) see-through
  const a = new Uint8Array(w * H);
  for (let y = 0; y < H; y++) { const r = y * W + x0, o = y * w; for (let i = 0; i < w; i++) { const v = flat[r + i]; a[o + i] = v === CLEAR || v === ScorsbyPaint.WHITE ? 0 : v; } }   // (white: see-through, the paper shows)
  const z = await deflate(a);
  return pdf.add(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${H} /ColorSpace ${pal} 0 R /BitsPerComponent 8 /Mask [0 0] /Interpolate false /Filter /FlateDecode /Length ${z.length} >>\nstream\n`, z, '\nendstream');
}
async function pdfPaper(pdf, P, x0, w) {   // the paper (its lines, its colour, its grain) under columns x0..x0+w
  const c = document.createElement('canvas'); c.width = w; c.height = H;
  const x = c.getContext('2d'), id = x.createImageData(w, H), d32 = new Uint32Array(id.data.buffer);
  for (let y = 0; y < H; y++) { const r = y * W + x0, o = y * w; for (let i = 0; i < w; i++) d32[o + i] = (P[r + i] | 0xff000000) >>> 0; }
  x.putImageData(id, 0, 0);
  const b = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92))).arrayBuffer());
  return pdf.add(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${b.length} >>\nstream\n`, b, '\nendstream');
}
// a spread as you see it: the layers you've hidden (just for you) left out, everything you can see in
async function flatAsSeen(sp) {
  let mine = {}; try { mine = JSON.parse(localStorage.getItem('composition-my-view') || '{}'); } catch (e) {}
  const seen = (id, d) => (bookIdNow() + ':' + id) in mine ? mine[bookIdNow() + ':' + id] : d;
  const bw = await bwFor(sp), ls = ((await layersFor(sp)) || []).map(L => Object.assign(Object.create(Object.getPrototypeOf(L)), L, { visible: seen(L.id, L.visible), px: L.px }));
  const bm = Object.assign({ at: 0 }, sp.baseMeta || {}); bm.visible = seen('page', bm.visible !== false);
  return ScorsbyPaint.flatten(bw, sp.overlay, bm, ls);
}
const hasCard = (flat, x0, w) => { const C = ScorsbyPaint.CARD; for (let y = 0; y < H; y++) { const r = y * W + x0; for (let i = 0; i < w; i++) { const v = flat[r + i]; if (v >= C && v !== CLEAR) return true; } } return false; };
async function pdfImageFromJpeg(pdf, url, maxW, title, labels, ink) {   // a cover photo (with a title on its nametag), as a JPEG image object
  const load = (u) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = u; });
  const im = await load(url);
  const s = Math.min(1, maxW / im.naturalWidth), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
  const [ca, cb] = coverColors();
  if (labels && (ca !== 1 || cb !== 0)) {   // the marble from black-and-white to the book's colours, then the labels back on top
    const hex = (i) => parseInt(ScorsbyPaint.PALETTE[i].slice(1), 16), A = hex(ca), B = hex(cb), id = x.getImageData(0, 0, c.width, c.height), d = id.data;
    for (let o = 0; o < d.length; o += 4) { const k = Math.min(1, Math.max(0, ((d[o] + d[o + 1] + d[o + 2]) / 3 - 40) / 175)); for (let ch = 0; ch < 3; ch++) { const sh = 16 - ch * 8; d[o + ch] = ((A >> sh) & 255) * (1 - k) + ((B >> sh) & 255) * k; } }
    x.putImageData(id, 0, 0);
    try { x.drawImage(await load(labels), 0, 0, c.width, c.height); } catch (e) {}
  }
  if (ink) x.drawImage(ink, 0, 0, c.width, c.height);   // what's drawn on the cover
  if (title) await drawTitle(x, c.width, c.height, title);
  const b = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer());
  return pdf.add(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${b.length} >>\nstream\n`, b, '\nendstream');
}
async function exportBookPDF(o, progress) {
  const PT_W = 540, PT_H = 702, pdf = pdfWriter(), catalog = pdf.reserve(), pagesId = pdf.reserve(), kids = [];
  const page = (img, wPt, under) => {   // (under: the paper, drawn first)
    const c = (under ? `q ${wPt} 0 0 ${PT_H} 0 0 cm /Bg Do Q ` : '') + `q ${wPt} 0 0 ${PT_H} 0 0 cm /Im0 Do Q`, cs = pdf.add(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`);
    kids.push(pdf.add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${wPt} ${PT_H}] /Resources << /XObject << /Im0 ${img} 0 R${under ? ` /Bg ${under} 0 R` : ''} >> >> /Contents ${cs} 0 R >>`));
  };
  const P = o.paper !== false ? ScorsbyPaint.paperAlways() : null, pal = pdfPalette(pdf), papers = new Map();
  const paperUnder = async (x0, w) => { if (!P) return null; const k = x0 + ':' + w; if (!papers.has(k)) papers.set(k, await pdfPaper(pdf, P, x0, w)); return papers.get(k); };
  const part = async (flat, x0, w, wPt) => {   // one PDF page: the drawing over the shared paper (a page with the covers' card on it: as it looks, losslessly)
    if (hasCard(flat, x0, w)) { const c = ScorsbyPaint.previewCanvas(flat, null, 1, o.paper !== false); page(await pdfImageFromCanvas(pdf, c, x0, w), wPt); return; }
    page(await pdfInk(pdf, flat, x0, w, pal), wPt, await paperUnder(x0, w));
  };
  const csp = spreads.find(x => x.kind === 'cover'); if (csp) await layersFor(csp);
  if (o.covers) page(await pdfImageFromJpeg(pdf, 'cover-front-blank.webp', o.full ? 2400 : 1200, titleOf(), 'cover-front-labels-blank.webp', csp && coverInkCanvas(csp, 1, 1)), PT_W);
  for (let i = 0; i < spreads.length; i++) {
    progress(i + 1, spreads.length);
    if (spreads[i].kind === 'cover') continue;
    const flat = await flatAsSeen(spreads[i]);   // (every layer you can see, together, at full size)
    if (o.layout === 'spreads') await part(flat, 0, W, PT_W * 2);
    else { await part(flat, 0, PW, PT_W); await part(flat, PW, W - PW, PT_W); }
    await new Promise(r => setTimeout(r, 0));   // let the page breathe between spreads
  }
  if (o.covers) page(await pdfImageFromJpeg(pdf, 'cover-back.webp', o.full ? 2400 : 1200, null, 'cover-back-labels.webp', csp && coverInkCanvas(csp, 0, 1)), PT_W);
  pdf.set(pagesId, `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`);
  pdf.set(catalog, `<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  const name = `${BOOK ? BOOK.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'my book' : 'scorsby composition book'}${o.layout === 'spreads' ? ' (spreads)' : ''}.pdf`;
  const u = URL.createObjectURL(pdf.blob(catalog)), a = document.createElement('a'); a.href = u; a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  return name;
}


/* ---------------- online: the hearth keeps the books, and each spread's room draws it live ---------------- */
// a spread's room holds its layers ('page' too: what's drawn on the page itself) at the public edition's size.
// it sends a newcomer every band of rows that has something in it, then each stroke anyone makes, as a patch:
// a rectangle of new values, with SAME where nothing changed. our own strokes go to it the same way, the moment
// they're done; until the room says it has one ("ok"), it stays on top of anything else arriving there.
const KEYS = 'composition-book-keys';   // book id -> the key that makes this browser its owner
const bookKeys = () => { try { return JSON.parse(localStorage.getItem(KEYS) || '{}'); } catch (e) { return {}; } };
if (ONLINE && Q0.get('mod')) {   // samuel's key, once in the address: kept, and taken out of the address
  try { localStorage.setItem('composition-mod', Q0.get('mod')); } catch (e) {}
  Q0.delete('mod'); history.replaceState(null, '', location.pathname + (Q0.toString() ? '?' + Q0.toString().replace(/=(&|$)/g, '$1') : ''));
}
const modKey = () => { try { return localStorage.getItem('composition-mod') || ''; } catch (e) { return ''; } };
const bookIdNow = () => BOOK ? BOOK.id : 'scorsby';
// a book of your own opens up once you've read scorsby's to the end: the last spread, and at least 90% of them seen, on this device.
// (the owner, the moderator, and anyone who already has a book of their own are never asked to)
const READ_KEY = 'composition-read-through', SEEN_KEY = 'composition-read-seen';
const readThrough = () => { try { return localStorage.getItem(READ_KEY) === '1'; } catch (e) { return false; } };
function canMakeBook() {
  if (readThrough() || modKey()) return true;
  if (!ONLINE) return !/[?&]visitor\b/.test(location.search) || myBooks().length > 0;
  return Object.keys(bookKeys()).length > 0;
}
let seenNow = null, endTimer = 0;
function markRead(i) {   // each spread of scorsby's book you land on; the last, with all the rest seen, finishes it
  if (BOOK || readThrough()) return;
  const sp = spreads[i]; if (!sp || sp.kind === 'cover') return;
  if (!seenNow) { try { seenNow = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch (e) { seenNow = new Set(); } }
  if (!seenNow.has(sp.key)) { seenNow.add(sp.key); try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seenNow])); } catch (e) {} }
  clearTimeout(endTimer); endReady = false;
  const pages = spreads.filter(s => s.kind !== 'cover'), seen = pages.filter(s => seenNow.has(s.key)).length;
  if (i !== spreads.length - 1 || seen < Math.ceil(pages.length * 0.9)) return;   // (the last spread, and at least 90% of the rest: a link into the middle, or a jump, shouldn't hold anyone back)
  endReady = true;
  endTimer = setTimeout(() => { if (idx === i) finishRead(); }, 6000);   // (a little while on the last page first, to read it)
}
let endReady = false, closingAtEnd = false;
function finishRead() {   // read to the end: a book of your own opens up, and a word to say so (in the book, or on the desk if it's closed)
  clearTimeout(endTimer); endReady = false;
  if (readThrough()) return;
  const had = canMakeBook();
  try { localStorage.setItem(READ_KEY, '1'); localStorage.removeItem(SEEN_KEY); } catch (e) {}
  booksMenu();
  if (had) return;
  if (paint) paint.tell('Now Write Your Own Book!', [
    'you’ve read scorsby’s composition book all the way through. thank you.',
    'now you can make one of your own:',
    '**File → New Book…**',
    'blank pages, and your book’s name on the cover. (it’s in the books menu on the desk, too.)',
    'share it with anyone, and draw in it together.',
  ], 'OK!');
  else {
    const p = (html) => { const e = document.createElement('p'); e.innerHTML = html; return e; };
    deskCard({ text: 'now write your own book!', extra: [
      p('you’ve read scorsby’s composition book all the way through. thank you.'),
      p('now you can make one of your own:<br><b>+ make a book of your own</b>, in the books menu up in the corner (or <b>File → New Book…</b> in an open book).'),
      p('blank pages, and your book’s name on the cover. share it with anyone, and draw in it together.'),
    ], buttons: [['OK!']] });
  }
}
function closeAtEnd() {   // turned on from the last page: close the book onto its back cover (and if that finished the reading, say so)
  if (!paint || closingAtEnd) return;
  closingAtEnd = true; paint.close();
}
const authQ = (id = bookIdNow()) => { const k = bookKeys()[id], m = modKey(); return (k ? '&key=' + encodeURIComponent(k) : '') + (m ? '&mod=' + encodeURIComponent(m) : '') + gateQ(); };
let onlineBooks = [], OWNER = false, LOOK = false, UNLISTED = false;   // (LOOK: only the book's owner can draw in it, for now)
function setLook(on) {
  if (LOOK === !!on) return; LOOK = !!on;
  if (LOOK && !OWNER && paint && !paint.reading) { paint.read(); paint.showToast('this book is look-only right now. you can still read it.'); }
  else if (paint && !OWNER) paint.showToast(LOOK ? 'this book is look-only right now' : 'you can draw in this book again');
}
function listBooks(p) {   // the hearth's books: some by id, or a page of them (q: found by name; sort: recent | edits)
  const u = new URL(`${HEARTH}/book/list`); u.searchParams.set('b', 'scorsby');
  if (p.ids) u.searchParams.set('ids', p.ids.join(',')); else { u.searchParams.set('q', p.q || ''); u.searchParams.set('sort', p.sort || 'recent'); u.searchParams.set('offset', p.offset || 0); u.searchParams.set('limit', p.limit || 40); }
  return fetch(u.href + authQ('scorsby'), { cache: 'no-store' }).then(r => r.json()).then(j => { if (j.ok === false) throw new Error(j.why || 'no list'); return j; });
}
async function hearthCall(path, body, id = bookIdNow()) {   // the hearth's /book/... answer, or an error carrying its why
  const r = await fetch(`${HEARTH}/book${path}?b=${encodeURIComponent(id)}${authQ(id)}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok || j.ok === false) { const e = new Error(j.why || 'the hearth said ' + r.status); e.why = j.why; e.gate = !!j.gate; throw e; }
  return j;
}
const inflate = async (u8) => typeof DecompressionStream !== 'function' ? ZLite.inflate(u8) : new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
const te = new TextEncoder(), td = new TextDecoder();
function frame(type, header, payload) { const h = te.encode(JSON.stringify(header)), out = new Uint8Array(3 + h.length + payload.length); out[0] = type; out[1] = h.length >> 8; out[2] = h.length & 255; out.set(h, 3); out.set(payload, 3 + h.length); return out; }
function unframe(u) { const n = (u[1] << 8) | u[2]; return { type: u[0], header: JSON.parse(td.decode(u.subarray(3, 3 + n))), payload: u.subarray(3 + n) }; }
const ROWS = 32, SAME = ScorsbyPaint.SAME;
// the book's stack, as a room says it (newer than ours: take it)
function adoptStack(meta, force) {
  if (!meta || !Array.isArray(meta.layers)) return;
  if (!force && STACK.v && (meta.v || 0) < STACK.v) return;
  const sig = (l, at, lk) => JSON.stringify([l.map(d => [d.id, d.name, d.visible !== false, !!d.locked]), at | 0, !!lk]);
  if (sig(meta.layers, meta.pageAt, meta.pageLocked) === sig(STACK.layers, STACK.base.at, STACK.base.locked) && spreads.every(sp => !sp.layers || (sp.layers.length === STACK.layers.length && sp.layers.every((L, i) => L.id === STACK.layers[i].id)))) { STACK.v = Math.max(STACK.v || 0, meta.v || 0); return; }   // (the same stack again, as every room says on arriving: nothing to redraw)
  const old = new Map(STACK.layers.map(d => [d.id, d]));
  STACK.layers = meta.layers.map(l => { const d = old.get(l.id) || { id: l.id }; d.name = l.name; d.visible = l.visible !== false; d.locked = !!l.locked; return d; });
  STACK.base.at = Math.max(0, Math.min(STACK.layers.length, meta.pageAt | 0)); STACK.base.locked = !!meta.pageLocked; STACK.v = meta.v || 0;
  for (const sp of spreads) {
    if (!sp.layers) continue;
    const mine = new Map(sp.layers.map(L => [L.id, L])); sp.layers.length = 0; sp.layers.push(...STACK.layers.map(d => mine.get(d.id) || layerFor(sp, d)));
    sp.ver = (sp.ver || 0) + 1;
  }
  if (paint) paint.stackArrived();
}
// what's on a spread: its room's bands (the page's own drawing kept apart, to lay over the scan)
function putRows(sp, id, y0, rows) {
  const n = Math.min((rows.length / W) | 0, H - y0); if (n <= 0) return;
  if (id === 'page') { if (!sp.pageEdits) sp.pageEdits = new Uint8Array(W * H).fill(CLEAR); sp.pageEdits.set(rows.subarray(0, n * W), y0 * W); sp.bwMerged = null; return; }
  if (!sp.layers) applyLayerMeta(sp);
  const L = sp.layers.find(l => l.id === id); if (!L) return;
  if (!L.px) L.px = new Uint8Array(W * H).fill(CLEAR);
  L.px.set(rows.subarray(0, n * W), y0 * W); L.drawn = true;
}
// what's on a spread, from its room. spreads asked for in the same moment (the ones either side of where you are)
// come in one request together; the one you're turning to is asked for on its own, so it never waits on its neighbours
let snapQ = null;
function snapFor(sp) {
  if (!sp.snapP) sp.snapP = new Promise((res, rej) => {
    if (!snapQ) { snapQ = []; setTimeout(flushSnaps, 0); }
    snapQ.push({ sp, res, rej });
  }).then((v) => { sp.snapAt = Date.now(); return v; }).catch((e) => { sp.snapP = null; throw e; });
  return sp.snapP;
}
// a spread near where you are, asked for again (what's drawn there since): put in only once all of it has come,
// so a page turning to it never shows it half there
function refreshSnap(sp) {
  if (sp.refreshing || !sp.snapP) return sp.refreshing || Promise.resolve();
  sp.refreshing = sp.snapP.then(() => new Promise((res, rej) => {
    if (!snapQ) { snapQ = []; setTimeout(flushSnaps, 0); }
    snapQ.push({ sp, res, rej, fresh: true });
  })).catch(() => {}).finally(() => { sp.refreshing = null; });
  return sp.refreshing;
}
async function readFresh(sp, b) {
  if (paint && paint.key === sp.key) return sp.layers;   // (the open spread: its room tells us as it happens)
  if (!sp.layers) applyLayerMeta(sp);
  const tmp = { key: sp.key, layers: sp.layers.map(L => ({ id: L.id, px: null, drawn: L.drawn })), pageEdits: null };
  await readSnap(tmp, b);
  if (paint && paint.key === sp.key) return sp.layers;
  sp.pageEdits = tmp.pageEdits; sp.bwMerged = null;
  for (const L of sp.layers) { const t = tmp.layers.find(x => x.id === L.id); L.px = t ? t.px : null; L.committed = null; if (t && t.drawn) L.drawn = true; }
  sp.ver = (sp.ver || 0) + 1; sp.snapAt = Date.now();
  return sp.layers;
}
function flushSnaps() {
  const q = snapQ; snapQ = null;
  for (let a = 0; a < q.length; a += 4) fetchSnaps(q.slice(a, a + 4));
}
async function fetchSnaps(part) {
  try {
    const one = part.length === 1, keys = part.map(p => p.sp.key).join(',');
    const r = await fetch(`${HEARTH}/book/${one ? 'snap' : 'snaps'}?b=${encodeURIComponent(bookIdNow())}&s=${keys}${authQ()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('the hearth said ' + r.status);
    const u = new Uint8Array(await r.arrayBuffer()), got = new Map();
    if (one) got.set(part[0].sp.key, u);
    else for (let o = 0; o < u.length;) {
      const kl = u[o], key = new TextDecoder().decode(u.subarray(o + 1, o + 1 + kl)), n = new DataView(u.buffer, u.byteOffset + o + 1 + kl, 4).getUint32(0);
      got.set(key, u.subarray(o + 5 + kl, o + 5 + kl + n)); o += 5 + kl + n;
    }
    for (const p of part) {
      const b = got.get(p.sp.key);
      if (!b) { p.rej(new Error('that spread didn\u2019t come')); continue; }
      try { p.res(await (p.fresh ? readFresh(p.sp, b) : readSnap(p.sp, b))); } catch (e) { p.rej(e); }
    }
  } catch (e) { part.forEach(p => p.rej(e)); }
}
async function readSnap(sp, u) {
  if (!sp.layers) applyLayerMeta(sp);
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength); let o = 0;
  while (o + 4 <= u.length) {
    const n = dv.getUint32(o), f = unframe(u.subarray(o + 4, o + 4 + n)); o += 4 + n;
    if (f.type === 0) adoptStack(f.header.meta);
    else if (f.type === 2) putRows(sp, f.header.layer, f.header.band * ROWS, await inflate(f.payload));
  }
  sp.ver = (sp.ver || 0) + 1;
  return sp.layers;
}
// a patch onto a spread: into the open editor if it's showing, and into what's kept of the spread either way
async function putPatch(sp, id, x, y, w, h, vals) {
  const showing = paint && paint.key === sp.key;
  if (id === 'page') {   // (the page: CLEAR means "the scan's own", so it becomes the scan's pixel)
    if (!sp.pageEdits) sp.pageEdits = new Uint8Array(W * H).fill(CLEAR);
    const e = sp.pageEdits, scan = showing ? (await unpack(sp)).bw : null, v2 = showing ? new Uint8Array(vals.length) : null;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i, v = vals[k], X = x + i, Y = y + j; if (X >= W || Y >= H) continue;
      if (v !== SAME) e[Y * W + X] = v;
      if (v2) v2[k] = v === SAME ? SAME : v === CLEAR ? scan[Y * W + X] : v;
    }
    sp.bwMerged = null;
    if (showing) paint.applyRemote('page', x, y, w, h, v2);
  } else if (showing) paint.applyRemote(id, x, y, w, h, vals);
  else { if (!sp.layers) applyLayerMeta(sp); const L = sp.layers.find(l => l.id === id); if (L) { if (!L.px) L.px = new Uint8Array(W * H).fill(CLEAR); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = vals[j * w + i]; if (v !== SAME && x + i < W && y + j < H) L.px[(y + j) * W + x + i] = v; } } }
  sp.ver = (sp.ver || 0) + 1;
}
function sameRows(a, at, b, n) {   // (four bytes at a time; an empty layer here counts as all see-through)
  if (b.length < n) return false;
  if (!a) { for (let i = 0; i < n; i++) if (b[i] !== CLEAR) return false; return true; }
  if (at % 4 === 0 && n % 4 === 0 && b.byteOffset % 4 === 0) { const A = new Uint32Array(a.buffer, a.byteOffset + at, n / 4), B = new Uint32Array(b.buffer, b.byteOffset, n / 4); for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) return false; return true; }
  for (let i = 0; i < n; i++) if (a[at + i] !== b[i]) return false; return true;
}
const live = { ws: null, key: null, ready: false, seq: 0, pending: new Map(), outbox: [], here: 1, tries: 0, timer: 0, chain: Promise.resolve(), sending: Promise.resolve(), cursors: new Set(), curAt: 0, curLast: null, curTimer: 0 };
// everyone's pointer has a colour of its own (the same one for as long as they're there)
const PERSON_COLORS = ['#e8222e', '#ff7a1a', '#1f9e4a', '#00aeef', '#2a6fe0', '#8a3ee0', '#ff2f92', '#8a4b22', '#d9a066', '#7ccf3a', '#1b2a8a', '#ffd21f'];
const personColor = (uid) => { let h = 0; for (const ch of String(uid)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PERSON_COLORS[h % PERSON_COLORS.length]; };
function liveSendCursor(x, y, tool) {   // where your pointer is: at most a dozen times a second (the last one always goes)
  live.curLast = x === null ? { t: 'cur', x: null } : { t: 'cur', x: Math.round(x), y: Math.round(y), tool };
  const send = () => { live.curTimer = 0; if (!live.ws || !live.ready || live.ws.readyState !== 1 || !live.curLast) return; live.ws.send(JSON.stringify(live.curLast)); live.curLast = null; live.curAt = performance.now(); };
  const wait = 200 - (performance.now() - live.curAt);
  if (wait <= 0) send(); else if (!live.curTimer) live.curTimer = setTimeout(send, wait);
}
function liveStatus() {
  if (!paint) return;
  const n = live.here, who = n > 1 ? ` · ${n} people here` : '';
  if (live.ws && live.ready) paint.setStatus((live.pending.size || live.outbox.length ? '◌ sending…' : '● live') + who, live.pending.size ? 'busy' : 'ok');
  else paint.setStatus('○ connecting…' + (live.outbox.length ? ' (your strokes will go when it’s back)' : ''), 'warn');
}
function liveClose() {
  if (paint) for (const uid of live.cursors) paint.setRemoteCursor(uid, null);   // (the last spread's people)
  live.cursors.clear(); clearTimeout(live.curTimer); live.curTimer = 0;
  clearTimeout(live.timer); const ws = live.ws, key = live.key, url = live.url, ready = live.ready; live.ws = null; live.key = null; live.ready = false; live.here = 1;
  // strokes still on their way (sent and not yet confirmed, or waiting to go): they finish going to the spread they were drawn on
  const pend = new Map([...live.pending].map(([id, m]) => [id, m.frame])), out = new Map(live.outbox.splice(0).map(fr => [unframe(fr).header.id, fr]));
  live.pending.clear();
  if (key && url && (pend.size || out.size)) sendLeft(url, ws && ready && ws.readyState === 1 ? ws : null, pend, out, 0);
  else if (ws) { try { ws.close(); } catch (e) {} }
}
// the spread you just left: what you drew there still gets there (on the way out, or over a line of its own), then it lets go
const leftJobs = new Set();
function sendLeft(url, ws, pend, out, tries) {
  const job = {}; leftJobs.add(job);
  const finish = () => { if (!leftJobs.delete(job)) return; clearTimeout(job.t); try { ws.close(); } catch (e) {} };
  const flush = () => { for (const [id, fr] of out) { pend.set(id, fr); ws.send(fr); } out.clear(); if (!pend.size) finish(); };
  const again = () => {   // (the line dropped: everything not confirmed goes again, a little later)
    if (!leftJobs.delete(job)) return; clearTimeout(job.t);
    for (const [id, fr] of pend) out.set(id, fr); pend.clear();
    if (tries < 8) setTimeout(() => sendLeft(url, null, pend, out, tries + 1), Math.min(15000, 800 * 2 ** tries));
    else console.warn('composition: some strokes could not be sent');
  };
  try { if (!ws) ws = new WebSocket(url); } catch (e) { leftJobs.delete(job); ws = null; return setTimeout(() => sendLeft(url, null, pend, out, tries + 1), 2000); }
  ws.binaryType = 'arraybuffer';
  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string') return;   // (the spread's bands: not needed, we're only passing through)
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.t === 'ready') flush();
    else if (m.t === 'ok' || m.t === 'nope') { pend.delete(m.id); if (!pend.size && !out.size) finish(); }
  };
  ws.onclose = again; ws.onerror = () => {};
  job.t = setTimeout(() => { try { ws.close(); } catch (e) {} }, 20000);   // (no answer for a long while: try again)
  if (ws.readyState === 1) flush();   // (the old line, still open and in the room)
}
addEventListener('beforeunload', (e) => {   // closing the tab with strokes still on their way: the browser asks first
  if (ONLINE && (live.pending.size || live.outbox.length || leftJobs.size)) { e.preventDefault(); e.returnValue = ''; }
});
function liveSoon(sp) {   // (staying on a spread: join its room in a moment)
  clearTimeout(live.soon); if (live.key !== sp.key) liveClose();
  live.soon = setTimeout(() => { if (paint && paint.key === sp.key) liveConnect(sp); }, 900);
}
const liveHere = (sp) => { if (live.key !== sp.key) { clearTimeout(live.soon); liveConnect(sp); } };   // (drawing before then: join now)
function liveConnect(sp) {
  if (live.key === sp.key && live.ws) return;
  liveClose(); live.key = sp.key;
  let me = ''; try { const n = localStorage.getItem('scorsby-name') || '', c = localStorage.getItem('scorsby-color') || ''; me = (n ? '&name=' + encodeURIComponent(n.slice(0, 24)) : '') + (/^#[0-9a-f]{6}$/i.test(c) ? '&color=' + encodeURIComponent(c) : ''); } catch (e) {}   // (your scorsby's name and colour, from the planet)
  live.url = HEARTH.replace(/^http/, 'ws') + `/book/live?b=${encodeURIComponent(bookIdNow())}&s=${sp.key}${authQ()}${me}`;
  let ws; try { ws = new WebSocket(live.url); } catch (e) { liveRetry(sp); return; }
  ws.binaryType = 'arraybuffer'; live.ws = ws; liveStatus();
  ws.onmessage = (ev) => { live.chain = live.chain.then(() => onLive(sp, ws, ev.data)).catch((e) => console.warn('composition: live', e)); };   // (one at a time, in order)
  ws.onclose = () => {
    if (live.ws !== ws) return;
    for (const [, m] of live.pending) live.outbox.push(m.frame);   // (sent but not confirmed: they go again; a patch twice is the same patch)
    live.pending.clear(); live.ws = null; live.ready = false; liveStatus(); liveRetry(sp);
  };
}
function liveRetry(sp) {
  clearTimeout(live.timer);
  const wait = Math.min(15000, 800 * 2 ** Math.min(5, live.tries++));
  live.timer = setTimeout(() => { if (paint && paint.key === sp.key && !live.ws) { live.key = null; liveConnect(sp); } }, wait);
}
async function onLive(sp, ws, data) {
  if (live.ws !== ws) return;
  if (typeof data === 'string') {
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    if (m.t === 'hello') { live.tries = 0; adoptStack(m.meta); if (m.look !== undefined) setLook(m.look); }
    else if (m.t === 'look') setLook(m.on);
    else if (m.t === 'ready') { live.ready = true; for (const f of live.outbox.splice(0)) ws.send(f); liveStatus(); }
    else if (m.t === 'ok') { live.pending.delete(m.id); liveStatus(); }
    else if (m.t === 'nope') {
      const was = live.pending.get(m.id); live.pending.delete(m.id); if (m.why && paint) paint.showToast(m.why); liveStatus();
      if (was && was.rec && live.ws === ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'resend', layer: was.rec.layer, y: was.rec.y, h: was.rec.h }));
    }
    else if (m.t === 'here') { live.here = m.n || 1; liveStatus(); }
    else if (m.t === 'meta') adoptStack(m.meta, true);
    else if (m.t === 'cur') { if (!paint) return; if (m.off) { paint.setRemoteCursor(m.uid, null); live.cursors.delete(m.uid); } else { live.cursors.add(m.uid); paint.setRemoteCursor(m.uid, { x: m.x, y: m.y, tool: m.tool, color: m.color || personColor(m.uid), name: m.name || '' }); } }
    else if (m.t === 'gone') { live.cursors.delete(m.uid); if (paint) { paint.setRemoteCursor(m.uid, null); paint.clearWet(m.uid); } }
    else if (m.t === 'dry') { if (paint) paint.clearWet(m.uid); }
    else if (m.t === 'reload') { sp.snapP = null; live.key = null; liveConnect(sp); }   // (a spread put back, or a layer cleared)
    return;
  }
  const f = unframe(new Uint8Array(data)), h = f.header, vals = await inflate(f.payload);
  if (live.ws !== ws) return;
  if (f.type === 2) {   // (a band, as we come in: usually just what we have already, from the snapshot)
    const y0 = h.band * ROWS, n = Math.min(ROWS, H - y0) * W, mine = h.layer === 'page' ? sp.pageEdits : ((sp.layers || []).find(l => l.id === h.layer) || {}).px;
    if (sameRows(mine, y0 * W, vals, n)) return;
    await putPatch(sp, h.layer, 0, y0, W, Math.min(ROWS, H - y0), vals);
    for (const [, m] of live.pending) { const p = m.rec; if (p.layer === h.layer && p.y < y0 + ROWS && y0 < p.y + p.h) await putPatch(sp, p.layer, p.x, p.y, p.w, p.h, p.vals); }   // (ours, still on their way, stay on top)
    return;
  }
  if (f.type === 3) { if (paint && paint.key === sp.key) paint.applyWet(h.from, h.layer, h.x, h.y, h.w, h.h, vals); return; }   // (someone's stroke, still being drawn)
  if (f.type !== 1) return;
  if (h.from && paint && paint.key === sp.key) paint.clearWet(h.from);   // (their finished stroke takes over from its wet ink)
  await putPatch(sp, h.layer, h.x, h.y, h.w, h.h, vals);
  for (const [, m] of live.pending) {   // ours, still on their way: stay on top, as they'll end up in the room
    const p = m.rec; if (p.layer !== h.layer || p.x >= h.x + h.w || h.x >= p.x + p.w || p.y >= h.y + h.h || h.y >= p.y + p.h) continue;
    await putPatch(sp, p.layer, p.x, p.y, p.w, p.h, p.vals);
  }
}
function liveSendStroke(rec) {   // a stroke of ours, done: to the room (in the order they were made)
  const sp = paint && spreads.find(s => s.key === paint.key); if (!sp) return;
  liveHere(sp);
  if (rec.layer === 'page') { if (!sp.pageEdits) sp.pageEdits = new Uint8Array(W * H).fill(CLEAR); for (let j = 0; j < rec.h; j++) for (let i = 0; i < rec.w; i++) { const v = rec.vals[j * rec.w + i]; if (v !== SAME) sp.pageEdits[(rec.y + j) * W + rec.x + i] = v; } sp.bwMerged = null; }
  sp.ver = (sp.ver || 0) + 1;
  live.sending = live.sending.then(async () => {
    const id = ++live.seq, url = live.url, z = await deflate(rec.vals), fr = frame(1, { id, layer: rec.layer, x: rec.x, y: rec.y, w: rec.w, h: rec.h }, z);
    if (live.key !== sp.key) { if (url) sendLeft(url, null, new Map(), new Map([[id, fr]]), 0); return; }   // (the page turned meanwhile: it still goes, to its own spread)
    if (live.ws && live.ready && live.ws.readyState === 1) { live.pending.set(id, { rec, frame: fr }); live.ws.send(fr); } else live.outbox.push(fr);
    liveStatus();
  }).catch((e) => console.warn('composition: send', e));
}
function liveSendWet(rec) {   // a stroke of ours still being drawn (null: it came to nothing): to everyone else, to watch
  const sp = paint && spreads.find(s => s.key === paint.key); if (sp) liveHere(sp);
  if (!sp || !live.ws || !live.ready || live.ws.readyState !== 1) return;
  if (!rec) { live.sending = live.sending.then(() => { if (live.key === sp.key && live.ws && live.ws.readyState === 1) live.ws.send('{"t":"dry"}'); }); return; }
  if (live.wetBusy > 2) return;   // (the line's backed up: skip a beat, the finished stroke is what counts)
  live.wetBusy = (live.wetBusy || 0) + 1;
  live.sending = live.sending.then(async () => {
    const z = await deflate(rec.vals);
    if (live.key === sp.key && live.ws && live.ready && live.ws.readyState === 1) live.ws.send(frame(3, { layer: rec.layer, x: rec.x, y: rec.y, w: rec.w, h: rec.h }, z));
  }).catch(() => {}).finally(() => { live.wetBusy--; });
}
function liveSendMeta() {   // the book's owner changed the layers: the room keeps it, and tells everyone
  if (!live.ws || !live.ready) { if (paint) paint.showToast('not connected: the layers will change once it’s back'); return; }
  const b = STACK.base;
  live.ws.send(JSON.stringify({ t: 'meta', layers: STACK.layers.map(d => ({ id: d.id, name: d.name, visible: d.visible !== false, locked: !!d.locked })), pageAt: b.at || 0, pageLocked: !!b.locked }));
}
// scorsby's book, as the real notebook opens: the inside of the front cover (grey card) facing a blank page,
// then the scans two by two, and the inside of the back cover last, on the right, facing the last page.
// (the inside covers have their own spread key, i0, so every page's spread keeps the key it always had)
const INSIDE = { front: DIR + '/inside-front.webp', facing: DIR + '/inside-facing.webp', back: DIR + '/inside-back.webp' };
// each spread's name for good (keys.json, beside the page list): pages are renumbered when a spread is added or taken out,
// but a spread keeps its name, so what's drawn on it online stays on it. (no list: s01, s02, ... by position)
let SPREAD_KEYS = [];
function notebookSpreads(files) {
  const out = [{ key: 'i0', kind: 'base', left: INSIDE.front, right: INSIDE.facing, overlay: null }];
  const name = (k) => SPREAD_KEYS[k] || 's' + String(k + 1).padStart(2, '0');
  for (let i = 0; i < files.length; i += 2) out.push({ key: name(i / 2), kind: 'base', left: files[i], right: files[i + 1] || null, overlay: null });
  const last = out[out.length - 1];
  if (last.key !== 'i0' && !last.right) last.right = INSIDE.back;   // (an odd last page: the back cover faces it)
  else out.push({ key: name(files.length / 2), kind: 'base', left: null, right: INSIDE.back, overlay: null });
  return out;
}
async function onlineSpreads(list) {   // the book's spreads, as the hearth lists them (scorsby's: its scans, by number)
  let files = [];
  if (!BOOK) { try { files = await (await fetch(filesGet(`${DIR}/manifest.json`), { cache: 'no-store' })).json(); } catch (e) {} }
  if (!BOOK) { try { const r = await fetch(filesGet(`${DIR}/keys.json`), { cache: 'no-store' }); if (r.ok) SPREAD_KEYS = await r.json(); } catch (e) {} }
  if (!BOOK) try {   // (each page picture by its fingerprint: kept by the browser till it changes, never asked about again)
    const h = await (await fetch(filesGet(`${DIR}/hashes.json`), { cache: 'no-store' })).json();
    for (const [n, v] of Object.entries(h || {})) if (!fileVer.has(DIR + '/' + n)) fileVer.set(DIR + '/' + n, v);
  } catch (e) {}
  return list.map((key) => {
    const sp = !BOOK && notebookSpreads(files).find(s => s.key === key);
    return sp || { key, kind: 'new', left: null, right: null, overlay: null };
  });
}

/* ---------------- the book (paint) ---------------- */
async function show(i, dir) {
  i = Math.max(0, Math.min(spreads.length - 1, i));
  const sp = spreads[i], [bw] = await Promise.all([bwFor(sp), layersFor(sp)]);
  if (dir && !cachedPreview(sp)) await Promise.race([makePreview(sp).catch(() => {}), new Promise(r => setTimeout(r, 350))]);
  if (!paint) return;
  idx = i;
  paint.load({ ...loadArgs(sp, i, dir), bw });
  markRead(i);
  if (ONLINE) liveSoon(sp);
  prefetch(i);
}
const pageCount = () => spreads.filter(s => s.kind !== 'cover').length;
function loadArgs(sp, i, dir) {   // what the editor needs to show spreads[i] (the cover is page 0)
  return {
    key: sp.key, bw: null, overlay: sp.overlay, dir, layers: sp.layers, baseMeta: sp.baseMeta, preview: dir ? cachedPreview(sp) : null, cover: sp.kind === 'cover',
    title: sp.kind === 'cover' ? 'the cover' : sp.kind === 'new' && !BOOK ? 'new spread' : 'spread ' + i,
    num: i, total: pageCount(), pageOpen: ONLINE && openSpread(sp.key), canDelete: (!ONLINE || OWNER) && (sp.kind === 'new' && !sp.fixed || (!BOOK && sp.kind === 'base' && (ONLINE ? OWNER : fileSaving))) && pageCount() > 1 && !cardSides(sp).some(Boolean),   // (one of scorsby's own spreads: its owner only, online, or at home with serve.py)   // (the first and last spreads hold the covers' insides)
    hasPrev: i > 0, hasNext: i < spreads.length - 1, atEnd: false,   // (turning on from the last spread to close the book: off for now. atEnd: true and hasNext: true bring it back)
  };
}
// page turns can arrive faster than spreads load; always land on the latest one asked for
async function go(target, quiet) {   // quiet: the page already turned on screen (a dragged turn), so just swap
  navWant = Math.max(0, Math.min(spreads.length - 1, target));
  if (navBusy) return; navBusy = true;
  try { while (paint && navWant !== null && navWant !== idx) { const t = navWant; await show(t, quiet ? 0 : t > idx ? 1 : -1); quiet = false; } }
  finally { navBusy = false; navWant = null; }
}

/* ---------------- the cover: spin it, open it ---------------- */
// the first spread, finished (paper + edits), painted onto the notebook's pages so opening the cover shows it
let pagesFor = null;
// the page canvases hold as many pixels as the pages cover once the book lies open, so the opening
// lands on the same sharpness as the reader that takes over from it
function pageSize() { const r = ScorsbyPaint.readingRect(innerWidth, innerHeight), dpr = window.devicePixelRatio || 1; return [Math.round(r.w / 2 * dpr), Math.round(r.h * dpr)]; }
function drawPages(src) {   // src: a finished spread (any size); each half goes onto its page
  const [pw, ph] = pageSize();
  for (const [id, sx] of [['page-l', 0], ['page-r', src.width / 2]]) {
    const c = document.getElementById(id);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.drawImage(src, sx, 0, src.width / 2, src.height, 0, 0, c.width, c.height);
  }
}
async function paintPages(i) {
  const sp = spreads[i]; if (!sp) return;
  const key = sp.key + ':' + (sp.ver || 0) + ':' + pageSize().join('x') + ScorsbyPaint.paperKey;
  if (pagesFor === key) return;
  try { await makePreview(sp); } catch (e) {}   // the same picture a page turn uses
  drawPages(cachedPreview(sp) || ScorsbyPaint.previewCanvas(await flatFor(sp), null, previewScale())); pagesFor = key;
}

// same list of transform functions as the open pose, so the browser animates each one smoothly between them
const POSE = (a) => `translate(0px, 0px) scale(1) rotateX(-12deg) rotateY(${a}deg) rotateZ(-3deg) translateZ(0px)`;
let angle = 26;                                   // 26 = front, 206 = back (mod 360)
const facingBack = () => Math.round((angle - 26) / 180) % 2 !== 0;
function setAngle(a) { angle = a; nbEl.style.transform = POSE(a); nbEl.classList.toggle('back', facingBack()); }

// the open spread's shadow on the desk (the same as the reader's), so it's already there when the reader takes over
function spreadShadow(on, instant) {
  const el = document.getElementById('spread-shadow'); if (!el) return;
  const r = ScorsbyPaint.readingRect(innerWidth, innerHeight), rad = (ScorsbyPaint.CORNER || 0) * r.w / ScorsbyPaint.SIZE.W;
  // (the same shadow the reader draws: its canvas counts in screen pixels, so 26 and 10 there are 26/dpr and 10/dpr here)
  const dpr = window.devicePixelRatio || 1;
  Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', borderRadius: rad + 'px', boxShadow: `0 ${10 / dpr}px ${26 / dpr}px rgba(0, 0, 0, 0.22)` });
  if (instant) { el.style.transition = 'none'; el.classList.toggle('on', on); void el.offsetWidth; el.style.transition = ''; }
  else el.classList.toggle('on', on);
}
// where the notebook has to sit, flat, for its pages to land exactly on the reader's spread
function openTransform(frontAngle) {
  const r = ScorsbyPaint.readingRect(innerWidth, innerHeight);
  const L = deskEl.clientWidth / 2 - nbEl.offsetWidth / 2, T = deskEl.clientHeight / 2 - nbEl.offsetHeight / 2;
  const w = nbEl.offsetWidth, h = nbEl.offsetHeight, cx = L + w / 2, cy = T + h / 2;
  const s = r.h / (h * 0.976), t = w * 0.06;
  const dx = (r.x + r.w / 2) - cx - s * (L - cx), dy = r.y - cy - s * (T + h * 0.012 - cy);
  return `translate(${dx}px, ${dy}px) scale(${s}) rotateX(0deg) rotateY(${frontAngle}deg) rotateZ(0deg) translateZ(${-(t - 1)}px)`;
}

async function openBook() {
  if (opening || paint || !spreads.length) return; opening = true;
  let stickers = null; window.__stickers.then((s) => { stickers = s; if (paint && paint.setStickers) paint.setStickers(); }, () => {});   // (never waited for: the sheet is big, and the book opens at once. the editor gets it when it's here)
  const first = Math.max(0, Math.min(spreads.length - 1, startAt)); startAt = FIRST;
  idx = first;   // (it opens on page 1, unless a link said another; the cover is page 0, a turn back)
  const bw0 = bwFor(spreads[first]);
  try { await paintPages(first); } catch (e) {}
  const flat = angle - 26 - (facingBack() ? 180 : 0);          // the nearest way round to lying flat, face up
  angle = flat + 26; nbEl.classList.remove('back');
  liftEl.classList.add('busy'); nbEl.classList.add('open'); nbEl.style.transform = openTransform(flat);
  spreadShadow(true);   // (its shadow comes in as the pages open)
  // the editor takes over when the book has really landed (not after a set time: a slow frame can hold the swing back)
  const landed = new Promise(res => {
    let left = 2; const end = () => { nbEl.removeEventListener('transitionend', on); res(); };
    const on = (e) => { if (e.propertyName === 'transform' && (e.target === nbEl || e.target.classList.contains('nb-cover')) && --left <= 0) end(); };
    nbEl.addEventListener('transitionend', on); setTimeout(end, 1800);
  });
  const bw = await bw0;
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));   // (the cover's on its way before the work below)
  try { paperFor(previewScale()); } catch (e) {}   // the paper picture every page turn is laid on, made while the cover opens
  document.body.classList.add('pre');
  paint = ScorsbyPaint.open({
    get stickers() { return stickers; }, instant: true,
    saveTarget: ONLINE ? 'online' : fileSaving ? 'files' : 'browser', online: ONLINE, onStroke: ONLINE ? liveSendStroke : null, onWet: ONLINE ? liveSendWet : null, onCursor: ONLINE ? liveSendCursor : null,
    owner: ONLINE ? OWNER : !/[?&]visitor\b/.test(location.search), pageLockedForVisitors: !BOOK && !ONLINE, pageUnlockable: ONLINE && !BOOK && PAGE_UNLOCK, pageName: BOOK ? null : 'sam scorsby',   // (the page layer, in scorsby's own book: whose pages they are. online it looks locked, till anyone tries the lock)
    bookId: BOOK ? BOOK.id : 'scorsby', maxSpreads: maxSpreads(), canAddSpread: ONLINE ? OWNER || (!BOOK && VISITOR_SPREADS) : undefined,   // (scorsby's book: samuel adds them; anyone too, at its end, if VISITOR_SPREADS)
    onRenameLayer: ONLINE && !OWNER && !BOOK ? (L, name) => hearthCall('/layername', { id: L.id, name, spread: spreads[idx] && spreads[idx].key }).then(() => '', (e) => e.why || 'couldn’t rename it just now') : undefined,
    badge: ONLINE && OWNER && modKey() ? 'mod mode' : null, badgeTip: 'you’re signed in as the moderator: your edits go straight to the live book, for everyone',
    books: allBooks, openShelf, onNewBook: makeBook, canMakeBook, bookProps: () => ({ title: titleOf(), colors: coverColors(), paper: paperOf(), about: aboutOf(), look: ONLINE && !lightProps() ? LOOK : undefined, light: lightProps() }), canDraw: () => !LOOK || OWNER, bookAbout: () => ({ title: BOOK ? titleOf() : defaultName(), about: aboutOr() }), bookFacts, showAbout: aboutWindow, onReport: ONLINE && BOOK && !OWNER ? reportWindow : undefined, aboutMax: ABOUT_MAX, canEditBook: ONLINE ? OWNER || !BOOK : !!BOOK || !/[?&]visitor\b/.test(location.search), onBookProps: setBookProps, onEdit: countEdit, onOpenBook: (id) => { location.href = bookUrl(id); },
    canDeleteBook: !!BOOK, onDeleteBook: (id) => { const b = id || (BOOK && BOOK.id); if (b) deleteBook(b); },   // (paint asks first)   // (the default book's page is yours alone) (add ?visitor to see the book as a visitor will: no layer controls, hiding just for you)
    onSave: (key, diff, pages) => saveSpread(key, diff, pages).catch((e) => { console.warn(e); return { error: String(e.message || e).slice(0, 80) }; }),
    onNav: (d, quiet) => { const t = (navWant !== null ? navWant : idx) + d; if (t > spreads.length - 1) return; go(t, quiet); },   // (past the last page: nothing, for now. closeAtEnd() closes it onto its back cover)
    onGoto: (i) => go(i),
    onPeekAt: (i) => { const s = spreads[i]; if (!s) return; peekKey = s.key; Promise.all([unpack(s), ONLINE ? snapFor(s) : null]).then(() => makePreview(s)).catch(() => {}); },
    onExportPDF: (o, progress) => exportBookPDF(o, progress),
    coverArt, buyUrl: () => BOOK || !BUY_SHOWN ? null : BUY_URL, shareUrl: () => shareLink(bookUrl(BOOK ? BOOK.id : null)), sharePage: () => idx > 1 ? { url: pageLink(), label: `page ${idx}` } : null, bookTitle: () => titleOf(),
    onSaveLayer: (key, L, snap, pages) => saveLayer(key, L, snap, pages).catch((e) => { console.warn(e); return { error: String(e.message || e).slice(0, 80) }; }),
    onLayersMeta: (key) => layersMetaChanged(key),
    onDeleteLayer: (key, L) => deleteLayer(key, L),
    peek: async (d) => { const sp = spreads[idx + d]; if (!sp) return null; const bw = await bwFor(sp); try { await makePreview(sp); } catch (e) {} return { bw, overlay: sp.overlay, preview: cachedPreview(sp), cover: sp.kind === 'cover' }; },   // (its picture made away from the page, if it isn't yet)
    onAddAfter: async () => {
      if (pageCount() >= maxSpreads()) return;
      const at = idx === spreads.length - 1 && idx > FIRST ? idx - 1 : idx;   // (on the last spread: in before it, so the back cover stays where it is)
      if (ONLINE) {   // (the owner adds it at the hearth; everyone's list of spreads comes from there)
        try { const j = await hearthCall('/pages', { op: 'add', after: spreads[at].key }); const fresh = await onlineSpreads(j.spreads), had = new Map(spreads.map(s => [s.key, s])); spreads.splice(1, spreads.length - 1, ...fresh.map(s => had.get(s.key) || s)); spreads.forEach(sp => { if (!sp.layers) applyLayerMeta(sp); }); const nu = spreads.findIndex(s => !had.has(s.key)); go(nu > 0 ? nu : at + 1); }   // (wherever the hearth put it)
        catch (e) { if (paint) paint.showToast(e.why || 'couldn’t add a spread just now'); }
        return;
      }
      if (!BOOK && fileSaving) {   // (scorsby's book at home: two blank pages into the files, after this spread)
        try { const r = await fetch('./__composition/add-spread?after=' + encodeURIComponent(spreads[at].key), { method: 'POST' }); if (!r.ok) throw new Error(await r.text()); }
        catch (e) { if (paint) paint.showToast('couldn’t add a spread: ' + String(e.message || e).slice(0, 60)); return; }
        await refreshFromFiles(at + 1); return;
      }
      const key = 'n' + Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
      spreads.splice(at + 1, 0, { key, kind: 'new', left: null, right: null, overlay: null });
      await persistAdded(); go(at + 1);
    },
    onDelete: async (key) => {
      const k = spreads.findIndex(s => s.key === key); if (k < 0) return;
      if (ONLINE) {
        try { await hearthCall('/pages', { op: 'remove', spread: key }); spreads.splice(k, 1); await show(Math.max(FIRST, k - 1), 0); }
        catch (e) { if (paint) paint.showToast(e.why || 'couldn’t remove it just now'); }
        return;
      }
      if (!BOOK && fileSaving && spreads[k].kind === 'base') {   // (one of scorsby's own, at home: its pages come out of the files; serve.py keeps them in pages_removed/)
        try { const r = await fetch('./__composition/remove-spread?key=' + encodeURIComponent(key), { method: 'POST' }); if (!r.ok) throw new Error(await r.text()); }
        catch (e) { if (paint) paint.showToast('couldn’t take it out: ' + String(e.message || e).slice(0, 60)); return; }
        await refreshFromFiles(k - 1); return;   // (the book as the files are now, still open)
      }
      spreads.splice(k, 1); try { await Store.saveOverlay(key, null); } catch (e) {}
      await persistAdded(); await show(Math.max(FIRST, k - 1), 0);
    },
    onClose: (shown) => {   // the reader fades away over the open notebook showing this same spread, then the cover closes
      paint = null; const here = idx; if (ONLINE) liveClose();
      spreadShadow(true, true); setTimeout(() => spreadShadow(false), 300);
      if (spreads[here] && spreads[here].kind === 'cover') {   // (on the cover: over the closed book, its front where the front was)
        paintCoverInk();
        nbEl.classList.add('snap'); nbEl.classList.remove('open'); nbEl.style.transform = openTransform(angle - 26); void nbEl.offsetWidth; nbEl.classList.remove('snap');
        deskEl.classList.remove('away');
        setTimeout(() => { liftEl.classList.remove('busy'); setAngle(angle); setTimeout(() => paintPages(FIRST).catch(() => {}), 1000); }, 330);
        return;
      }
      drawPages(shown); pagesFor = spreads[here] ? spreads[here].key + ':' + (spreads[here].ver || 0) : null;
      nbEl.style.transform = openTransform(angle - 26); deskEl.classList.remove('away');
      const atEnd = closingAtEnd, finish = atEnd && endReady; closingAtEnd = false;
      if (finish) { clearTimeout(endTimer); setTimeout(finishRead, 1300); }   // (the last page turned: read to the end)
      setTimeout(() => {
        nbEl.classList.remove('open'); liftEl.classList.remove('busy'); setAngle(atEnd && !facingBack() ? angle + 180 : angle);   // (from the last page it closes onto its back)
        if (here !== FIRST) setTimeout(() => paintPages(FIRST).catch(() => {}), 1000);   // the next opening starts at the beginning again
        paintCoverInk();
      }, 330);
    },
  });
  const sp = spreads[first];
  await layersFor(sp);
  paint.load({ ...loadArgs(sp, first, 0), bw });
  markRead(first);
  if (ONLINE) liveConnect(sp);
  await landed;
  document.body.classList.remove('pre'); paint.reveal();
  prefetch(first);
  requestAnimationFrame(() => requestAnimationFrame(() => { deskEl.classList.add('away'); opening = false; }));
}

/* ---------------- boot ---------------- */
async function boot() {
  if (ONLINE) {
    const want = Q0.get('book') || 'scorsby';
    try {
      const ids = [...new Set([...Object.keys(bookKeys()), want])].filter(x => x !== 'scorsby').slice(0, 60);
      const [info, list] = await Promise.all([hearthCall('/info', null, want), listBooks({ ids }).catch(() => ({ books: [] }))]);
      onlineBooks = list.books || []; OWNER = !!info.mine; LOOK = !!info.look; UNLISTED = !!info.unlisted;
      const v = { title: cleanTitle(info.title || '') || 'scorsby', colors: cleanColors(info.colors), paper: cleanPaper(info.paper), about: cleanAbout(info.about) };
      if (info.isDefault) MINE = v; else BOOK = { id: info.id, ...v };
      ScorsbyPaint.setPaperTint(v.paper);
      spreads.push(...await onlineSpreads(info.spreads || []));
    } catch (e) {
      console.warn('composition: the hearth', e);
      document.body.classList.add('ready', 'shown');
      if (e.gate) { gatePrompt(); return; }   // (a preview, and no word yet: ask for it)
      const d = document.createElement('p'); d.style.cssText = 'position:fixed;inset:auto 0 40% 0;text-align:center;font:15px Monaco,Menlo,monospace;z-index:9';
      d.textContent = e.why || 'the book couldn’t reach the hearth just now. try again in a moment.'; document.body.appendChild(d); return;
    }
  }
  if (!BOOK && !ONLINE) {
    try { const r = await fetch(`./${DIR}/keys.json`, { cache: 'no-store' }); if (r.ok) SPREAD_KEYS = await r.json(); } catch (e) {}
    const list = await (await fetch(filesGet(`${DIR}/manifest.json`), { cache: 'no-store' })).json();
    spreads.push(...notebookSpreads(list));
  }
  showTitle(); booksMenu(); setTimeout(() => sweepEmptyBooks().catch(() => {}), 2000);   // (empty books from days ago)
  window.__stickers = (async () => {
    const meta = await (await fetch('./stickers.json', { cache: 'no-cache' })).json();   // (always the current list; its v names the sheet's version)
    const img = await loadImg(meta.atlas + (meta.v ? '?v=' + meta.v : '')); return { img, items: meta.items };
  })();
  window.__stickers.catch(() => {});
  await initStore(); await detectFileSaving();
  if (fileSaving) { console.log('composition: edits are saved into the page files'); setTimeout(flushBrowserEdits, 1500); }
  try {
    const st = await Store.load();
    spreads.forEach(s => { if (st.overlays[s.key]) s.overlay = st.overlays[s.key]; });
    for (const k of Object.keys(st.overlays)) if (k.includes('#L')) pendingLayers.set(k, st.overlays[k]);
    if (ONLINE) {}   // (its spreads came from the hearth)
    else if (BOOK) {   // your own book: its spreads, in its order (the first time, a fresh set of blank ones)
      let order = null; try { order = await Store.loadMeta('order'); } catch (e) {}
      if (!Array.isArray(order) || !order.length) { order = Array.from({ length: NEW_SPREADS }, (_, i) => 'p' + (i + 1)); try { await Store.saveMeta('order', order); } catch (e) {} }
      for (const key of order) spreads.push({ key, kind: 'new', left: null, right: null, overlay: st.overlays[key] || null });
    } else if (fileSaving && (st.added || []).length) {   // (spreads added before they went into the files: into the files now, keeping their names)
      for (const a of st.added) { try { await fetch('./__composition/add-spread?after=' + encodeURIComponent(a.after) + '&key=' + encodeURIComponent(a.key), { method: 'POST' }); } catch (e) {} }
      try { await Store.saveAdded([]); } catch (e) {}
      location.reload(); return;
    } else (st.added || []).forEach(a => {
      const at = spreads.findIndex(s => s.key === a.after); if (at < 0 || spreads.some(s => s.key === a.key)) return;
      spreads.splice(at + 1, 0, { key: a.key, kind: 'new', left: null, right: null, overlay: st.overlays[a.key] || null });
    });
  } catch (e) { console.warn('store load failed', e); }
  try { await loadLayerMeta(); } catch (e) { console.warn('layers load failed', e); }
  const titled = showTitle(); if (!BOOK) booksMenu();   // (scorsby's book's own name, from its layers file)
  spreads.unshift({ key: 'c0', kind: 'cover', left: DIR + '/cover-back.webp', right: DIR + '/cover-front.webp', overlay: null });   // (names for its layers' files)
  spreads.forEach(applyLayerMeta);
  loadCoverLabels();
  // the book appears once its cover is all there: the title written, its drawings, its colours (never waiting more than a few seconds)
  const pics = ['cover-front-blank.webp', 'cover-back.webp', 'cover-front-labels-blank.webp', 'cover-back-labels.webp'].map(u => loadImg(u).catch(() => {}));
  await Promise.race([Promise.all([titled, paintCoverInk().catch(() => {}), marbleReady(), ...pics]), new Promise(r => setTimeout(r, 5000))]);
  prefetch(FIRST - 1); const firstPages = paintPages(FIRST).catch(() => {});   // (the first pages come on while scorsby's face is still being drawn)
  await Promise.race([window.__loaderDone || null, new Promise(r => setTimeout(r, 8000))]);
  requestAnimationFrame(() => document.body.classList.add('shown'));
  await firstPages;
  document.body.classList.add('ready');
  { const p = parseInt(Q0.get('p'), 10); if (p >= 0 && p < spreads.length) { startAt = p; window.__openWhenReady = true; paintPages(p).catch(() => {}); } }   // (a link to a page: open straight there)
  if (window.__openWhenReady) openBook();
  window.__book = { spreads, get idx() { return idx; }, openBook, go, get paint() { return paint; }, get Store() { return Store; } };
}

/* ---------------- page 0: the cover, drawn on ---------------- */
// the cover spread is the book's outside laid flat: the back on the left, the front on the right. what's under the
// layers is the cover itself (its kaleidoscope, labels and title), drawn here for the editor, page turns and the PDF.
const LBL = { back: null, front: null, titled: null, titleFor: '' };
function loadCoverLabels() {
  loadImg('cover-back-labels.webp').then(i => { LBL.back = i; }, () => {});
  loadImg('cover-front-labels-blank.webp').then(i => { LBL.front = i; titledFront(); }, () => {});
}
async function titledFront() {   // the front's labels with the book's title on its nametag
  if (!LBL.front) return null;
  const t = titleOf(); if (LBL.titled && LBL.titleFor === t) return LBL.titled;
  const c = document.createElement('canvas'); c.width = LBL.front.naturalWidth; c.height = LBL.front.naturalHeight;
  const x = c.getContext('2d'); x.drawImage(LBL.front, 0, 0); await drawTitle(x, c.width, c.height, t);
  LBL.titled = c; LBL.titleFor = t; return c;
}
const coverKal = [];   // a kaleidoscope for each side, drawn at about the size it's shown
function coverArt(x, ox, oy, w, h, t) {
  const fw = w / 2, dpr = Math.min(2, window.devicePixelRatio || 1), cw = Math.max(2, Math.min(1400, Math.round(fw * dpr))), ch = Math.max(2, Math.round(cw * h / fw));
  const [ca, cb] = coverColors();
  if (LBL.titleFor !== titleOf()) titledFront();
  [[0, FOLD_BACK, LBL.back], [1, FOLD_FRONT, LBL.titleFor === titleOf() ? LBL.titled : LBL.front]].forEach(([side, fold, lbl]) => {
    let k = coverKal[side];
    if (k === undefined) { const c = document.createElement('canvas'); k = coverKal[side] = { c, m: ScorsbyPaint.marble(c, 'marble.webp') }; }
    const desk = deskKal[side]; if (k.m && desk && desk.t0 !== null) k.m.t0 = desk.t0;
    if (k.m) { if (k.c.width !== cw || k.c.height !== ch) { k.c.width = cw; k.c.height = ch; } k.m.draw(t, ca, cb, ch * 0.5, fold); x.drawImage(k.c, ox + side * fw, oy, fw, h); }
    else { x.fillStyle = ScorsbyPaint.PALETTE[ca]; x.fillRect(ox + side * fw, oy, fw, h); }
    if (lbl) x.drawImage(lbl, ox + side * fw, oy, fw, h);
  });
}
// one side of the cover's drawing (see-through where there's none), at 1/s of the size: back = half 0, front = half 1
function coverInkCanvas(sp, half, s) {
  const ls = (sp.layers || []).filter(L => L.visible && L.px); if (!ls.length) return null;
  s = Math.max(1, s | 0);
  const w = Math.ceil(PW / s), h = Math.ceil(H / s), c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), id = x.createImageData(w, h), d = id.data; let any = false;
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const i = Math.min(H - 1, y * s) * W + half * PW + Math.min(PW - 1, xx * s);
    for (let k = ls.length - 1; k >= 0; k--) { const v = ls[k].px[i]; if (v === CLEAR) continue; const n = PAL_RGB[v], o = (y * w + xx) * 4; d[o] = n >> 16; d[o + 1] = (n >> 8) & 255; d[o + 2] = n & 255; d[o + 3] = 255; any = true; break; }
  }
  if (!any) return null;
  x.putImageData(id, 0, 0); return c;
}
async function paintCoverInk() {   // the closed book on the desk shows what's drawn on its cover
  const sp = spreads.find(x => x.kind === 'cover'); if (!sp) return;
  try { await layersFor(sp); } catch (e) { return; }
  for (const [sel, half] of [['.nb-back', 0], ['.nb-front', 1]]) {
    const face = document.querySelector('#notebook ' + sel); if (!face) continue;
    let c = face.querySelector('canvas.ink'); if (!c) { c = document.createElement('canvas'); c.className = 'ink'; face.appendChild(c); }
    const ink = coverInkCanvas(sp, half, HALF ? 2 : 4);
    if (!ink) { c.width = c.height = 1; c.getContext('2d').clearRect(0, 0, 1, 1); continue; }
    c.width = ink.width; c.height = ink.height; const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(ink, 0, 0);
  }
}

// the covers' marble, alive: a small canvas per cover, drawn about 25 times a second while the book is closed
// each folds down the middle of its marble, not counting the spine tape (measured on the cover photos: the tape
// covers the front's left 8.9% and the back's right 7.6%)
const FOLD_FRONT = (0.089 + 1) / 2, FOLD_BACK = (1 - 0.076) / 2;
const deskKal = [];   // the closed book's marbles: [back, front]
function marbleReady() {   // (the live marble has its picture, or there isn't one)
  if (!deskKal.length) return Promise.resolve();
  return new Promise(res => { const t0 = performance.now(), check = () => (deskKal.every(m => m.drawn) || performance.now() - t0 > 4000) ? requestAnimationFrame(() => res()) : setTimeout(check, 30); check(); });   // (drawn: its first real frame is on screen)
}
function coverMarble() {
  const list = [];
  for (const c of document.querySelectorAll('#notebook canvas.kal')) { const m = ScorsbyPaint.marble ? ScorsbyPaint.marble(c, 'marble.webp') : null; if (!m) return; list.push([c, m, c.closest('.nb-back') ? FOLD_BACK : FOLD_FRONT]); deskKal[c.closest('.nb-back') ? 0 : 1] = m; }
  document.body.classList.add('kal');
  let last = 0;
  const step = (t) => {
    requestAnimationFrame(step);
    if (paint || document.hidden || t - last < 40) return; last = t;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const [c, m, cx] of list) {
      const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr); if (!w || !h) continue;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const [ca, cb] = coverColors(); m.draw(t / 1000, ca, cb, h * 0.5, cx); if (m.ready) m.drawn = true;   // flecks about the size of the photo's (in the book's colours)
    }
  };
  requestAnimationFrame(step);
}

document.addEventListener('DOMContentLoaded', () => {
  nbEl = document.getElementById('notebook'); deskEl = document.getElementById('desk'); liftEl = document.getElementById('lift');
  setAngle(26);
  try { coverMarble(); } catch (e) { console.warn('cover marble', e); }
  const tryOpen = () => { if (document.body.classList.contains('ready')) openBook(); else window.__openWhenReady = true; };
  // drag sideways to turn the book over; a tap opens it
  let drag = null;
  // on or near the book: inside the box it covers on screen, with a little room round it. (The browser's own
  // hit-testing of the tilted 3D book missed taps on its edges and corners.) Hovering there lifts it.
  const nearBook = (e) => { const r = nbEl.getBoundingClientRect(), m = 14; return e.clientX > r.left - m && e.clientX < r.right + m && e.clientY > r.top - m && e.clientY < r.bottom + m; };
  deskEl.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') liftEl.classList.toggle('hover', !drag && !paint && nearBook(e)); });
  deskEl.addEventListener('pointerleave', () => liftEl.classList.remove('hover'));
  deskEl.addEventListener('pointerdown', (e) => {
    if (opening || paint || nbEl.classList.contains('open') || e.target.closest('#home, #books, #makebook, #shelf, #aboutwin, #reportwin') || e.button > 0) return;
    drag = { x: e.clientX, a: angle, moved: false, onBook: nearBook(e), t0: performance.now(), lastX: e.clientX, lastT: performance.now(), v: 0 };
    deskEl.setPointerCapture(e.pointerId);
  });
  deskEl.addEventListener('pointermove', (e) => {
    if (!drag) return; const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 10) { drag.moved = true; nbEl.classList.add('dragging'); deskEl.classList.add('dragging'); liftEl.classList.add('busy'); }
    if (drag.moved) {
      const now = performance.now(); drag.v = (e.clientX - drag.lastX) / Math.max(1, now - drag.lastT); drag.lastX = e.clientX; drag.lastT = now;
      setAngle(drag.a + dx * 0.5);
    }
  });
  const endDrag = (e, cancelled) => {
    if (!drag) return; const d = drag; drag = null;
    const slip = d.moved && performance.now() - d.t0 < 280 && Math.abs(e.clientX - d.x) < 28;   // a quick tap whose hand moved a little
    nbEl.classList.remove('dragging'); deskEl.classList.remove('dragging');
    if (!d.moved || slip) { if (slip) { setAngle(d.a); liftEl.classList.remove('busy'); } if (!cancelled && d.onBook) tryOpen(); return; }
    liftEl.classList.remove('busy');
    const k0 = Math.round((d.a - 26) / 180); let k = Math.round((angle - 26) / 180);
    if (k === k0 && Math.abs(d.v) > 0.6) k = k0 + Math.sign(d.v);   // a quick flick carries it over even if it didn't get halfway
    k = Math.max(k0 - 1, Math.min(k0 + 1, k));                       // one side per drag
    setAngle(26 + 180 * k);
  };
  deskEl.addEventListener('pointerup', (e) => endDrag(e, false));
  deskEl.addEventListener('pointercancel', (e) => endDrag(e, true));
  nbEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tryOpen(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setAngle(angle + (e.key === 'ArrowRight' ? 180 : -180)); }
  });
  window.addEventListener('resize', () => { if (nbEl.classList.contains('open') && !paint) nbEl.style.transform = openTransform(angle - 26); });
  boot();
});
})();
