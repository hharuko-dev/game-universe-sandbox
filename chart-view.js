// ============================================================
// MODE BAGAN: benda di simulasi disusun sebagai deret ukuran, pohon orbit, sebaran, atau
// diagram Hertzsprung-Russell. Kanvas 2D di atas tampilan 3D; datanya dibaca dari `read()`.
// ============================================================
const INK = '#eaeaea', SOFT = '#9a9aa0', LINE = '#2a2a2e', FAINT = '#1b1b1e', BACK = '#080808', FONT = '"Plus Jakarta Sans", system-ui, sans-serif';

export const MEASURES = { radius: 'Radius', mass: 'Massa', density: 'Kerapatan', temp: 'Suhu', orbit: 'Jarak orbit' };

// read() -> [{ id, name, kind: 'star'|'planet'|'moon'|'small'|'compact', radius, mass, density, temp, light, orbit, host, color }]
// say(ukuran, nilai) -> teks; per(ukuran) = pengali ke satuan yang ditampilkan; portrait(id) -> { image, span } atau null; pick(id) saat benda diklik.
export function createChart({ canvas, hint, read, say, per, portrait, pick, track }) {
  const g = canvas.getContext('2d'), set = { form: 'row', sort: 'radius', real: false, x: 'mass', y: 'radius' };
  let W = 0, H = 0, dpr = 1, items = [], hover = null, pan = 0, zoom = 1, wide = 0, drag = null, rows = [];

  const text = (t, x, y, { size = 12, color = SOFT, align = 'center', weight = 400 } = {}) => { g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(t, x, y); return g.measureText(t).width; };
  const measure = (t, size = 12, weight = 400) => { g.font = `${weight} ${size}px ${FONT}`; return g.measureText(t).width; };
  function disc(b, x, y, r) {
    items.push({ b, x, y, r: Math.max(r, 7) });
    const p = r > 2.5 && portrait(b.id);
    if (p) {
      const s = 2 * r * p.span;
      g.save();
      if (b.kind === 'star') { g.beginPath(); g.arc(x, y, r, 0, 7); g.clip(); }         // tanpa korona, supaya tepinya tegas
      g.globalCompositeOperation = 'lighten'; g.drawImage(p.image, x - s / 2, y - s / 2, s, s);
      g.restore();
    }
    else { g.beginPath(); g.arc(x, y, Math.max(1, r), 0, 7); g.fillStyle = b.color; g.fill(); }
    if (hover?.id === b.id) { g.beginPath(); g.arc(x, y, Math.max(r, 4) + 3.5, 0, 7); g.strokeStyle = INK; g.lineWidth = 1; g.stroke(); }
  }
  const line = (x0, y0, x1, y1, color = LINE) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.strokeStyle = color; g.lineWidth = 1; g.stroke(); };
  const none = t => text(t, W / 2, H / 2, { size: 13 });

  function row() {
    const key = set.sort, list = rows.filter(b => b[key] > 0).sort((a, b) => b[key] - a[key]);
    if (!list.length) return none('Belum ada benda.');
    const most = Math.max(...list.map(b => b.radius)), top = Math.min(H * .34, W * .3, 210) * (set.real ? zoom : 1), y = H * .46;
    const size = b => set.real ? top * b.radius / most : Math.max(2.5, top * (b.radius / most) ** .42);
    let x = 28 - pan;
    const low = Math.min(H - 46, y + Math.min(H * .34, 210) + 26);
    for (const b of list) {
      const r = size(b), value = say(key, b), half = Math.max(r, measure(b.name, 12, 500) / 2, measure(value, 11) / 2);
      x += half;
      if (x + half > 0 && x - half < W) {
        disc(b, x, y, r);
        if (r < Math.min(H * .34, 210) * .8) line(x, y + r + 5, x, low - 13, FAINT);
        text(b.name, x, low, { color: INK, weight: 500 }); text(value, x, low + 17, { size: 11 });
      }
      x += half + 22;
    }
    wide = x + pan;
  }

  function tree() {
    const by = new Map(rows.map(b => [b.id, b])), moons = new Map(), heads = rows.filter(b => b.kind === 'star' || b.kind === 'compact');
    for (const b of rows) if (b.host && by.has(b.host)) moons.set(b.host, [...moons.get(b.host) ?? [], b]);
    const rest = rows.filter(b => !heads.includes(b) && !(b.host && by.has(b.host))).sort((a, b) => (a.orbit || 1e9) - (b.orbit || 1e9));
    if (!rows.length) return none('Belum ada benda.');
    const y = Math.max(96, H * .3), size = b => Math.min(30, Math.max(4, 9 + 8 * Math.log10(b.radius / 6371)));
    let x = 24 - pan, half2 = 0;
    const first = x;
    const put = (b, r) => {
      const label = b.orbit ? say('orbit', b) : '', half = Math.max(r, measure(b.name, 12, 500) / 2, measure(label, 11) / 2, 34);
      x += half;
      const list = (moons.get(b.id) ?? []).sort((p, q) => p.orbit - q.orbit);
      if (list.length) line(x, y + 58, x, y + 62 + 28 * list.length - 12);
      list.forEach((m, i) => { const my = y + 78 + 28 * i, mr = Math.min(9, Math.max(3, size(m) * .7)); line(x, my, x + 10, my); disc(m, x + 20, my, mr); half2 = Math.max(half2, 34 + text(m.name, x + 34, my, { align: 'left', color: SOFT })); });
      disc(b, x, y, r);
      text(b.name, x, y + 42, { color: INK, weight: 500 }); if (label) text(label, x, y + 57, { size: 11 });
      x += Math.max(half, half2) + 18; half2 = 0;
    };

    const start = x; let end = 0;
    for (const b of heads) put(b, 34);
    for (const b of rest) put(b, size(b));
    end = x;
    g.globalCompositeOperation = 'lighten'; line(start + 34, y, end - 60, y, LINE); g.globalCompositeOperation = 'source-over';
    wide = end + pan;
    text('Diurutkan dari yang terdekat ke bintangnya. Satelit di bawah planetnya.', Math.max(24, first), H - 24, { align: 'left', size: 11 });
  }

  // Sumbu logaritmik dengan garis tiap kelipatan 10 (atau 100, 1000, ... bila rapat).
  function axes(X, Y, xs, ys, { flip = false } = {}) {
    const box = { l: Math.min(96, W * .22), r: W - 24, t: 18, b: H - 52 }, span = v => { const lo = Math.log10(Math.min(...v)), hi = Math.log10(Math.max(...v)), pad = Math.max(.25, (hi - lo) * .07); return [lo - pad, hi + pad]; };
    const [x0, x1] = xs.length ? span(xs) : [0, 1], [y0, y1] = ys.length ? span(ys) : [0, 1];
    const fx = v => { const t = (Math.log10(v) - x0) / (x1 - x0); return box.l + (flip ? 1 - t : t) * (box.r - box.l); }, fy = v => box.b - (Math.log10(v) - y0) / (y1 - y0) * (box.b - box.t);
    const ticks = (a, b, room, unit = 1) => { const shift = Math.log10(unit); a += shift; b += shift; const n = b - a, step = Math.max(1, Math.ceil(n / room)), out = []; if (n < 2.2) { for (let k = Math.floor(a); k <= b; k++) for (const m of n < 1.1 ? [1, 2, 3, 5] : [1, 3]) if (Math.log10(m) + k >= a && Math.log10(m) + k <= b) out.push(m * 10 ** k); } else for (let k = Math.ceil(a / step) * step; k <= b; k += step) out.push(10 ** k); return out.map(v => v / unit); };
    for (const v of ticks(x0, x1, (box.r - box.l) / 110, X.per)) { line(fx(v), box.t, fx(v), box.b, FAINT); text(X.say(v), fx(v), box.b + 14, { size: 11 }); }
    for (const v of ticks(y0, y1, (box.b - box.t) / 44, Y.per)) { line(box.l, fy(v), box.r, fy(v), FAINT); text(Y.say(v), box.l - 8, fy(v), { size: 11, align: 'right' }); }
    line(box.l, box.b, box.r, box.b); 
    text(X.name, (box.l + box.r) / 2, H - 16, { color: INK, weight: 500 }); text(Y.name, box.l + 8, box.t + 4, { color: INK, weight: 500, align: 'left' });
    return { fx, fy, box };
  }
  // Nama ditulis di samping titiknya hanya bila tidak menimpa nama atau titik lain.
  function names(points) {
    const taken = points.map(p => [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r]);
    for (const p of points) {
      const w = measure(p.b.name, 11);
      for (const [x, y] of [[p.x + p.r + 5, p.y], [p.x - p.r - 5 - w, p.y], [p.x - w / 2, p.y - p.r - 9], [p.x - w / 2, p.y + p.r + 9]]) {
        const box = [x - 2, y - 7, x + w + 2, y + 7];
        if (box[0] < 0 || box[2] > W - 4 || taken.some(q => q !== taken[points.indexOf(p)] && q[0] < box[2] && q[2] > box[0] && q[1] < box[3] && q[3] > box[1])) continue;
        text(p.b.name, x, y, { size: 11, align: 'left' }); taken.push(box); break;
      }
    }
  }
  function scatter() {
    const list = rows.filter(b => b[set.x] > 0 && b[set.y] > 0);
    if (!list.length) return none('Tidak ada benda dengan kedua ukuran itu.');
    const axis = k => ({ name: MEASURES[k], per: per(k), say: v => say(k, { [k]: v }, true).replace(/^1 × /, '') }), { fx, fy } = axes(axis(set.x), axis(set.y), list.map(b => b[set.x]), list.map(b => b[set.y]));
    const pts = list.sort((a, b) => b.radius - a.radius).map(b => ({ b, x: fx(b[set.x]), y: fy(b[set.y]), r: { star: 11, compact: 9, planet: 8, moon: 5, small: 3.5 }[b.kind] }));
    for (const p of pts) disc(p.b, p.x, p.y, p.r);
    names(pts);
  }
  function hr() {
    const list = rows.filter(b => b.kind === 'star' && b.light > 0 && b.temp > 0);
    if (!list.length) return none('Diagram ini butuh bintang. Tambahkan satu dari tombol +.');
    const { fx, fy, box } = axes({ name: 'Suhu permukaan (makin ke kiri makin panas)', say: v => say('temp', { temp: v }, true) }, { name: 'Cahaya (Matahari = 1)', say: v => v >= 1e4 || v < 1e-2 ? '10' + String(Math.round(Math.log10(v))).replace(/[-\d]/g, c => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c] ?? '⁻') : String(v).replace('.', ',') },
      [2300, 38000, ...list.map(b => b.temp)], [1e-4, 1e5, ...list.map(b => b.light)], { flip: true });
    g.save(); g.beginPath(); g.rect(box.l, box.t, box.r - box.l, box.b - box.t); g.clip();
    g.beginPath(); track.forEach(([T, L], i) => g[i ? 'lineTo' : 'moveTo'](fx(T), fy(L))); g.strokeStyle = '#34343a'; g.lineWidth = 18; g.lineCap = g.lineJoin = 'round'; g.stroke(); g.restore();
    text('Deret utama', fx(12500), fy(1800), { size: 11 }); text('Raksasa', fx(4100), fy(900), { size: 11 }); text('Katai putih', fx(14000), fy(.0012), { size: 11 });
    const pts = list.map(b => ({ b, x: fx(b.temp), y: fy(b.light), r: Math.min(26, Math.max(5, 9 + 6 * Math.log10(b.radius / 695700))) }));
    for (const p of pts) disc(p.b, p.x, p.y, p.r);
    names(pts);
  }

  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, q = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * q) || canvas.height !== Math.round(h * q)) { canvas.width = Math.round(w * q); canvas.height = Math.round(h * q); }
    W = w; H = h; dpr = q;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = BACK; g.fillRect(0, 0, W, H);
    rows = read(); items = []; wide = 0;
    ({ row, tree, scatter, hr })[set.form]();
    const most = Math.max(0, wide - W + 10);
    if (pan > most) pan = most;
    if (hover && !rows.some(b => b.id === hover.id)) point(null);
  }
  const at = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  function find(e) {
    const [x, y] = at(e);
    let best = null, near = e.pointerType === 'touch' ? 18 : 8;
    for (const i of items) { const d = Math.hypot(i.x - x, i.y - y) - i.r; if (d < near) { near = d; best = i.b; } }
    return best;
  }
  function point(b, e) {
    hover = b;
    canvas.style.cursor = b ? 'pointer' : 'default';
    hint.hidden = !b;
    if (!b) return;
    const keys = Object.keys(MEASURES).filter(k => b[k] > 0);
    hint.replaceChildren(Object.assign(document.createElement('b'), { textContent: b.name }), ...keys.map(k => Object.assign(document.createElement('span'), { textContent: `${MEASURES[k]}: ${say(k, b)}` })));
    const [x, y] = at(e);
    hint.style.transform = `translate(${Math.min(x + 14, W - hint.offsetWidth - 8)}px, ${Math.max(8, Math.min(y + 14, H - hint.offsetHeight - 8))}px)`;
  }
  canvas.addEventListener('pointerdown', e => { if (e.isPrimary && !e.button) { drag = { x: e.clientX, pan, moved: false }; canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener('pointermove', e => {
    if (drag) { if (Math.abs(e.clientX - drag.x) > 5) drag.moved = true; if (drag.moved) { pan = Math.max(0, drag.pan - (e.clientX - drag.x)); point(null); return draw(); } }
    const b = find(e);
    if (b?.id !== hover?.id) { point(b, e); draw(); } else if (b) point(b, e);
  });
  canvas.addEventListener('pointerup', e => { const d = drag; drag = null; if (!d || d.moved) return; const b = find(e); if (b) { point(null); pick(b.id); } });
  canvas.addEventListener('pointercancel', () => { drag = null; });
  canvas.addEventListener('pointerleave', () => { if (hover) { point(null); draw(); } });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    if (set.form === 'row' && set.real && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {      // skala asli: perbesar di sekitar kursor
      const [x] = at(e), k = Math.min(400, Math.max(1, zoom * Math.exp(-e.deltaY * .0015))) / zoom, before = pan + x;
      zoom *= k; pan = Math.max(0, before * k - x);
    } else pan = Math.max(0, pan + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY));
    draw();
  }, { passive: false });
  return { draw, get form() { return set.form; }, get items() { return items; }, set(more) { Object.assign(set, more); pan = 0; zoom = 1; point(null); draw(); }, get state() { return { ...set }; }, clear() { point(null); canvas.width = canvas.height = 1; } };
}
