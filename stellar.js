// ============================================================
// EVOLUSI BINTANG (Fase 7). JavaScript murni: tidak mengenal Three.js atau DOM.
// Dimuat sesudah compact.js dan climate.js. Physics engine tidak membacanya.
//
// Lintasannya dari star-tracks.json: model SSE (Hurley, Pols & Tout 2000) untuk 50
// massa lahir, 0,1 sampai 100 Msun, metalisitas 0,02. Tiap tahap dibagi menurut
// besarnya perubahan, bukan menurut waktu, jadi `u` (0 = lahir, 1 = mati) berjalan
// merata di layar walau tahap raksasa jauh lebih singkat dari deret utama.
//
// Umur bintang (juta sampai miliar tahun) punya jam sendiri. Orbit tidak mungkin
// diintegralkan selama itu, tetapi angin bintang jauh lebih lambat dari satu
// putaran, sehingga orbit melebar adiabatik: momentum sudut dan eksentrisitas tetap,
//   a M = tetap,  jadi  r -> r M/M',  v -> v M'/M
// Supernova kebalikannya: massa hilang seketika, posisi dan kecepatan tetap, dan
// engine sendiri yang menentukan orbit mana yang lepas.
//
// b.star = { m0, u, kR, kL } atau { m0, dead, cool }. Selalu diganti, tidak diubah isinya.
// ============================================================
const Stellar = (() => {
  const G = 4 * Math.PI ** 2, RSUN = .0046504673, TSUN = 5772, AU_M = 149597870700, M_KG = 1.98841e30, YEAR_S = 31557600;
  const CHANDRA = 1.42;                // katai putih di atas ini meledak (Ia)
  const PACE = { ms: .34, sub: .07, red: .17, helium: .15, agb: .19, bare: .12 };   // bagian lama putar tiap tahap
  let tracks = [];
  const cache = new Map();
  const mix = (a, b, f) => a + (b - a) * f, blend = (a, b, f) => a > 0 && b > 0 ? Math.exp(mix(Math.log(a), Math.log(b), f)) : mix(a, b, f);

  function load(data) { tracks = data.tracks; cache.clear(); }
  const range = () => [tracks[0].m, tracks.at(-1).m];

  // Lintasan untuk massa berapa pun: dua lintasan terdekat dicampur bila tahap dan
  // akhirnya sama; di perbatasan dipakai yang terdekat, massanya diskalakan.
  function track(m0) {
    const [lo, hi] = range(), m = Math.min(hi, Math.max(lo, m0));
    if (cache.has(m)) return cache.get(m);
    let j = tracks.findIndex(t => t.m >= m);
    const B = tracks[j], A = tracks[Math.max(0, j - 1)], f = A === B ? 1 : Math.log(m / A.m) / Math.log(B.m / A.m);
    const same = A.end === B.end && A.segs.length === B.segs.length && A.segs.every((s, n) => s.k === B.segs[n].k);
    let out;
    if (same || f === 1) {
      const of = (n, q, i) => blend(A.segs[n][q][i], B.segs[n][q][i], f);
      out = { m, end: B.end, last: blend(A.last, B.last, f), segs: B.segs.map((s, n) => ({ k: s.k, ...Object.fromEntries(['t', 'M', 'L', 'R'].map(q => [q, s[q].map((x, i) => f === 1 ? x : of(n, q, i))])) })) };
    } else {
      const T = f < .5 ? A : B, k = m / T.m;
      out = { ...T, m, last: T.end === 'neutron' ? T.last : T.end === 'dwarf' ? Math.min(1.38, T.last * k) : T.last * k, segs: T.segs.map(s => ({ ...s, M: s.M.map(x => x * k) })) };
    }
    const whole = out.segs.reduce((s, x) => s + PACE[x.k], 0);
    let at = 0;
    for (const s of out.segs) { s.from = at; at += PACE[s.k] / whole; s.to = at; }
    out.segs.at(-1).to = 1;
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    cache.set(m, out);
    return out;
  }
  function sample(m0, u) {
    const t = track(m0), n = Math.max(0, t.segs.findIndex(s => u < s.to)), s = u >= 1 ? t.segs.at(-1) : t.segs[n];
    const part = Math.min(1, Math.max(0, (u - s.from) / (s.to - s.from))), x = part * (s.t.length - 1), i = Math.min(s.t.length - 2, Math.floor(x)), f = x - i;
    return { stage: s.k, part, age: mix(s.t[i], s.t[i + 1], f), M: mix(s.M[i], s.M[i + 1], f), L: blend(s.L[i], s.L[i + 1], f), R: blend(s.R[i], s.R[i + 1], f) };
  }
  // u untuk umur tertentu (juta tahun); umur tidak pernah turun terhadap u.
  function uOf(m0, age) {
    let a = 0, b = 1;
    for (let n = 0; n < 40; n++) { const m = (a + b) / 2; if (sample(m0, m).age < age) a = m; else b = m; }
    return (a + b) / 2;
  }

  // Bintang yang sudah ada di simulasi: massanya dianggap massa lahir. kR dan kL
  // menyamakan model dengan radius dan cahaya yang sudah dipakai, supaya tidak
  // meloncat; selisih itu memudar selama tahap subraksasa.
  function birth(mass, { age, u, radius, light } = {}) {
    const at = u ?? (age !== undefined ? uOf(mass, age) : track(mass).segs[0].to * .4), s = sample(mass, at);
    return { m0: mass, u: at, kR: radius ? radius / (s.R * RSUN) : 1, kL: light ? light / s.L : 1 };
  }
  const heat = (L, R) => TSUN * (L / (R * R)) ** .25;

  // ---------- Katai putih ----------
  // Radius: Nauenberg (1972), makin berat makin kecil. Pendinginan: Hurley & Shara (2003).
  const dwarfRadius = m => .0115 * Math.sqrt(Math.max(1e-6, (1.44 / m) ** (2 / 3) - (m / 1.44) ** (2 / 3)));
  function dwarfLight(m, t, m0) {
    const A = m < .5 ? 4 : m0 > 6.3 ? 17 : 15, z = .02 ** .4;
    return t < 9000 ? 300 * m * z / (A * (t + .1)) ** 1.18 : 300 * (9000 * A) ** 5.3 * m * z / (A * (t + .1)) ** 6.48;
  }

  // Keadaan sekarang; R dalam AU, L dalam Matahari, T dalam kelvin, umur dalam juta tahun.
  function state(b) {
    const x = b.star;
    if (x.dead) {
      if (x.dead !== 'dwarf') return { stage: x.dead, age: x.age, M: b.mass, R: b.radius };
      const r = dwarfRadius(b.mass), L = dwarfLight(b.mass, x.cool, x.m0);
      return { stage: 'dwarf', age: x.age + x.cool, cool: x.cool, M: b.mass, L, R: r * RSUN, T: Math.min(150000, heat(L, r)) };
    }
    const s = sample(x.m0, x.u), k = s.stage === 'ms' ? 1 : s.stage === 'sub' ? 1 - s.part : 0;
    const R = s.R * x.kR ** k, L = s.L * x.kL ** k;
    return { ...s, R: R * RSUN, L, T: heat(L, R), end: track(x.m0).end };
  }
  // Batas tahap berikutnya setelah u, atau 1.
  const nextStage = x => track(x.m0).segs.find(s => s.from > x.u + 1e-9)?.from ?? 1;

  // ---------- Orbit saat massa bintang berubah ----------
  // Koordinat Jacobi: tiap benda terhadap pusat massa semua yang di dalamnya. Benda
  // yang mengelilingi benda lain (bulan, planet bintang pasangan) ikut induknya utuh.
  //   slow    angin bintang: r x k, v / k dengan k = M dalam lama / baru
  //   newborn bintangnya memang lahir dengan massa ini: bentuk orbit tetap, v x k^-1/2
  function reweigh(sim, i, mass, mode = 'slow') {
    const { pos, vel, bodies } = sim, n = bodies.length, at = (q, j) => [q[3 * j], q[3 * j + 1], q[3 * j + 2]];
    const S = bodies[i], old = S.mass, sum = [0, 1, 2].map(k => bodies.reduce((s, b, j) => s + b.mass * vel[3 * j + k], 0)), all = bodies.reduce((s, b) => s + b.mass, 0);
    const v0 = at(vel, i), leader = Array(n).fill(-1);
    for (let j = 0; j < n; j++) if (j !== i) {
      const mine = sim.distance(i, j);
      let best = 0;
      for (let p = 0; p < n; p++) if (p !== i && p !== j && bodies[p].mass > bodies[j].mass) {
        const d = sim.distance(p, j), pull = bodies[p].mass / d ** 3;
        if (d > .5 * mine || pull < best) continue;
        const v2 = (vel[3 * j] - vel[3 * p]) ** 2 + (vel[3 * j + 1] - vel[3 * p + 1]) ** 2 + (vel[3 * j + 2] - vel[3 * p + 2]) ** 2;
        if (v2 < 2 * G * (bodies[p].mass + bodies[j].mass) / d && pull > S.mass / mine ** 3) { best = pull; leader[j] = p; }
      }
    }
    const top = j => { for (let c = 0; leader[j] >= 0 && c < n; c++) j = leader[j]; return j; };
    const group = Array.from({ length: n }, (_, j) => j === i ? i : top(j)), units = new Map();
    for (let j = 0; j < n; j++) if (j !== i) { if (!units.has(group[j])) units.set(group[j], []); units.get(group[j]).push(j); }
    const list = [...units.values()].map(ids => {
      const m = ids.reduce((s, j) => s + bodies[j].mass, 0), mid = q => [0, 1, 2].map(k => ids.reduce((s, j) => s + bodies[j].mass * q[3 * j + k], 0) / m);
      const r = mid(pos), v = mid(vel);
      return { ids, m, r, v, d: Math.hypot(...r.map((x, k) => x - pos[3 * i + k])) };
    }).sort((a, b) => a.d - b.d);
    let mo = old, mn = mass, ro = at(pos, i), rn = [...ro], vo = [...v0], vn = [...v0];
    const move = new Float64Array(3 * n), push = new Float64Array(3 * n);
    for (const x of list) {
      const r = x.r.map((q, k) => q - ro[k]), v = x.v.map((q, k) => q - vo[k]), d = Math.hypot(...r);
      if (v[0] ** 2 + v[1] ** 2 + v[2] ** 2 >= 2 * G * sim.gain * (mo + x.m) / Math.sqrt(d * d + sim.eps2)) continue;   // tidak terikat
      const k = (mo + x.m) / (mn + x.m), kr = mode === 'slow' ? k : 1, kv = mode === 'slow' ? 1 / k : 1 / Math.sqrt(k);
      const r1 = r.map((q, c) => rn[c] + q * kr), v1 = v.map((q, c) => vn[c] + q * kv);
      for (const j of x.ids) for (let c = 0; c < 3; c++) { move[3 * j + c] = r1[c] - x.r[c]; push[3 * j + c] = v1[c] - x.v[c]; }
      const join = (M, a, b) => a.map((q, c) => (M * q + x.m * b[c]) / (M + x.m));
      ro = join(mo, ro, x.r); vo = join(mo, vo, x.v); rn = join(mn, rn, r1); vn = join(mn, vn, v1);
      mo += x.m; mn += x.m;
    }
    S.mass = mass;
    // Momentum: angin bintang membawa pergi dm v_bintang; pada mode lahir laju pusat massa tetap.
    const goal = mode === 'slow' ? sum.map((p, k) => p + (mass - old) * v0[k]) : sum.map(p => p * (all + mass - old) / all);
    for (let j = 0; j < 3 * n; j++) vel[j] += push[j];
    const fix = [0, 1, 2].map(k => (goal[k] - bodies.reduce((s, b, j) => s + b.mass * vel[3 * j + k], 0)) / (all + mass - old));
    for (let j = 0; j < n; j++) for (let k = 0; k < 3; k++) {
      const c = 3 * j + k;
      vel[c] += fix[k];
      for (const q of ['pos', 'prev', 'from']) sim[q][c] += move[c];
    }
    if (sim.belt?.mode === 'physics' && old && mass) {        // partikel uji: hanya bintang ini yang dihitung
      const b = sim.belt, k = old / mass, kr = mode === 'slow' ? k : 1, kv = mode === 'slow' ? 1 / k : 1 / Math.sqrt(k), c = at(pos, i), q = at(sim.prev, i);
      for (let j = 0; j < b.pos.length; j++) { const a = j % 3; b.pos[j] = c[a] + (b.pos[j] - c[a]) * kr; b.prev[j] = q[a] + (b.prev[j] - q[a]) * kr; b.vel[j] = v0[a] + fix[a] + (b.vel[j] - v0[a]) * kv; }
      b.accelerate(sim);
    }
    sim.moons?.remember(sim);
    sim.computeAcc();
  }

  // ---------- Supernova ----------
  // Energi gerak 1e44 J. Benda di jarak d menangkap bagian (R / 2d)^2; DEPOSIT dari
  // energi itu dianggap memanaskannya, sisanya dibelokkan. Momentumnya diserap penuh.
  const ENERGY = { core: 1e44, Ia: 1.3e44 }, DEPOSIT = .1, VAPOR = 1.4e7;
  function blast(kind, ejecta) { return { kind, ejecta, energy: ENERGY[kind], speed: Math.sqrt(2 * ENERGY[kind] / (ejecta * M_KG)) }; }   // m/detik
  function hit(b, d, { energy, ejecta, speed }) {
    const share = Math.min(.5, (b.radius / (2 * d)) ** 2), kg = b.mass * M_KG, u = share * energy * DEPOSIT / kg;
    const hold = .6 * 6.6743e-11 * kg / (b.radius * AU_M) + VAPOR;
    return { u, gone: u > hold, push: share * ejecta * speed / b.mass * YEAR_S / AU_M };    // J/kg, AU/tahun
  }
  // Cahaya ledakan (Matahari) pada t tahun: dataran tinggi 100 hari (tipe II) atau
  // puncak singkat (Ia), lalu ekor peluruhan kobalt-56, waktu susut 111 hari.
  function glow(kind, years) {
    const d = years * 365.25;
    if (d < 0 || d > 3000) return 0;
    const nickel = (kind === 'Ia' ? .6 : .05) * 3.8e9 * Math.exp(-d / 111.3);
    return nickel + (kind === 'Ia' ? 3e9 * Math.exp(-d / 20) : 4e8 / (1 + Math.exp((d - 100) / 6)));
  }

  // Dua bintang bergabung: massa lahirnya dijumlahkan, posisi hidupnya rata-rata berbobot massa.
  function join(a, b, ma, mb) {
    const u = a.u > track(a.m0).segs[0].to ? a.u : (a.u * ma + b.u * mb) / (ma + mb);
    return birth(ma + mb, { u: Math.min(u, .98) });
  }

  return { load, range, track, sample, birth, state, nextStage, dwarfRadius, dwarfLight, reweigh, blast, hit, glow, join, CHANDRA, RSUN };
})();
