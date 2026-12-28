// ============================================================
// TABRAKAN GALAKSI (Fase 7B). JavaScript murni, dimuat sesudah tree.js di Web Worker.
// Skalanya jauh di luar AU dan tahun, jadi modul ini punya satuan sendiri dan tidak
// menyentuh engine utama:
//   jarak kpc, laju km/detik, massa 1e10 Msun; G = 43007,1; 1 satuan waktu = 977,8 juta tahun
//
// Tiap galaksi: piringan eksponensial, tonjolan dan halo materi gelap berprofil
// Hernquist (1990). Semuanya partikel yang saling menarik, jadi gesekan dinamis, ekor
// pasang surut, dan penggabungan muncul dari gravitasi, tidak digambar.
//   halo, tonjolan  sebaran laju dari persamaan Jeans isotropik
//   piringan        laju putar dari ketiga komponen, dispersi menurut Toomre Q = 1,3
// Gas, pembentukan bintang, dan lubang hitam pusat tidak dihitung.
// ============================================================
const Galaxy = (() => {
  const G = 43007.1, MYR = 977.792;
  const DISC = 0, BULGE = 1, HALO = 2;
  const MODEL = { disc: 5, Rd: 3, z0: .3, bulge: 1, ab: .6, halo: 90, ah: 28, edge: 150 };   // seukuran Bima Sakti
  const Q = 1.3, SOFT_HALO = .8;           // partikel halo lebih berat, jadi dibuat lebih lembut

  // Fungsi Bessel termodifikasi (Abramowitz & Stegun 9.8), untuk gravitasi piringan (Freeman 1970).
  const poly = (t, c) => c.reduceRight((s, x) => s * t + x, 0);
  const I0 = x => x < 3.75 ? poly((x / 3.75) ** 2, [1, 3.5156229, 3.0899424, 1.2067492, .2659732, .0360768, .0045813]) : Math.exp(x) / Math.sqrt(x) * poly(3.75 / x, [.39894228, .01328592, .00225319, -.00157565, .00916281, -.02057706, .02635537, -.01647633, .00392377]);
  const I1 = x => x < 3.75 ? x * poly((x / 3.75) ** 2, [.5, .87890594, .51498869, .15084934, .02658733, .00301532, .00032411]) : Math.exp(x) / Math.sqrt(x) * poly(3.75 / x, [.39894228, -.03988024, -.00362018, .00163801, -.01031555, .02282967, -.02895312, .01787654, -.00420059]);
  const K0 = x => x <= 2 ? -Math.log(x / 2) * I0(x) + poly((x / 2) ** 2, [-.57721566, .4227842, .23069756, .0348859, .00262698, .0001075, .0000074]) : Math.exp(-x) / Math.sqrt(x) * poly(2 / x, [1.25331414, -.07832358, .02189568, -.01062446, .00587872, -.0025154, .00053208]);
  const K1 = x => x <= 2 ? Math.log(x / 2) * I1(x) + poly((x / 2) ** 2, [1, .15443144, -.67278579, -.18156897, -.01919402, -.00110404, -.00004686]) / x : Math.exp(-x) / Math.sqrt(x) * poly(2 / x, [1.25331414, .23498619, -.0365562, .01504268, -.00780353, .00325614, -.00068245]);

  // Satu galaksi di titik asal, sumbu putarnya +z. q = massa terhadap MODEL.
  function make({ q = 1, stars, dark, rnd, eps }) {
    const s = Math.cbrt(q), g = { ...MODEL, disc: MODEL.disc * q, bulge: MODEL.bulge * q, halo: MODEL.halo * q, Rd: MODEL.Rd * s, z0: MODEL.z0 * s, ab: MODEL.ab * s, ah: MODEL.ah * s, edge: MODEL.edge * s };
    const hern = (M, a, r) => M * (r / (r + a)) ** 2, cut = (g.edge / (g.edge + g.ah)) ** 2, haloMass = g.halo * cut;
    const discIn = r => g.disc * (1 - (1 + r / g.Rd) * Math.exp(-r / g.Rd));
    const inside = r => hern(g.bulge, g.ab, r) + Math.min(haloMass, hern(g.halo, g.ah, r)) + discIn(r);
    // Tabel dispersi: rho s^2 = integral rho G M / r^2 dr dari luar ke dalam.
    const STEPS = 400, R0 = .01 * s, R1 = 20 * g.edge, at = i => R0 * (R1 / R0) ** (i / STEPS);
    const jeans = a => {
      const rho = r => 1 / (r * (r + a) ** 3), f = r => rho(r) * G * inside(r) * r / (r * r + eps * eps) ** 1.5, out = new Float64Array(STEPS + 1);
      for (let i = STEPS - 1, sum = 0; i >= 0; i--) { const x = at(i), y = at(i + 1); sum += .5 * (f(x) * x + f(y) * y) * Math.log(y / x); out[i] = Math.sqrt(sum / rho(x)); }
      return r => { const x = Math.min(STEPS - 1.001, Math.max(0, Math.log(r / R0) / Math.log(R1 / R0) * STEPS)), i = Math.floor(x); return out[i] + (out[i + 1] - out[i]) * (x - i); };
    };
    const deep = r => { let sum = 0, a = Math.max(r, .05); for (let k = 0; k < 24; k++) { const b = a * 1.5; sum += G * inside((a + b) / 2) * (1 / a - 1 / b); a = b; } return sum; };   // potensial kira-kira
    const vc2 = R => { const y = Math.max(1e-3, R / (2 * g.Rd)), soft = R * R / (R * R + eps * eps) ** 1.5 * (inside(R) - discIn(R)) * G; return soft + 2 * G * g.disc / g.Rd * y * y * (I0(y) * K0(y) - I1(y) * K1(y)); };
    const bulgeN = Math.round(stars * .2), n = stars + dark, pos = new Float64Array(3 * n), vel = new Float64Array(3 * n), mass = new Float64Array(n), part = new Uint8Array(n), home = new Float32Array(n);
    const ball = () => { const z = 2 * rnd() - 1, a = 2 * Math.PI * rnd(), r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; };
    const sigmaB = jeans(g.ab), sigmaH = jeans(g.ah);
    for (let i = 0; i < n; i++) {
      const c = i >= stars ? HALO : i < bulgeN ? BULGE : DISC;
      part[i] = c;
      mass[i] = c === HALO ? haloMass / dark : c === BULGE ? g.bulge * .96 / bulgeN : g.disc / (stars - bulgeN);
      if (c !== DISC) {
        const a = c === HALO ? g.ah : g.ab, u = Math.sqrt(rnd() * (c === HALO ? cut : .96)), r = a * u / (1 - u), d = ball(), s = (c === HALO ? sigmaH : sigmaB)(r), top = .95 * Math.sqrt(2 * deep(r));
        let v;
        do v = [s * rnd.normal(), s * rnd.normal(), s * rnd.normal()]; while (Math.hypot(...v) > top);
        for (let k = 0; k < 3; k++) { pos[3 * i + k] = r * d[k]; vel[3 * i + k] = v[k]; }
        home[i] = r / g.Rd;
        continue;
      }
      let x;                             // R/Rd dari sebaran x e^-x, sampai 5 Rd
      do x = -Math.log((1 - rnd()) * (1 - rnd())); while (x > 5);
      const R = x * g.Rd, a = 2 * Math.PI * rnd(), z = g.z0 * Math.atanh(Math.max(-.999, Math.min(.999, 2 * rnd() - 1)));
      const h = .02 * R + .01, v2 = vc2(R), slope = (vc2(R + h) - vc2(R - h)) / (2 * h), W2 = v2 / (R * R), k2 = Math.max(W2, 2 * W2 + slope / R), S = g.disc / (2 * Math.PI * g.Rd ** 2) * Math.exp(-x);
      const sR = Math.min(.35 * Math.sqrt(v2), Q * 3.36 * G * S / Math.sqrt(k2)), sT = sR * Math.sqrt(k2 / (4 * W2)), sz = Math.sqrt(Math.PI * G * S * g.z0);
      const mean = Math.sqrt(Math.max(.2 * v2, v2 + sR * sR * (1 - k2 / (4 * W2) - 2 * x))), vR = sR * rnd.normal(), vT = mean + sT * rnd.normal();
      pos.set([R * Math.cos(a), R * Math.sin(a), z], 3 * i);
      vel.set([vR * Math.cos(a) - vT * Math.sin(a), vR * Math.sin(a) + vT * Math.cos(a), sz * rnd.normal()], 3 * i);
      home[i] = x;
    }
    // Pusat massanya persis di titik asal dan diam.
    const total = mass.reduce((s, m) => s + m, 0);
    for (const q of [pos, vel]) for (let k = 0; k < 3; k++) { let s = 0; for (let i = 0; i < n; i++) s += mass[i] * q[3 * i + k]; for (let i = 0; i < n; i++) q[3 * i + k] -= s / total; }
    return { pos, vel, mass, part, home, total, n };
  }

  // Jenis pertemuan. q = perbandingan massa, rp = jarak terdekat orbit parabola (kpc),
  // tilt = [miring, arah] sumbu putar tiap galaksi terhadap bidang orbit (derajat).
  const KINDS = {
    random: rnd => ({ q: rnd.range(.25, 1), rp: rnd.range(2, 20), tilt: [[Math.acos(rnd.range(-1, 1)) * 180 / Math.PI, 360 * rnd()], [Math.acos(rnd.range(-1, 1)) * 180 / Math.PI, 360 * rnd()]] }),
    tails: rnd => ({ q: rnd.range(.85, 1), rp: rnd.range(8, 11), tilt: [[rnd.range(5, 25), 360 * rnd()], [rnd.range(5, 25), 360 * rnd()]] }),
    ring: rnd => ({ q: rnd.range(.3, .4), rp: .6, start: 60, tilt: [[90, 'dive'], [60, 360 * rnd()]] }),
    local: () => ({ q: .8, rp: 12, start: 130, tilt: [[62, 215], [98, 40]] }),
    minor: rnd => ({ q: .1, rp: rnd.range(8, 14), start: 60, tilt: [[rnd.range(20, 50), 360 * rnd()], [rnd.range(20, 70), 360 * rnd()]] }),
    alone: () => ({ q: 0 })              // satu galaksi, untuk menguji kestabilannya
  };

  function build({ kind = 'random', seed = 'M51', count = 24000 }) {
    const rnd = Dice.from('galaksi ' + kind + ' ' + seed), k = (KINDS[kind] ?? KINDS.random)(rnd), eps = .2, both = 1 + k.q ** .75;
    const list = [1, k.q].filter(Boolean).map((q, i) => make({ q, eps, rnd, stars: Math.round(.64 * count * (i ? k.q ** .75 : 1) / both), dark: Math.round(.36 * count * (i ? k.q ** .75 : 1) / both) }));
    const n = list.reduce((s, g) => s + g.n, 0), c = new Cloud(n, { G, eps, dt: 1.5 / MYR, theta: .8 });
    c.part = new Uint8Array(n); c.owner = new Uint8Array(n); c.home = new Float32Array(n);
    let shift = [[0, 0, 0]], push = [[0, 0, 0]], dive = 0;
    if (k.q) {                           // orbit parabola dua titik massa, mendekat dari jarak d
      const M = list[0].total + list[1].total, p = 2 * k.rp, d = k.start ?? 85, f = -Math.acos(p / d - 1), v = Math.sqrt(G * M / p);
      const r = [d * Math.cos(f), d * Math.sin(f), 0], u = [-v * Math.sin(f), v * (1 + Math.cos(f)), 0], w = [-list[1].total / M, list[0].total / M];
      shift = w.map(x => r.map(y => x * y)); push = w.map(x => u.map(y => x * y));
      dive = Math.atan2(u[1], u[0]) * 180 / Math.PI;
    }
    let at = 0;
    list.forEach((g, i) => {
      const [t, a] = (k.tilt?.[i] ?? [0, 0]).map(x => (x === 'dive' ? dive : x) * Math.PI / 180), ct = Math.cos(t), st = Math.sin(t), ca = Math.cos(a), sa = Math.sin(a);
      for (const [from, to, add] of [[g.pos, c.pos, shift[i]], [g.vel, c.vel, push[i]]]) for (let j = 0; j < g.n; j++) {
        const x = from[3 * j], y = from[3 * j + 1], z = from[3 * j + 2], X = x * ct + z * st, Z = -x * st + z * ct;
        to[3 * (at + j)] = X * ca - y * sa + add[0]; to[3 * (at + j) + 1] = X * sa + y * ca + add[1]; to[3 * (at + j) + 2] = Z + add[2];
      }
      c.mass.set(g.mass, at); c.part.set(g.part, at); c.home.set(g.home, at); c.owner.fill(i, at, at + g.n);
      for (let j = 0; j < g.n; j++) if (g.part[j] === HALO) c.soft[at + j] = SOFT_HALO ** 2;
      at += g.n;
    });
    c.info = { q: k.q, rp: k.rp, total: list.reduce((s, g) => s + g.total, 0) * 1e10 };
    // Jarak antara kedua inti: rata-rata posisi tonjolannya.
    c.gap = () => {
      if (!k.q) return 0;
      const m = [[0, 0, 0, 0], [0, 0, 0, 0]];
      for (let i = 0; i < n; i++) if (c.part[i] === BULGE) { const a = m[c.owner[i]]; for (let j = 0; j < 3; j++) a[j] += c.pos[3 * i + j]; a[3]++; }
      return Math.hypot(...[0, 1, 2].map(j => m[0][j] / m[0][3] - m[1][j] / m[1][3]));
    };
    c.years = MYR * 1e6;                 // tahun per satuan waktu
    c.report = () => ({ gap: c.gap(), energy: c.energy() });
    return c;
  }
  return { build, make, KINDS, G, MYR, DISC, BULGE, HALO };
})();
if (typeof module !== 'undefined') module.exports = { Galaxy };
