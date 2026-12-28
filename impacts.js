// ============================================================
// FISIKA TABRAKAN (Fase 5). JavaScript murni: tidak mengenal Three.js atau DOM.
// Dimuat sebelum physics engine, yang memanggil assess() di setiap penggabungan.
// Satuan masuk dan keluar: AU, massa Matahari, tahun; suhu K; energi jenis J/kg.
// ============================================================
const Impacts = (() => {
  const G = 4 * Math.PI ** 2;
  const M_KG = 1.989e30, AU_M = 1.496e11, YEAR_S = 365.25 * 86400;
  const MS = AU_M / YEAR_S;            // 1 AU/tahun dalam m/detik
  const LIGHT = 1e-10;                 // penabrak lebih ringan tidak melepas puing atau cincin
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const density = b => b.mass * M_KG / (4 / 3 * Math.PI * (b.radius * AU_M) ** 3);

  // Golongan kasar menurut massa: batas 10 massa Bumi dan 13 massa Jupiter.
  const kind = mass => mass < 3e-5 ? 'rock' : mass < .0124 ? 'gas' : 'star';

  // ---------- Suhu ----------
  // Energi jenis u (J/kg) menjadi kenaikan suhu (K). Batuan: c = 1000 J/(kg K),
  // meleleh pada kenaikan 1200 K (4e5 J/kg), menguap pada 3000 K (6e6 J/kg).
  // Gas dan bintang: c hidrogen 14300 J/(kg K), tanpa perubahan fase.
  const MELT = 1200, BOIL = 3000, C = 1000, FUSE = 4e5, VAPOR = 6e6, U_BOIL = C * BOIL + FUSE;
  function rise(u, type = 'rock') {
    if (type !== 'rock') return u / 14300;
    if (u <= C * MELT) return u / C;
    if (u <= C * MELT + FUSE) return MELT;
    if (u <= U_BOIL) return (u - FUSE) / C;
    return BOIL + Math.max(0, u - U_BOIL - VAPOR) / C;
  }
  // Pendinginan Stefan-Boltzmann dari suhu dasar 255 K. `load` = massa per luas
  // (kg/m^2) lapisan yang ikut mendingin.
  const T0 = 255, SIGMA = 5.67e-8, SKIN = 5e4;   // SKIN: lapisan panas 50 km
  function cooled(u, type, load, years) {
    const T = T0 + rise(u, type), left = u - SIGMA * (T ** 4 - T0 ** 4) / load * years * YEAR_S;
    return left > 1 ? left : 0;
  }
  function cool(b, years) {
    const rho = density(b);
    if (b.heat) b.heat = cooled(b.heat, kind(b.mass), rho * Math.min(SKIN, b.radius * AU_M / 3), years);
    if (b.craters) for (const c of b.craters) if (c.heat) c.heat = cooled(c.heat, 'rock', rho * Math.min(SKIN, c.size * AU_M / 10), years);
  }

  // ---------- Hasil satu tabrakan ----------
  const HEATED = .5;                   // bagian energi tabrakan yang memanaskan benda gabungan
  const PARTICLES = 320, INNER = 1.35, OUTER = 2.1;
  const lane = q => q ** 1.4;          // sebaran radius partikel, lebih rapat di dalam
  const MEAN_ROOT = (inner, outer) => {
    let s = 0;
    for (let n = 0; n < PARTICLES; n++) s += Math.sqrt(inner + (outer - inner) * lane((n + .5) / PARTICLES));
    return s / PARTICLES;
  };

  // kept dan lost adalah keadaan SEBELUM bergabung; touch = r_lost - r_kept saat
  // bersentuhan, vel = v_lost - v_kept.
  function assess(kept, lost, touch, vel, eps2) {
    const M = kept.mass + lost.mass, mu = kept.mass * lost.mass / M, Rc = kept.radius + lost.radius;
    const R = Math.cbrt(kept.radius ** 3 + lost.radius ** 3), type = kind(kept.mass);
    const d = Math.hypot(...touch), v = Math.hypot(...vel);
    // Laju di permukaan yang sebenarnya. Softening dan batas "Ukuran gambar"
    // membuat benda bersentuhan sebelum gravitasi selesai mempercepatnya, jadi:
    //   U^2 = (v^2 - 2GM/sqrt(d^2 + eps^2)) + 2GM/(R1 + R2)
    const U = Math.sqrt(Math.max(0, v * v - 2 * G * M / Math.sqrt(d * d + eps2)) + 2 * G * M / Rc);
    const turn = cross(touch, vel), h = Math.hypot(...turn);
    const b = d && v ? Math.min(1, h / (d * v)) : 0;                      // 0 = tepat di tengah, 1 = menyerempet
    const dir = d ? touch.map(x => x / d) : [1, 0, 0], u = U * MS;
    const out = { speed: u / 1000, oblique: b, dir, type, energy: .5 * mu * M_KG * u * u, heat: HEATED * .5 * mu / M * u * u };

    if (type === 'rock') {
      // Tekanan kejut puncak dua batuan serupa (Hugoniot granit).
      const up = u / 2;
      out.pressure = 2700 * up * (3680 + 1.24 * up) / 1e9;                 // GPa
      // Kawah, skala gravitasi (Collins dkk. 2005): diameter transien lalu akhir.
      const g = G * kept.mass / kept.radius ** 2 * AU_M / YEAR_S ** 2;
      const first = 1.161 * Math.cbrt(density(lost) / density(kept)) * (2 * lost.radius * AU_M) ** .78 * u ** .44 * g ** -.22 * Math.sqrt(1 - b * b) ** (1 / 3);
      const simple = 3200 * 9.81 / g, last = first < simple ? 1.25 * first : 1.17 * first * (first / simple) ** .13;
      out.crater = last / AU_M;                                            // AU
      out.craterHeat = Math.min(.25 * u * u, U_BOIL);                      // uapnya lepas, sisanya mendidih
    }
    if (type === 'star' || lost.fragment || lost.mass < LIGHT) return out;

    // Material terlontar, Housen & Holsapple (2011) untuk batuan:
    //   M(>v) = 0,14 m (v/U)^-1,65
    // Di atas laju lepas menjadi puing; antara laju orbit dan laju lepas menjadi
    // piringan, dikalikan b karena tabrakan lurus tidak memberi momentum sudut.
    const esc = Math.sqrt(2 * G * M / R), focus = .14 * (U / esc) ** 1.65;
    out.escape = { mass: lost.mass * Math.min(.3, focus), speed: esc, max: U };
    if (b > .1) {
      const roche = Math.max(1.5, 2.456 * Math.cbrt(density({ mass: M, radius: R }) / density(lost)));  // dalam R
      const inner = INNER, outer = OUTER * roche, each = Math.sqrt(G * M * R) * MEAN_ROOT(inner, outer);
      const available = .5 * mu * h * Math.min(1, Rc / d);                 // paling banyak separuh momentum sudut tabrakan
      const mass = Math.min(lost.mass * Math.min(.3, focus * (2 ** .825 - 1) * b), available / each);
      const axis = turn.map(x => x / h);
      out.disk = { mass, L: axis.map(x => x * mass * each), axis, dir, roche: roche * R, inner: inner * R, outer: outer * R, rho: density(lost) };
    }
    return out;
  }

  // ---------- Piringan puing: cincin dan bulan kecil ----------
  // Orbit di sekitar planet jauh lebih kecil daripada softening N-body (0,005 AU),
  // jadi piringan dihitung sendiri dalam kerangka planet, dengan gravitasi Newton
  // tanpa softening dan Velocity Verlet. Massa dan momentum sudutnya tetap tercatat
  // di planet; piringan tidak memengaruhi benda lain.
  //   - Tumbukan antarpartikel diwakili redaman kecepatan radial dan tegak lurus:
  //     energi hilang, momentum sudut tetap, orbit menjadi melingkar dan datar.
  //   - Di luar batas Roche partikel yang berdekatan menyatu (massa dan momentum
  //     kekal); di dalamnya tidak, sehingga tetap menjadi cincin.
  const DAMP = 1.2;                    // waktu redam, dalam periode orbit setempat
  const REACH = 2.5, REACH_MIN = .14;  // jangkauan menyatu: x radius Hill, minimum x R x (jumlah partikel)^(1/3) (dipercepat)
  const MOON = .03;                    // disebut bulan bila >= 3% massa piringan
  class Disk {
    constructor(host) { this.births = []; this.pos = []; this.vel = []; this.mass = []; this.total = 0; this.turns = 0; this.fallen = 0; this.L = [0, 0, 0]; this.track(host); }
    track(host) { this.gm = G * host.mass; this.host = host; this.surface = 2 * Math.PI * Math.sqrt(host.radius ** 3 / this.gm); }

    // Tanpa bilangan acak: sebaran memakai rasio emas.
    add(birth) {
      const { axis, dir, mass, inner, outer } = birth, side = cross(axis, dir);
      this.births.push(birth);
      this.L = this.L.map((x, k) => x + birth.L[k]);
      this.axis = this.L.map(x => x / Math.hypot(...this.L));
      this.roche = birth.roche; this.rho = birth.rho; this.turns = 0; this.total += mass;
      for (let n = 0; n < PARTICLES; n++) {
        const w = k => (n * k + .37) % 1, a = inner + (outer - inner) * lane((n + .5) / PARTICLES);  // radius melingkar akhir
        const e = Math.min(a / (1.12 * this.host.radius) - 1, .25 + .4 * w(.7548777)), r = a / (1 + e);  // mulai di titik terdekat
        const angle = 1.3 * (w(.6180339) - .3), tilt = .22 * (w(.5698403) - .5), s = Math.sqrt(this.gm * a) / r;
        const c = Math.cos(angle), d = Math.sin(angle);
        for (let k = 0; k < 3; k++) {
          this.pos.push(r * (c * dir[k] + d * side[k]));
          this.vel.push(s * ((c * side[k] - d * dir[k]) * Math.cos(tilt) + axis[k] * Math.sin(tilt)));
        }
        this.mass.push(mass / PARTICLES);
      }
    }

    // Maju `years` dengan Velocity Verlet, paling besar 1/48 periode di permukaan.
    advance(years, damp = DAMP) {
      const n = Math.ceil(years / (this.surface / 48)), h = years / n;
      for (let s = 0; s < n; s++) this.step(h, damp);
      if (n) { this.turns += years / this.surface; if (damp) this.accrete(); }
    }
    step(h, damp) {
      const { pos: p, vel: v, gm, axis: z } = this;
      for (let i = this.mass.length; i--;) {
        const a = 3 * i;
        let r = Math.hypot(p[a], p[a + 1], p[a + 2]), f = -gm / r ** 3 * h / 2;
        for (let k = a; k < a + 3; k++) { v[k] += f * p[k]; p[k] += v[k] * h; }
        r = Math.hypot(p[a], p[a + 1], p[a + 2]); f = -gm / r ** 3 * h / 2;
        for (let k = a; k < a + 3; k++) v[k] += f * p[k];
        if (r < this.host.radius) { this.fallen += this.mass[i]; this.drop(i); continue; }
        if (!damp) continue;
        const loss = 1 - Math.exp(-h / (damp * 2 * Math.PI * Math.sqrt(r ** 3 / gm)));
        // arah radial di bidang piringan, lalu arah tegak lurusnya
        const up = p[a] * z[0] + p[a + 1] * z[1] + p[a + 2] * z[2], flat = Math.sqrt(Math.max(1e-30, r * r - up * up));
        const vz = v[a] * z[0] + v[a + 1] * z[1] + v[a + 2] * z[2];
        let vr = 0;
        for (let k = 0; k < 3; k++) vr += v[a + k] * (p[a + k] - up * z[k]) / flat;
        for (let k = 0; k < 3; k++) v[a + k] -= loss * (vr * (p[a + k] - up * z[k]) / flat + vz * z[k]);
      }
    }
    drop(i) {
      const n = this.mass.length - 1;
      for (const x of [this.pos, this.vel]) { for (let k = 0; k < 3; k++) x[3 * i + k] = x[3 * n + k]; x.length = 3 * n; }
      this.mass[i] = this.mass[n]; this.mass.length = n;
    }
    accrete() {
      const { pos: p, vel: v, mass: m, roche, host } = this;
      if (this.turns < 4) return;                                          // masih awan panas
      for (let i = 0; i < m.length; i++) {
        const a = 3 * i, r = Math.hypot(p[a], p[a + 1], p[a + 2]);
        if (r < roche) continue;
        for (let j = m.length - 1; j > i; j--) {
          const b = 3 * j, x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2];
          const near = Math.max(REACH_MIN * host.radius * Math.cbrt((m[i] + m[j]) / this.total * PARTICLES), REACH * r * Math.cbrt((m[i] + m[j]) / (3 * host.mass)));
          if (x * x + y * y + z * z > near * near || Math.hypot(p[b], p[b + 1], p[b + 2]) < roche) continue;
          const M = m[i] + m[j];
          for (const q of [p, v]) for (let k = 0; k < 3; k++) q[a + k] = (m[i] * q[a + k] + m[j] * q[b + k]) / M;
          m[i] = M;
          this.drop(j);
        }
      }
    }
    get moons() { return this.mass.filter(x => x >= MOON * this.total).length; }
    // Massa cincin: partikel di dalam batas Roche.
    get ring() { return this.mass.reduce((s, x, i) => s + (Math.hypot(...this.pos.slice(3 * i, 3 * i + 3)) < this.roche ? x : 0), 0); }
  }

  return { assess, rise, cool, kind, density, Disk, MELT, PARTICLES, MOON };
})();
