// ============================================================
// SABUK ASTEROID. JavaScript murni: tidak mengenal Three.js atau DOM.
// Dimuat sebelum physics engine. Satuan: AU, massa Matahari, tahun Julian.
//
// Tiap batuan ditarik oleh semua benda di engine dan menarik balik dengan gaya yang
// sama besar (aksi = reaksi). Massa seluruh sabuk dibagi rata. Satu-satunya tarikan yang
// tidak dihitung adalah antarbatuan: massanya sekitar 1e-12 massa Matahari, jadi
// pengaruhnya jauh di bawah ketelitian langkahnya.
//   mode 'physics'  Velocity Verlet dengan dt yang sama dengan engine, tanpa sub-step
//   mode 'visual'   elips Kepler tetap mengelilingi bintang, tanpa gangguan planet
// Pindah mode memakai posisi dan kecepatan saat itu, jadi sabuk tidak melompat.
// ============================================================
const Belt = (() => {
  const G = 4 * Math.PI ** 2, TURN = 2 * Math.PI;
  const EPS2 = .005 ** 2;              // langkahnya tetap, jadi papasan sangat dekat dihaluskan
  const TOTAL = 8e-10;                 // massa sabuk utama tanpa Ceres, massa Matahari
  // Celah Kirkwood: resonansi 3:1, 5:2, 7:3, dan 2:1 dengan Jupiter [pusat, setengah lebar] AU
  const GAPS = [[2.502, .03], [2.825, .022], [2.958, .014], [3.279, .03]];

  // Elips dari posisi dan kecepatan relatif terhadap pusat. A dan B adalah sumbu
  // setengah mayor dan minor sebagai vektor: r = A (cos E - e) + B sin E.
  function ellipse(mu, r, v) {
    const d = Math.hypot(...r), a = 1 / (2 / d - (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) / mu);
    if (!(a > 0) || !Number.isFinite(a)) return null;             // tidak terikat
    const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]], H = Math.hypot(...h);
    if (!(H > 0)) return null;
    const ev = [(v[1] * h[2] - v[2] * h[1]) / mu - r[0] / d, (v[2] * h[0] - v[0] * h[2]) / mu - r[1] / d, (v[0] * h[1] - v[1] * h[0]) / mu - r[2] / d];
    const e = Math.hypot(...ev), p = e > 1e-9 ? ev.map(x => x / e) : r.map(x => x / d);
    if (e >= 1) return null;
    const n = h.map(x => x / H), q = [n[1] * p[2] - n[2] * p[1], n[2] * p[0] - n[0] * p[2], n[0] * p[1] - n[1] * p[0]], b = a * Math.sqrt(1 - e * e);
    const E = Math.atan2((r[0] * q[0] + r[1] * q[1] + r[2] * q[2]) / b, (r[0] * p[0] + r[1] * p[1] + r[2] * p[2]) / a + e);
    return { a, e, E, A: p.map(x => x * a), B: q.map(x => x * b), rate: Math.sqrt(mu / a ** 3) };
  }

  class Particles {
    // `make` membuat posisi dan kecepatan dari elemen orbit (Physics.fromElements).
    constructor(sim, { count, aMin = 2.1, aMax = 3.3, mode = 'physics', seed = 11, gaps = GAPS }, make) {
      this.mode = 'physics';
      this.grain = TOTAL / count;      // massa tiap batuan
      this.kick = new Float64Array(0); // percepatan balik pada tiap benda engine
      this.lost = 0;                   // jatuh ke planet atau terlempar keluar
      for (const k of ['pos', 'vel', 'acc', 'prev']) this[k] = new Float64Array(3 * count);
      const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647;
      const spread = s => s * Math.sqrt(-2 * Math.log(1 - rnd()));  // sebaran Rayleigh
      const c = this.hub(sim), mu = G * sim.gain * sim.bodies[c].mass;
      for (let i = 0; i < count; i++) {
        let a;
        do a = aMin + (aMax - aMin) * rnd(); while (gaps.some(([x, w]) => Math.abs(a - x) < w));
        const s = make(mu, a, Math.min(.3, spread(.1)), Math.min(.45, spread(.1)), TURN * rnd(), TURN * rnd(), TURN * rnd());
        for (let k = 0; k < 3; k++) {
          this.pos[3 * i + k] = this.prev[3 * i + k] = s.positionAu[k] + sim.pos[3 * c + k];
          this.vel[3 * i + k] = s.velocityAuPerYr[k] + sim.vel[3 * c + k];
        }
      }
      this.accelerate(sim);
      if (mode === 'visual') this.setMode(sim, mode);
    }
    get count() { return this.pos.length / 3; }
    hub(sim) { return sim.bodies.reduce((m, b, i) => b.mass > sim.bodies[m].mass ? i : m, 0); }

    // ---------- Mode fisika ----------
    // Pasangan partikel-benda yang cukup dekat untuk bersentuhan dicatat di `close`.
    accelerate(sim) {
      const { bodies, pos: P } = sim, eps2 = EPS2, { pos, acc } = this, close = this.close = [], sqrt = Math.sqrt;
      const kick = this.kick = new Float64Array(P.length), g = G * sim.gain * this.grain;
      acc.fill(0);
      for (let j = 0; j < bodies.length; j++) {
        const m = G * sim.gain * bodies[j].mass, X = P[3 * j], Y = P[3 * j + 1], Z = P[3 * j + 2];
        let u = 0, v = 0, w = 0;
        const far = (sim.touchRadius(bodies[j]) + .05) ** 2 + eps2;
        for (let i = 0, n = pos.length; i < n; i += 3) {
          const x = X - pos[i], y = Y - pos[i + 1], z = Z - pos[i + 2], d2 = x * x + y * y + z * z + eps2, q = 1 / (d2 * sqrt(d2)), f = m * q;
          acc[i] += f * x; acc[i + 1] += f * y; acc[i + 2] += f * z;
          u += q * x; v += q * y; w += q * z;
          if (d2 < far || d2 > 1e4) close.push(j, i);
        }
        if (!bodies[j].pinned) { kick[3 * j] = -g * u; kick[3 * j + 1] = -g * v; kick[3 * j + 2] = -g * w; }
      }
    }
    // Engine memanggil begin() sebelum dan finish() sesudah satu langkah dt.
    push(sim, h) {                     // setengah tendangan pada benda engine
      const { kick } = this, { vel } = sim;
      if (kick.length === vel.length) for (let k = 0; k < vel.length; k++) vel[k] += kick[k] * h;
    }
    begin(sim, dt) {
      if (this.mode !== 'physics') return;
      const { pos, vel, acc } = this, h = dt / 2;
      this.push(sim, h);
      this.prev.set(pos);
      for (let k = 0; k < pos.length; k++) { vel[k] += acc[k] * h; pos[k] += vel[k] * dt; }
    }
    finish(sim, dt) {
      if (this.mode !== 'physics') return;
      this.accelerate(sim);
      this.push(sim, dt / 2);
      const { vel, acc } = this;
      for (let k = 0; k < vel.length; k++) vel[k] += acc[k] * dt / 2;
      this.sweep(sim);
    }
    // Buang partikel yang menyentuh benda di titik mana pun sepanjang langkah ini,
    // atau yang sudah lebih jauh dari 100 AU.
    sweep(sim) {
      const { pos, prev, close } = this, { bodies, pos: P, prev: Q } = sim;
      let gone = null;
      for (let n = 0; n < close.length; n += 2) {
        const j = close[n], i = close[n + 1], b = 3 * j, R = sim.touchRadius(bodies[j]);
        const x = pos[i] - P[b], y = pos[i + 1] - P[b + 1], z = pos[i + 2] - P[b + 2];
        const u = prev[i] - Q[b] - x, v = prev[i + 1] - Q[b + 1] - y, w = prev[i + 2] - Q[b + 2] - z, uu = u * u + v * v + w * w;
        const s = uu ? Math.min(1, Math.max(0, -(x * u + y * v + z * w) / uu)) : 0;
        if (x * x + y * y + z * z > 1e4 || (x + s * u) ** 2 + (y + s * v) ** 2 + (z + s * w) ** 2 <= R * R) (gone ??= new Set()).add(i / 3);
      }
      if (gone) this.drop(gone);
    }
    drop(gone) {
      this.lost += gone.size;
      for (const k of ['pos', 'vel', 'acc', 'prev']) this[k] = this[k].filter((_, n) => !gone.has(Math.floor(n / 3)));
      this.onDrop?.(gone);
    }

    // ---------- Mode visual ----------
    setMode(sim, mode) {
      if (mode === this.mode) return;
      const c = 3 * this.hub(sim), { pos, vel } = this;
      if (mode === 'visual') {
        const mu = G * sim.gain * sim.bodies[c / 3].mass, gone = new Set(), list = [];
        for (let i = 0; i < pos.length; i += 3) {
          const o = ellipse(mu, [0, 1, 2].map(k => pos[i + k] - sim.pos[c + k]), [0, 1, 2].map(k => vel[i + k] - sim.vel[c + k]));
          if (o) list.push({ ...o, M: o.E - o.e * Math.sin(o.E) }); else gone.add(i / 3);
        }
        if (gone.size) this.drop(gone);
        Object.assign(this, { orbits: list, epoch: sim.time, center: sim.bodies[c / 3].id, mass: sim.bodies[c / 3].mass, mode });
      } else {
        this.kepler(sim.time, [0, 1, 2].map(k => sim.pos[c + k]), this.pos, [0, 1, 2].map(k => sim.vel[c + k]));
        this.prev.set(this.pos);
        this.orbits = null;
        this.mode = mode;
        this.accelerate(sim);
      }
    }
    // Posisi pada waktu t; kecepatan ikut diisi bila V (kecepatan bintang) diberikan.
    kepler(t, C, out, V) {
      const { orbits, vel, epoch } = this;
      for (let i = 0; i < orbits.length; i++) {
        const { A, B, e, M, rate } = orbits[i], m = (M + rate * (t - epoch)) % TURN;
        let E = m + e * Math.sin(m);
        for (let n = 0; n < (V ? 12 : 4); n++) E -= (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
        const x = Math.cos(E) - e, y = Math.sin(E), w = rate / (1 - e * Math.cos(E));
        for (let k = 0; k < 3; k++) {
          out[3 * i + k] = C[k] + A[k] * x + B[k] * y;
          if (V) vel[3 * i + k] = V[k] + w * (B[k] * Math.cos(E) - A[k] * y);
        }
      }
    }
    // Elips tetap tidak berlaku lagi bila bintangnya hilang atau massanya berubah.
    // Mengembalikan true bila sabuk terpaksa pindah ke mode fisika.
    recheck(sim) {
      if (this.mode === 'physics') { this.accelerate(sim); return false; }
      const b = sim.bodies.find(x => x.id === this.center);
      if (b && Math.abs(b.mass / this.mass - 1) < 1e-3) return false;
      const c = b ? sim.bodies.indexOf(b) : -1, at = key => c < 0 ? [0, 0, 0] : [...sim[key].subarray(3 * c, 3 * c + 3)];
      this.kepler(sim.time, at('pos'), this.pos, at('vel'));
      this.prev.set(this.pos);
      this.orbits = null; this.mode = 'physics';
      this.accelerate(sim);
      return true;
    }
    // Posisi semua partikel pada waktu t, di antara dua langkah terakhir engine.
    positionsAt(sim, t, out) {
      if (this.mode === 'visual') {
        const c = sim.bodies.findIndex(b => b.id === this.center);
        return this.kepler(t, c < 0 ? [0, 0, 0] : sim.positionAt(c, t, []), out);
      }
      const f = sim.steps ? 1 - (sim.time - t) / sim.dt : 1, { pos, prev } = this;
      for (let k = 0; k < pos.length; k++) out[k] = prev[k] + (pos[k] - prev[k]) * f;
    }
  }
  return { Particles, ellipse };
})();
