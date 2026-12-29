// ============================================================
// CINCIN BUATAN. JavaScript murni: tidak mengenal Three.js atau DOM.
// Dimuat sebelum physics engine. Satuan: AU, massa Matahari, tahun Julian.
//
// Partikel uji di sekitar satu benda: ditarik oleh benda itu dan oleh semua benda lain,
// tetapi massanya sendiri diabaikan. Posisi dan kecepatan disimpan relatif terhadap
// benda pusatnya. Langkahnya peta Wisdom-Holman, yang simplektik:
//   setengah tendangan (gaya pasang surut benda lain), geser pada orbit Kepler yang
//   eksak, setengah tendangan
// Butiran di dekat planet berputar beberapa jam sekali, lebih cepat dari satu dt; karena
// bagian Kepler-nya eksak, langkahnya tidak perlu diperkecil.
// ============================================================
const Rings = (() => {
  const G = 4 * Math.PI ** 2, TURN = 2 * Math.PI, LEAST = 1e-6;
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // Majukan satu butiran di pos[i..i+2], vel[i..i+2] sejauh h pada orbit dua benda,
  // dengan rumus f dan g dalam selisih anomali eksentrik. Hasilnya ke P dan V (boleh sama).
  function drift(mu, pos, vel, i, h, P, V) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2], u = vel[i], v = vel[i + 1], w = vel[i + 2];
    const r0 = Math.sqrt(x * x + y * y + z * z), a = 1 / (2 / r0 - (u * u + v * v + w * w) / mu);
    let f = 1, g = h, df = 0, dg = 1;                    // tidak terikat: garis lurus
    if (a > 0 && Number.isFinite(a)) {
      const n = Math.sqrt(mu / a ** 3), ec = 1 - r0 / a, es = (x * u + y * v + z * w) / (n * a * a), M = (n * h) % TURN;
      let E = M;
      for (let k = 0; k < 12; k++) {
        const s = Math.sin(E), c = Math.cos(E), d = (E - ec * s + es * (1 - c) - M) / (1 - ec * c + es * s);
        E -= d;
        if (Math.abs(d) < 1e-13) break;
      }
      const s = Math.sin(E), c = Math.cos(E), r = a * (1 - ec * c + es * s);
      f = 1 - a / r0 * (1 - c); g = (M - E + s) / n;
      df = -a * a * n / (r * r0) * s; dg = 1 - a / r * (1 - c);
    }
    P[i] = f * x + g * u; P[i + 1] = f * y + g * v; P[i + 2] = f * z + g * w;
    if (V) { V[i] = df * x + dg * u; V[i + 1] = df * y + dg * v; V[i + 2] = df * z + dg * w; }
  }

  class Ring {
    constructor(host, pos, vel, info = {}) {
      Object.assign(this, { host, pos, vel, info });     // info = { stuff, seed } untuk gambar
      this.acc = null; this.fallen = 0; this.flung = 0; this.serial = 0;
    }
    get count() { return this.pos.length / 3; }

    // Benda pusatnya pindah atau berubah kecepatan mendadak; butirannya tetap di tempat.
    shift(dp, dv) {
      for (let i = 0; i < this.pos.length; i++) { this.pos[i] += dp[i % 3]; this.vel[i] += dv[i % 3]; }
      this.acc = null;
    }
    // Gaya pasang surut: tarikan benda lain pada butiran dikurangi tarikannya pada benda pusat.
    tides(sim, at) {
      const { bodies, pos: B, gain } = sim, { pos } = this, me = bodies[at], acc = new Float64Array(pos.length), hit = [];
      let far = 0;
      for (let i = 0; i < pos.length; i += 3) far = Math.max(far, pos[i] ** 2 + pos[i + 1] ** 2 + pos[i + 2] ** 2);
      far = Math.sqrt(far);
      for (let j = 0; j < bodies.length; j++) {
        if (j === at) continue;
        const X = B[3 * j] - B[3 * at], Y = B[3 * j + 1] - B[3 * at + 1], Z = B[3 * j + 2] - B[3 * at + 2], D = Math.sqrt(X * X + Y * Y + Z * Z), R = bodies[j].radius;
        if (bodies[j].mass / D ** 3 < LEAST * me.mass / far ** 3 && D > 2 * far) continue;
        const m = G * gain * bodies[j].mass, k = m / D ** 3, R2 = R * R;
        for (let i = 0; i < pos.length; i += 3) {
          const x = X - pos[i], y = Y - pos[i + 1], z = Z - pos[i + 2], r2 = x * x + y * y + z * z;
          if (r2 < R2) { hit.push(i / 3); continue; }
          const q = m / (r2 * Math.sqrt(r2));
          acc[i] += q * x - k * X; acc[i + 1] += q * y - k * Y; acc[i + 2] += q * z - k * Z;
        }
      }
      if (hit.length) this.struck = hit;
      return this.acc = acc;
    }
    // Satu dt engine. false = cincinnya habis atau benda pusatnya hilang.
    step(sim) {
      if (this.pair) { this.host = this.pair.find(id => sim.bodies.some(b => b.id === id)) ?? this.host; this.pair = null; this.acc = null; }
      const at = sim.bodies.findIndex(b => b.id === this.host);
      if (at < 0) return false;
      const { pos, vel } = this, b = sim.bodies[at], h = sim.dt, mu = G * sim.gain * b.mass;
      let acc = this.acc ?? this.tides(sim, at);
      for (let i = 0; i < vel.length; i++) vel[i] += acc[i] * h / 2;
      for (let i = 0; i < pos.length; i += 3) drift(mu, pos, vel, i, h, pos, vel);
      acc = this.tides(sim, at);
      for (let i = 0; i < vel.length; i++) vel[i] += acc[i] * h / 2;
      this.sweep(sim, at, mu);
      return this.pos.length > 0;
    }
    // Buang butiran yang jatuh ke benda pusat (titik terdekat orbitnya di dalam bola),
    // menabrak satelit, atau sudah lepas jauh.
    sweep(sim, at, mu) {
      const { pos, vel } = this, R = sim.collisions ? sim.bodies[at].radius : 0, gone = new Set(this.struck);
      this.fallen += gone.size; this.struck = null;
      let hill = Infinity;
      const top = sim.bodies.reduce((m, b, i) => b.mass > sim.bodies[m].mass ? i : m, 0);
      if (top !== at) hill = sim.distance(top, at) * Math.cbrt(sim.bodies[at].mass / (3 * sim.bodies[top].mass));
      const wide = Math.max(60 * sim.bodies[at].radius, 1.5 * Math.min(hill, 100));
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i], y = pos[i + 1], z = pos[i + 2], u = vel[i], v = vel[i + 1], w = vel[i + 2], r = Math.sqrt(x * x + y * y + z * z), a = 1 / (2 / r - (u * u + v * v + w * w) / mu);
        if (!(r > R)) { gone.add(i / 3); this.fallen++; continue; }
        if (r > wide) { gone.add(i / 3); this.flung++; continue; }
        if (!(a > 0)) continue;
        const h2 = (y * w - z * v) ** 2 + (z * u - x * w) ** 2 + (x * v - y * u) ** 2, q = a * (1 - Math.sqrt(Math.max(0, 1 - h2 / (mu * a))));
        if (q < R) { gone.add(i / 3); this.fallen++; }
      }
      if (!gone.size) return;
      for (const k of ['pos', 'vel', 'acc']) this[k] = this[k].filter((_, n) => !gone.has(Math.floor(n / 3)));
      this.serial++;                   // jumlahnya berubah
      this.onDrop?.(gone);
    }
    // Posisi relatif semua butiran pada waktu t (sedikit sebelum langkah terakhir engine).
    positionsAt(sim, t, out) {
      const b = sim.bodies.find(x => x.id === this.host), mu = b ? G * sim.gain * b.mass : 0, ago = t - sim.time;
      for (let i = 0; i < this.pos.length; i += 3) drift(mu, this.pos, this.vel, i, ago, out, null);
    }
  }

  // Cincin baru di sekitar benda `b`. Jarak dalam radius benda itu.
  //   shape 'ring'   piringan datar di bidang ekuatornya (tebal: kemiringan orbit, derajat)
  //         'shell'  awan berbentuk bola: bidang orbitnya acak ke segala arah
  function make(sim, b, { shape = 'ring', inner = 1.4, outer = 2.3, thick = .3, count = 1500, stuff = 'ice' }, rnd = Math.random) {
    const mu = G * sim.gain * b.mass, w = Math.hypot(...b.spin), pole = w ? b.spin.map(x => x / w) : [0, 0, 1];
    const pos = new Float64Array(3 * count), vel = new Float64Array(3 * count), p = shape === 'shell' ? 3 : 2;
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(TURN * rnd());
    for (let i = 0; i < count; i++) {
      const r = b.radius * (inner ** p + (outer ** p - inner ** p) * rnd()) ** (1 / p);
      let n = pole;
      if (shape === 'shell') { const z = 2 * rnd() - 1, t = TURN * rnd(), q = Math.sqrt(1 - z * z); n = [q * Math.cos(t), q * Math.sin(t), z]; }
      else { n = pole.map(x => x + gauss() * thick * Math.PI / 180); const d = Math.hypot(...n); n = n.map(x => x / d); }
      const k = n.map(Math.abs), axis = [0, 1, 2].map(m => +(m === k.indexOf(Math.min(...k)))), e1 = cross(n, axis), d = Math.hypot(...e1), X = e1.map(x => x / d), Y = cross(n, X);
      const t = TURN * rnd(), v = Math.sqrt(mu / r) * sim.arrow;
      for (let m = 0; m < 3; m++) { pos[3 * i + m] = r * (X[m] * Math.cos(t) + Y[m] * Math.sin(t)); vel[3 * i + m] = v * (Y[m] * Math.cos(t) - X[m] * Math.sin(t)); }
    }
    return new Ring(b.id, pos, vel, { stuff, shape });
  }
  // Batas Roche untuk butiran es yang longgar (cair), dalam radius benda.
  const roche = (b, rho) => 2.44 * Math.cbrt(b.mass * 1.98841e30 / (4 / 3 * Math.PI * (b.radius * 149597870700) ** 3) / rho);

  return { Ring, make, drift, roche };
})();
