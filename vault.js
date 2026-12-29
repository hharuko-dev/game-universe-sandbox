// ============================================================
// BERKAS SIMULASI: mengubah seluruh keadaan menjadi teks JSON dan kembali, lalu menyimpannya
// di browser (IndexedDB) bila tersedia. Tidak mengenal Three.js selain kelas Color yang diberikan.
// ============================================================
const FORMAT = 'web-universe-sandbox', VERSION = 1, SKIP = new Set(['__proto__', 'constructor', 'prototype', 'onDrop', 'struck']);
const ARRAYS = { Float64Array, Float32Array, Int32Array, Uint8Array, Uint16Array, Uint32Array };

const toBase = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
const fromBase = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

// classes: { nama: konstruktor } untuk objek yang punya metode, supaya prototipenya kembali.
export function encode(x, classes) {
  if (x === undefined || typeof x === 'function' || typeof x === 'symbol') return undefined;
  if (typeof x === 'number') return Number.isFinite(x) ? x : { $: 'num', v: String(x) };
  if (x === null || typeof x !== 'object') return x;
  if (ArrayBuffer.isView(x)) return { $: 'arr', t: x.constructor.name, v: toBase(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)) };
  if (x.isColor) return { $: 'color', v: [x.r, x.g, x.b] };
  if (Array.isArray(x)) return x.map(y => encode(y, classes) ?? null);
  if (x instanceof Map) return { $: 'map', v: [...x].map(([k, y]) => [encode(k, classes), encode(y, classes) ?? null]) };
  if (x instanceof Set) return { $: 'set', v: [...x].map(y => encode(y, classes)) };
  const out = {};
  for (const [k, y] of Object.entries(x)) { const v = SKIP.has(k) ? undefined : encode(y, classes); if (v !== undefined) out[k] = v; }
  const name = Object.keys(classes).find(n => Object.getPrototypeOf(x) === classes[n].prototype);
  return name ? { $: name, v: out } : out;
}
export function decode(x, classes, Color, depth = 0) {
  if (depth > 40) throw new Error('berkas terlalu dalam');
  if (x === null || typeof x !== 'object') return x;
  const down = y => decode(y, classes, Color, depth + 1);
  if (Array.isArray(x)) return x.map(down);
  const plain = o => { const out = {}; for (const k of Object.keys(o)) if (!SKIP.has(k)) out[k] = down(o[k]); return out; };
  if (!('$' in x)) return plain(x);
  switch (x.$) {
    case 'num': return Number(x.v);
    case 'arr': { const T = Object.hasOwn(ARRAYS, x.t) && ARRAYS[x.t]; if (!T) throw new Error('jenis larik tidak dikenal'); return new T(fromBase(x.v).buffer); }
    case 'color': return new Color(...x.v.map(Number));
    case 'map': return new Map(x.v.map(([k, y]) => [down(k), down(y)]));
    case 'set': return new Set(x.v.map(down));
    default: if (!Object.hasOwn(classes, x.$)) throw new Error('isi berkas tidak dikenal'); return Object.assign(Object.create(classes[x.$].prototype), plain(x.v));
  }
}
export const wrap = (name, state, classes) => JSON.stringify({ format: FORMAT, version: VERSION, name, saved: new Date().toISOString(), state: encode(state, classes) });
export function unwrap(text, classes, Color) {
  let file;
  try { file = JSON.parse(text); } catch { throw new Error('bukan berkas simulasi'); }
  if (file?.format !== FORMAT) throw new Error('bukan berkas simulasi');
  if (!(file.version <= VERSION)) throw new Error('berkas ini dari versi aplikasi yang lebih baru');
  const s = decode(file.state, classes, Color);
  check(s);
  return { name: String(file.name ?? 'Simulasi').slice(0, 80), state: s };
}
function check(s) {
  const bad = why => { throw new Error('berkasnya rusak: ' + why); }, num = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi;
  if (!Array.isArray(s?.bodies) || s.bodies.length > 1000) bad('daftar benda');
  const ids = new Set();
  for (const b of s.bodies) {
    if (!b || typeof b.id !== 'string' || !b.id || ids.has(b.id)) bad('nama benda');
    ids.add(b.id);
    b.name = String(b.name ?? b.id).slice(0, 80);
    if (!num(b.mass, 0, 1e12) || !num(b.radius, 0, 1e6) || !Array.isArray(b.spin) || b.spin.length !== 3 || !b.spin.every(Number.isFinite)) bad(b.name);
  }
  if (!Array.isArray(s.arrays) || s.arrays.length !== 5) bad('posisi');
  for (const a of s.arrays) if (!(a instanceof Float64Array) || a.length !== 3 * s.bodies.length || !a.every(Number.isFinite)) bad('posisi');
  for (const k of ['looks', 'born', 'lags', 'angles', 'climates', 'pacing']) if (!(s[k] instanceof Map)) bad(k);
  for (const k of ['spawned', 'locked']) if (!(s[k] instanceof Set)) bad(k);
  if (!num(s.now, 0, 1e9) || !num(s.steps, 0, 1e15) || !num(s.serial, 0, 1e9) || !num(s.hits, 0, 1e9)) bad('waktu');
  const swarm = (x, keys) => keys.every(k => x[k] instanceof Float64Array && x[k].length === x.pos.length && x[k].every(Number.isFinite)) && x.pos.length <= 30000 && x.pos.length % 3 === 0;
  if (s.belt && !swarm(s.belt, ['pos', 'vel', 'acc', 'prev'])) bad('sabuk');
  if (s.belt && (!Array.isArray(s.beltTurn) || s.beltTurn.length !== s.belt.pos.length / 3)) bad('sabuk');
  if (!Array.isArray(s.rings) || s.rings.length > 24) bad('cincin');
  for (const r of s.rings) if (typeof r.host !== 'string' || !swarm(r, ['pos', 'vel'])) bad('cincin');
  if (!s.rules || !num(s.rules.gain, 0, 10) || ![1, -1].includes(s.rules.arrow)) bad('aturan');
}

// Daftar simpanan. Bila browser menolak penyimpanan, daftarnya hanya hidup selama halaman terbuka.
export function createShelf() {
  const memory = new Map();
  let kept = true;
  const open = new Promise((ok, no) => { try { const r = indexedDB.open('simulasi', 1); r.onupgradeneeded = () => r.result.createObjectStore('berkas', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('terkunci')); } catch (e) { no(e); } });
  open.catch(() => { kept = false; });
  const run = async (mode, act) => { const db = await open; return new Promise((ok, no) => { const t = db.transaction('berkas', mode), r = act(t.objectStore('berkas')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); };
  return {
    get lasting() { return kept; },
    async list() { let far = []; try { far = await run('readonly', s => s.getAll()); } catch { kept = false; } return [...far, ...memory.values()].map(({ text, ...x }) => x).sort((a, b) => b.at - a.at); },
    async put(x) { try { await run('readwrite', s => s.put(x)); } catch { kept = false; memory.set(x.id, x); } },
    async get(id) { return memory.get(id) ?? await run('readonly', s => s.get(id)).catch(() => undefined); },
    async drop(id) { if (!memory.delete(id)) await run('readwrite', s => s.delete(id)).catch(() => {}); }
  };
}
// Memberikan berkas kepada pengguna. Di dalam Artifact lewat izin `downloads`; di tempat lain
// lewat tautan unduh biasa. Mengembalikan 'saved', 'declined', atau 'unavailable'.
export async function give(filename, data) {
  if (window.claude?.use) {
    const d = await window.claude.use('downloads').catch(() => null);
    if (!d) return 'unavailable';
    try { await d.save({ filename, data }); return 'saved'; } catch (e) { return ['declined', 'rate_limited'].includes(e?.code) ? 'declined' : 'unavailable'; }
  }
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: 'application/json' })), a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'saved';
}
