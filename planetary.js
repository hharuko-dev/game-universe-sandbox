// ============================================================
// TATA SURYA ACAK (Fase 7B). JavaScript murni: tidak mengenal Three.js atau DOM.
// Dimuat sesudah tree.js (Dice), physics.js, stellar.js, dan zone.js. Hasilnya skenario
// biasa dalam AU, massa Matahari, dan tahun, jadi engine utama menjalankannya tanpa
// perlakuan khusus. Kode (seed) yang sama selalu memberi sistem yang sama.
//
//   bintang   massa menurut fungsi massa Kroupa (2001), radius dan cahaya dari stellar.js
//   susunan   batuan di dalam garis salju (2,7 AU x akar L), raksasa di luarnya
//   jarak     sekian kali radius Hill bersama antar tetangga, supaya tidak saling melempar
//             (dua planet stabil di atas 2 akar 3 = 3,5; di sini 11 sampai 30)
//   radius    dari massa menurut Chen & Kipping (2017)
//   ganda     planet di luar batas stabil Holman & Wiegert (1999)
// Udara, bulan, cincin, dan warna adalah rekaan yang masuk akal, bukan ramalan.
// ============================================================
const Planetary = (() => {
  const EARTH = 3.0034896e-6, JUPITER = 9.5479191e-4, R_EARTH = 4.25876e-5, AU_KM = 149597870.7, TURN = 2 * Math.PI;
  const STARS = { any: null, red: [.2, .5], sun: [.75, 1.15], white: [1.5, 2.4], pair: [.6, 1.2] };

  // Kroupa: dN/dm ~ m^-1,3 di bawah 0,5 Msun dan m^-2,3 di atasnya.
  function kroupa(rnd, lo = .2, hi = 2.6) {
    const part = (a, b, p) => (b ** (1 - p) - a ** (1 - p)) / (1 - p), A = part(lo, .5, 1.3), B = .5 * part(.5, hi, 2.3);
    let u = rnd() * (A + B), a = lo, p = 1.3;
    if (u > A) { u = (u - A) / .5; a = .5; p = 2.3; }
    return (a ** (1 - p) + u * (1 - p)) ** (1 / (1 - p));
  }
  // Radius dalam radius Bumi untuk massa m (massa Bumi).
  function size(m) { return m < 2.04 ? 1.008 * m ** .279 : m < 131.6 ? .808 * (m / 1) ** .589 * (1.008 * 2.04 ** .279) / (.808 * 2.04 ** .589) : 17.74 * m ** -.044 * (14.3 / (17.74 * 131.6 ** -.044)); }

  const PALETTE = {
    lava: [0x6a3a2c, 0xff6a2a], barren: [0x8c8279, 0xa89c90], desert: [0xc48a5a, 0xd9a878], ocean: [0x4f7fae, 0x7fb4d8], ice: [0xb8c8d4, 0xdfe9f0],
    hot: [0x8a6f7c, 0xb79aa0], jovian: [0xc9a27c, 0xe0c09a], saturnian: [0xcdb98c, 0xe4d4a8], neptunian: [0x6f94c4, 0x9cc4ec]
  };

  // reach(radius AU) = jangkauan tabrakan yang dipakai simulasi (ukuran gambar).
  function make({ seed, star = 'any', layout = 'any', reach, attempt = 0 }) {
    const rnd = Dice.from(`tata surya ${seed} ${star} ${layout} ${attempt}`);
    if (layout === 'any') layout = rnd.pick(['solar', 'solar', 'compact', 'hot', 'giants', 'living']);
    if (star === 'any' && layout === 'living') star = 'sun';
    const pair = star === 'pair' || star === 'any' && rnd() < .15, span = STARS[star];
    const m1 = span ? rnd.range(...span) : pair ? rnd.range(.6, 1.2) : kroupa(rnd), suns = [];
    const letters = 'BCDFGHJKLMNPRSTVXZ', code = rnd.pick(letters) + rnd.pick(letters) + '-' + Math.floor(rnd.range(100, 9999));
    const body = (id, name, more) => ({ id, name, ...more });
    const sun = (id, name, m) => {
      const u = rnd.range(.04, .26), at = Stellar.state({ mass: m, star: Stellar.birth(m, { u }) });
      suns.push(at);
      return body(id, name, { look: 'star', color: tint(at.T), massSolar: m, radiusAu: at.R, rotationHours: rnd.log(300, 900), axialTiltDeg: rnd.range(0, 8), cohesionPa: 0, life: { u } });
    };
    const list = [];
    let M = m1, inner;
    if (pair) {
      const m2 = m1 * rnd.range(.4, .98), e = rnd.range(0, .15);
      const A = sun('gen-a', `${code} A`, m1), B = sun('gen-b', `${code} B`, m2), a = 1.7 * (reach(A.radiusAu) + reach(B.radiusAu)) / (1 - e), mu = m2 / (m1 + m2);
      M = m1 + m2;
      const o = Physics.fromElements(Physics.G * M, a, e, 0, 0, TURN * rnd(), TURN * rnd());
      for (const [b, k] of [[A, -mu], [B, 1 - mu]]) { b.positionAu = o.positionAu.map(x => x * k); b.velocityAuPerYr = o.velocityAuPerYr.map(x => x * k); }
      list.push(A, B);
      inner = 1.25 * a * (1.6 + 5.1 * e - 2.22 * e * e + 4.12 * mu - 4.27 * e * mu - 5.09 * mu * mu + 4.61 * e * e * mu * mu);
    } else {
      const A = sun('gen-a', code, m1);
      A.positionAu = [0, 0, 0]; A.velocityAuPerYr = [0, 0, 0];
      list.push(A);
      inner = 1.35 * reach(A.radiusAu) + .06;
    }
    const L = suns.reduce((s, x) => s + x.L, 0), T = suns.reduce((s, x) => s + x.T * x.L, 0) / L, snow = 2.7 * Math.sqrt(L), [near, far] = Zone.edges(L, T);
    const heatAt = a => 278.5 * L ** .25 / Math.sqrt(a);   // suhu setimbang benda gelap, K

    // ---------- Susunan planet ----------
    const edge = { solar: 34, compact: Math.max(3.2, 6 * inner), hot: 22, giants: 45, living: 26 }[layout] * Math.min(1.4, Math.max(.7, Math.sqrt(M)));
    const most = Math.round(rnd.range(...{ solar: [6, 9.4], compact: [5, 7.4], hot: [3, 5.4], giants: [4, 6.4], living: [6, 8.4] }[layout]));
    const rich = rnd() < Math.min(.9, .35 + .4 * M), planets = [];
    const weigh = a => {
      const icy = a > snow;
      if (layout === 'hot' && !planets.length) return rnd.log(120, 900);
      if (layout === 'compact') return rnd.log(.4, 9);
      if (layout === 'giants') return a > .6 * snow ? rnd.log(60, 1500) : rnd.log(.3, 8);
      if (!icy) return rnd.log(.06, layout === 'solar' ? 3 : 6);
      return a < 5 * snow && rich ? rnd.log(50, 900) : a < 13 * snow ? rnd.log(8, 40) : rnd.log(.01, 4);
    };
    let a = inner * rnd.range(1.02, 1.5) + (layout === 'solar' || layout === 'living' ? .15 * Math.sqrt(L) : 0), life = -1;
    while (planets.length < most && a < edge) {
      let m = weigh(a);
      // Dunia layak huni: planet batuan sekelas Bumi, di bagian dalam zona.
      if (layout === 'living' && life < 0 && a > near * 1.04) { a = Math.max(a, near * 1.04); if (a < near + .45 * (far - near)) { m = rnd.range(.6, 1.7); life = planets.length; } }
      const r = size(m) * (m > 131 ? rnd.range(.95, 1.12) : rnd.range(.95, 1.06)) * R_EARTH, e = Math.min(.12, rnd.rayleigh(planets.length === life ? .012 : .028));
      if (planets.length) {              // jaga jarak dari tetangga dalam, juga ukuran gambarnya
        const p = planets.at(-1), need = p.a * (1 + p.e) + 1.35 * (reach(p.r) + reach(r)), least = p.a * hillGap(p.m, m, M, 9);
        a = Math.max(a, need / (1 - e), least);
      } else a = Math.max(a, (inner + reach(r)) / (1 - e));
      if (a > edge) break;
      planets.push({ a, e, m, r });
      const next = layout === 'living' && life < 0 ? .6 * near : layout === 'compact' ? 0 : a * .3;
      a = Math.max(a * hillGap(m, m, M, rnd.range(11, 30)), a + next * rnd.range(.6, 1.4));
      if (layout === 'living' && life < 0 && a > near + .3 * (far - near)) a = Math.max(near * 1.05, planets.at(-1).a * hillGap(m, 1, M, 10));
    }

    // ---------- Sifat tiap planet ----------
    const moons = [], made = {};
    planets.forEach((p, n) => {
      const id = `gen-${n + 1}`, name = `${code} ${String.fromCharCode(98 + n)}`, heat = heatAt(p.a), gas = p.m > 10 || p.m > 4 && rnd() < .5, mass = p.m * EARTH;
      const lift = p.m ** .5 / Math.sqrt(p.r / R_EARTH), holds = !gas && lift / Math.sqrt(heat / 255) > .55;   // gravitasi cukup kuat menahan udara
      const zoned = p.a > near && p.a < far && p.m > .4;
      const kind = gas ? p.m > 60 ? heat > 600 ? 'hot' : rnd() < .5 ? 'jovian' : 'saturnian' : heat > 600 ? 'hot' : 'neptunian'
        : heat > 750 ? 'lava' : zoned && holds && (n === life || rnd() < .6) ? 'ocean' : heat < 190 ? rnd() < .8 ? 'ice' : 'barren' : holds ? 'desert' : 'barren';
      const bar = gas ? 0 : kind === 'ocean' ? rnd.log(.6, 2.5) : holds ? rnd.log(.004, heat > 300 ? 60 : 3) : 0;
      // Dunia laut: siklus karbonat dan silikat mengatur CO2 sampai airnya cair (Walker 1981),
      // jadi rumah kacanya mengikuti cahaya yang diterima. Angka 1,63 = seluruh rumah kaca Bumi.
      const sunlight = (heat / 278.6) ** 4, vary = rnd.range(.8, 1.2);
      const tau = kind === 'ocean' ? Math.max(.03, ((1.63 + .12 * (vary - 1)) / sunlight - 1) / .75 - .37) : bar ? .47 * bar ** .8 * vary : 0;
      const colors = PALETTE[kind], K = Math.max(120, heat), scale = 8.314 * K / ((gas ? .0023 : .029) * 9.81 * p.m / (p.r / R_EARTH) ** 2) / 1000;   // tinggi skala, km
      const ground = gas ? .2 : 1.225 * bar * 288 / K;
      const water = kind === 'ocean' ? rnd.log(1.5e-4, 1.2e-3) : kind === 'ice' ? rnd.range(.08, .5) : 0;
      const o = Physics.fromElements(Physics.G * (M + mass), p.a, p.e, Math.min(.12, rnd.rayleigh(.025)), TURN * rnd(), TURN * rnd(), TURN * rnd());
      const ring = gas && p.m > 30 && rnd() < .3;
      list.push(body(id, name, {
        look: 'world', color: '#' + colors[1].toString(16).padStart(6, '0'), massSolar: mass, radiusAu: p.r, cohesionPa: gas ? 0 : 1e7,
        rotationHours: gas ? rnd.range(9, 18) : rnd.log(10, 60), axialTiltDeg: rnd() < .1 ? rnd.range(60, 170) : Math.min(55, rnd.rayleigh(16)),
        world: { kind, seed: 1 + Math.floor(rnd() * 9e5), tint: colors[0], trail: colors[1], ring, air: gas ? [colors[1], .5, 1.018] : bar > .02 ? [kind === 'ocean' ? 0x7ab4ff : kind === 'ice' ? 0xb8d4ea : 0xf0c090, Math.min(1.2, .6 + .2 * Math.log10(bar * 10)), 1.03] : null },
        ...ground > 1e-4 ? { atmosphere: { source: 'Rekaan generator: satu tinggi skala', ...gas ? { gas: true } : {}, profile: [[0, ground], [scale * 10, ground * Math.exp(-10)]] } } : {},
        positionAu: o.positionAu, velocityAuPerYr: o.velocityAuPerYr
      }));
      made[id] = gas ? { matter: p.m > 60 ? { H: .71, He: .25, Fe: .01, Si: .01, H2O: .02 } : { H: .1, He: .04, Fe: .08, Si: .17, H2O: .61 }, climate: { tau: 2, kind: 'gas', albedo: .32, internal: p.m > 60 ? 4 : .2 } } : {
        matter: kind === 'ice' ? { Fe: .2 * (1 - water), Si: .8 * (1 - water), H2O: water } : { Fe: .3, Si: .7 - water, H2O: water },
        climate: { ...bar ? { tau, pressure: bar } : {}, kind: kind === 'ocean' ? 'sea' : kind === 'ice' ? 'icy' : 'rock', albedo: { ocean: .3, ice: .55, desert: .25, barren: .13, lava: .1 }[kind] }
      };
      // Bulan: di bagian dalam jangkauan Hill, di luar batas Roche.
      const hill = p.a * (1 - p.e) * Math.cbrt(mass / (3 * M)), many = gas ? Math.floor(rnd.range(1, p.m > 60 ? 4.6 : 3.2)) : rnd() < .35 ? 1 : 0;
      let d = (gas ? rnd.range(5, 8) : rnd.range(20, 45)) * p.r;
      for (let k = 0; k < many && d < .3 * hill; k++) {
        const mm = mass * (gas ? rnd.log(8e-6, 1.6e-4) : rnd.log(1e-4, 8e-3)), mr = Math.min(.45 * p.r, 1.05 * size(mm / EARTH) * R_EARTH * (heat < 190 ? 1.2 : 1)), look = heat < 190 ? rnd.pick(['ice', 'ice', 'barren']) : 'barren';
        moons.push({ id: `${id}-m${k + 1}`, name: `${name} ${['I', 'II', 'III', 'IV'][k]}`, satelliteOf: id, massSolar: mm, radiusAu: mr,
          world: { kind: look, seed: 1 + Math.floor(rnd() * 9e5), tint: PALETTE[look][0], trail: PALETTE[look][1], moon: true },
          orbit: { aAu: d, e: rnd.range(0, .02), incDeg: rnd.range(0, 3), nodeDeg: 360 * rnd(), periDeg: 360 * rnd(), meanAnomalyDeg: 360 * rnd(), poleRaDec: [270 + rnd.range(-20, 20), 66.6 + rnd.range(-6, 6)] } });
        d *= rnd.range(1.55, 2.1);
      }
    });

    // Sabuk di celah lebar di sisi dalam raksasa terdalam, dengan celah resonansinya sendiri.
    let particles = null;
    const g = planets.findIndex((p, i) => p.m > 60 && i > 0);
    if (g > 0) {
      const J = planets[g], P = planets[g - 1], clear = 1.3 * (J.m * EARTH / M) ** (2 / 7) * J.a, aMin = P.a * (1 + P.e) * 1.2 + 1.5 * reach(P.r), aMax = Math.min(J.a * .66, J.a * (1 - J.e) - 1.3 * clear);
      if (aMax > 1.15 * aMin && rnd() < .8) particles = { aMin, aMax, seed: 1 + Math.floor(rnd() * 1e6), gaps: [[3, .012], [2.5, .008], [7 / 3, .005], [2, .009]].map(([q, w]) => [J.a * q ** (-2 / 3), J.a * w * .5]) };
    }
    const comets = rnd() < .5 ? 1 + +(rnd() < .4) : 0;
    for (let k = 0; k < comets; k++) {
      const q = Math.max(1.6 * inner, rnd.range(.4, 1.2) * Math.sqrt(L)), Q = rnd.range(12, 32), a = (q + Q) / 2, o = Physics.fromElements(Physics.G * M, a, (Q - q) / (Q + q), rnd.range(.15, 1.1), TURN * rnd(), TURN * rnd(), TURN * rnd());
      list.push(body(`gen-c${k + 1}`, `Komet ${code}/${k + 1}`, { look: 'comet', massSolar: rnd.log(1e-17, 2e-16), radiusAu: rnd.log(1.5e-8, 4e-8), rotationHours: rnd.range(6, 60), axialTiltDeg: 180 * rnd(), cohesionPa: 100, ...o }));
    }
    const outer = planets.at(-1)?.a ?? 5;
    return { name: code, seed, layout, pair, bodies: list, satellites: moons, particles, made, comets, zone: [near, far], count: planets.length, living: planets.filter((p, i) => list[i + suns.length].world.kind === 'ocean').length,
      mass: m1, view: { r: outer }, note: `Sistem rekaan dari kode ${seed}. Massa bintang menurut Kroupa (2001), radius planet menurut Chen & Kipping (2017), jarak antarplanet menurut radius Hill bersama. Udara, bulan, cincin, dan warnanya rekaan.` };
  }
  // Perbandingan jarak dua planet yang terpisah `gap` kali radius Hill bersama.
  function hillGap(a, b, M, gap) { const x = Math.min(.48, gap * .5 * Math.cbrt((a + b) * EARTH / (3 * M))); return (1 + x) / (1 - x); }
  // Warna bintang menurut suhunya, sama dengan rona di katalog.
  function tint(T) { const S = [[3000, 0xff9a5c], [4200, 0xffb878], [5800, 0xffe0a8], [7000, 0xfff3e0], [9500, 0xe2eaff], [30000, 0xa8c4ff]], k = Math.max(1, S.findIndex(s => s[0] >= T)), [a, b] = [S[k - 1], S[k]], f = Math.min(1, Math.max(0, (T - a[0]) / (b[0] - a[0])));
    return '#' + [16, 8, 0].map(s => Math.round((a[1] >> s & 255) * (1 - f) + (b[1] >> s & 255) * f).toString(16).padStart(2, '0')).join(''); }

  // ---------- Uji kestabilan ----------
  // Jalankan engine yang sama selama `years`; lolos bila tidak ada tabrakan, tidak ada
  // planet yang terlempar, dan sumbu panjang orbitnya berubah kurang dari 12%.
  // `reach` di sini tabel id -> jangkauan, karena fungsi tidak bisa dikirim ke worker.
  function check({ bodies, reach }, years, until = Infinity) {
    const sim = new Physics.NBody(), planets = bodies.filter(b => b.look === 'world').map(b => b.id);
    let hit = null;
    sim.reach = b => reach[b.id] ?? b.radius;
    sim.onMerge = e => { hit ??= [e.kept.id, e.lost.id]; };
    Physics.loadSystem(sim, { units: { distance: 'AU', mass: 'solarMass', time: 'julianYear' }, bodies: bodies.filter(b => b.look !== 'comet').map(({ atmosphere, ...b }) => b) });
    const orbit = () => {
      const lit = sim.bodies.map((b, i) => i).filter(i => !planets.includes(sim.bodies[i].id)), M = lit.reduce((s, i) => s + sim.bodies[i].mass, 0), c = [0, 0, 0, 0, 0, 0];
      for (const i of lit) for (let k = 0; k < 3; k++) { c[k] += sim.bodies[i].mass * sim.pos[3 * i + k] / M; c[k + 3] += sim.bodies[i].mass * sim.vel[3 * i + k] / M; }
      return planets.map(id => { const i = sim.bodies.findIndex(b => b.id === id); if (i < 0) return null; return Belt.ellipse(Physics.G * (M + sim.bodies[i].mass), [0, 1, 2].map(k => sim.pos[3 * i + k] - c[k]), [0, 1, 2].map(k => sim.vel[3 * i + k] - c[k + 3])); });
    };
    const first = orbit(), e0 = sim.energy();
    let worst = 0;
    while (sim.time < years && !hit && Date.now() < until) {
      for (let k = 0; k < 500 && !hit; k++) sim.step();
      const o = orbit();
      if (o.some(x => !x)) return { ok: false, why: 'lepas', years: sim.time };
      o.forEach((x, i) => { worst = Math.max(worst, Math.abs(x.a / first[i].a - 1)); });
      if (worst > .12) break;
    }
    return { ok: !hit && worst <= .12, why: hit ? 'tabrakan' : worst > .12 ? 'orbit bergeser' : '', worst, years: sim.time, error: Math.abs(sim.energy() / e0 - 1) };
  }
  return { make, check, size, STARS, EARTH, JUPITER };
})();
