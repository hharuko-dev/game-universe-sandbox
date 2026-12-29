// ============================================================
// IKLIM (Fase 6). JavaScript murni: tidak mengenal Three.js atau DOM.
// Dimuat sesudah matter.js dan impacts.js. Hanya membaca benda di physics engine.
//
// Model keseimbangan energi per lintang (Budyko-Sellers-North), 36 pita x 5 derajat:
//   C dT/dt = Q (1 - albedo) + q - sigma T^4 / (1 + 0,75 tau) + div(D grad T)
//   Q    penyinaran rata-rata sehari dari luminositas bintang, jarak, dan kemiringan
//        sumbu. Musim muncul sendiri dari arah sumbu terhadap bintang.
//   tau  rumah kaca atmosfer abu-abu: tau kering + uap air. Uap air mengikuti
//        tekanan jenuhnya: 0,37 (e / e_288K)^0,5. Dengan angka ini pancaran Bumi
//        punya batas ~300 W/m^2; di atasnya lautan menguap habis (runaway greenhouse).
//   D    angkutan panas udara, 0,55 W/m^2/K tiap bar (Bumi), sebanding 1 / putaran^2:
//        planet yang berputar cepat memecah anginnya menjadi pita sempit, jadi panas
//        ekuator sulit sampai ke kutub.
// Angin dan awan (winds) memakai lebar sel Hadley menurut Held dan Hou (1980):
//   lintang tepi sel = sqrt(5 g H d / (3 w^2 R^2)), d = beda suhu ekuator-kutub / rata-rata
// Beda siang-malam (swing) = respons permukaan terhadap penyinaran yang berputar.
// Langkahnya Euler mundur (tridiagonal), jadi stabil untuk Time Scale berapa pun.
// Daur karbon tidak dihitung; awan tidak mengubah albedo selain lewat laut.
// ============================================================
const Climate = (() => {
  const SIGMA = 5.670374e-8, SOLAR = 1361, G_SI = 6.6743e-11, YEAR_S = 31557600;
  const N = 36, DEG = Math.PI / 180, STEP = Math.PI / N;
  const LAT = Float64Array.from({ length: N }, (_, i) => -Math.PI / 2 + (i + .5) * STEP);      // selatan ke utara
  const AREA = LAT.map(Math.cos), AREAS = AREA.reduce((a, x) => a + x, 0);
  const EDGE = Float64Array.from({ length: N + 1 }, (_, i) => Math.max(0, Math.cos(-Math.PI / 2 + i * STEP)));
  const mean = f => { let s = 0; for (let i = 0; i < N; i++) s += AREA[i] * f(i); return s / AREAS; };
  const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
  const ramp = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  // Luminositas bintang deret utama dari massanya (satuan Matahari).
  const luminosity = m => m < .43 ? .23 * m ** 2.3 : m < 2 ? m ** 4 : m < 55 ? 1.4 * m ** 3.5 : 32000 * m;
  // Tekanan uap jenuh air, bar (Clausius-Clapeyron, 17 mbar pada 288 K).
  const steam = T => .017 * Math.exp(5420 * (1 / 288 - 1 / Math.max(T, 30)));
  // Laut Bumi (rata-rata 2,7 km bila diratakan) menutupi 71%; es setebal 1 km per luas.
  const SEA_DEEP = 2180, ICE_THICK = 1000;
  const COLD = 253, MELT = 273, BOIL = 373;
  const FROST = { co2: { name: 'CO₂', latent: 5.9e5, albedo: .55, at: P => 1 / (1 / 148 - Math.log(P / .0063) / 3148) } };
  const ALBEDO = { iron: .12, stone: .18, sea: .29, ice: .6, gas: .34 };

  // Bagian penyinaran rata-rata sehari (x konstanta bintang) di tiap lintang;
  // s = sinus lintang tempat bintang tegak lurus.
  function daily(s, out, flux) {
    const c = Math.sqrt(Math.max(0, 1 - s * s)), t = s / Math.max(1e-9, c);
    for (let i = 0; i < N; i++) {
      const x = -Math.tan(LAT[i]) * t, h = x >= 1 ? 0 : x <= -1 ? Math.PI : Math.acos(x);
      out[i] += flux / Math.PI * Math.max(0, h * Math.sin(LAT[i]) * s + AREA[i] * c * Math.sin(h));
    }
  }

  // Keadaan iklim satu benda. data = { albedo, tau, pressure, internal, kind, veil, frost }.
  // kind: 'rock' | 'sea' | 'icy' | 'gas', yaitu wajah aslinya sebelum bahannya ditukar.
  function make(b, matter, data = {}) {
    const s = { T: new Float64Array(N), avg: new Float64Array(N), snow: new Float64Array(N), ice: new Float64Array(N), budget: new Float64Array(N).fill(1),
      base: matter, pressure: data.pressure ?? 0, p0: data.pressure ?? 0, tau0: data.tau ?? 0, internal: data.internal ?? 0, veil: !!data.veil, frost: FROST[data.frost] };
    const g = grounds(b, matter);
    s.kind = data.kind ?? (g.gas > .5 ? 'gas' : g.deep > 5e4 ? 'icy' : 'rock');
    s.rock0 = ironLook(matter);
    s.wet0 = cover(g.deep);
    s.g0 = s.kind === 'icy' ? ALBEDO.ice : s.kind === 'gas' ? ALBEDO.gas : bare(s.rock0, cover(g.deep));
    s.albedo = data.albedo ?? s.g0;
    s.ghg = 1;                         // pengali gas rumah kaca, diatur pengguna
    s.T.fill(NaN);
    return s;
  }
  const ironLook = m => ramp(.75, .98, m.Fe / Math.max(1e-12, m.Fe + m.Si));
  const cover = deep => 1 - Math.exp(-deep / SEA_DEEP);
  const bare = (iron, sea) => { const land = ALBEDO.stone + (ALBEDO.iron - ALBEDO.stone) * iron; return land + (ALBEDO.sea - land) * sea; };

  // Air dan gas yang tersedia per luas permukaan. deep = lapisan air merata (m).
  function grounds(b, m) {
    const kg = b.mass * Matter.M_KG, R = b.radius * Matter.AU_M, g = G_SI * kg / (R * R), column = kg / (4 * Math.PI * R * R);
    const air = (m.H + m.He) * column * g / 1e5;               // bar
    return { g, water: m.H2O * column * g / 1e5, deep: m.H2O * column / 1000, air, gas: air > 0 ? ramp(1, 3, Math.log10(air)) : 0 };
  }

  // Semua yang bergantung pada suhu sekarang: uap, laut, jatah es, tekanan.
  function weather(s, b, matter, heat = 0) {
    const g = grounds(b, matter), T = i => s.T[i] + heat;
    g.vapor = Math.min(g.water, mean(i => Math.min(1e6, .7 * steam(T(i)))));
    // Di atas titik didih laut mengering. Disederhanakan: uapnya dianggap lepas ke angkasa,
    // jadi yang tersisa di udara hanya uap jenuh; laut kembali bila planetnya mendingin.
    g.boil = ramp(BOIL - 18, BOIL + 27, mean(T));
    g.left = Math.max(0, g.deep * (1 - g.vapor / Math.max(1e-30, g.water))) * (1 - g.boil);
    g.sea = cover(g.left);
    g.pressure = s.pressure + g.air + g.vapor;
    const was = s.kind === 'gas' ? g.gas : 1;
    g.dry = s.tau0 * was * (s.p0 ? Math.sqrt(s.pressure / s.p0) : 1) + (s.p0 ? 0 : .47 * Math.sqrt(s.pressure)) + (s.kind === 'gas' ? 0 : .3 * Math.min(300, g.air));
    g.dry *= s.ghg ?? 1;
    // Air yang sedikit terkumpul di pita terdingin (perangkap dingin), lalu meluas.
    let area = clamp(g.left / ICE_THICK) * AREAS;
    if (area >= AREAS) s.budget.fill(1);
    else { s.budget.fill(0); for (const i of [...AREA.keys()].sort((i, j) => s.avg[i] - s.avg[j])) { s.budget[i] = clamp(area / AREA[i]); area -= AREA[i]; if (area <= 0) break; } }
    for (let i = 0; i < N; i++) s.ice[i] = s.budget[i] * (1 - g.gas) * (1 - ramp(COLD, MELT, T(i)));
    g.iron = ironLook(matter);
    g.veil = s.veil && s.p0 ? ramp(.02, .3, s.pressure / s.p0) : 0;
    return g;
  }

  // Angkutan panas dibanding putaran aslinya. s.omega (rad/tahun) diisi pemanggil.
  const carry = s => { s.omega0 ??= s.omega; return s.omega0 && s.omega !== s.omega0 ? clamp((s.omega0 / Math.max(1e-9, s.omega)) ** 2, .05, 20) : 1; };

  const A = new Float64Array(N), B = new Float64Array(N), C = new Float64Array(N), R = new Float64Array(N), Q = new Float64Array(N), X = new Float64Array(N);
  // suns = [{ flux (x konstanta Matahari), dir (benda ke bintang, satuan) }], pole = arah kutub utara.
  function step(s, b, matter, suns, pole, years) {
    const dt = years * YEAR_S, w = weather(s, b, matter), { T } = s, land = bare(w.iron, 0);
    if (!(dt > 0)) return w;
    Q.fill(0);
    for (const sun of suns) daily(clamp(dot(sun.dir, pole), -1, 1), Q, sun.flux * SOLAR);
    const D = .55 * (s.kind === 'gas' ? 5 : Math.min(100, w.pressure)) * carry(s), airC = (s.kind === 'gas' ? 1.2e9 : 1e8) * Math.min(100, Math.max(w.pressure, 0) && (s.kind === 'gas' ? 1 : w.pressure)) / w.g;
    const point = s.frost && s.pressure > 1e-5 ? s.frost.at(s.pressure) : 0;
    for (let i = 0; i < N; i++) {
      const ice = s.ice[i], wet = w.sea * (1 - ramp(COLD, MELT, T[i]) );
      let shine = land + (ALBEDO.sea - land) * w.sea;
      shine += .08 * w.sea * (1.5 * Math.sin(LAT[i]) ** 2 - .5);  // laut dan awan lebih memantul saat Matahari rendah
      shine += (ALBEDO.ice - shine) * ice;
      shine += (ALBEDO.gas - shine) * w.gas;
      let albedo = s.albedo + (shine - s.g0) * (1 - w.veil);
      if (s.snow[i] > 5) albedo = Math.max(albedo, s.frost.albedo);
      const e = Math.min(.7 * steam(T[i]), w.water) / (.7 * .017), tau = w.dry + .37 * Math.sqrt(e);
      s.gain = Q[i] * (1 - clamp(albedo, .03, .85)) + s.internal;
      R[i] = s.gain;
      B[i] = 1 / (1 + .75 * tau);
      C[i] = (1e6 + airC + 1.7e8 * (w.sea - wet) + 2e6 * ice) / dt;
      X[i] = T[i];
    }
    for (let turn = 0; turn < 8; turn++) {                     // Newton untuk T^4
      let move = 0, k = 0;
      // sapuan tridiagonal (Thomas): A = superdiagonal yang sudah direduksi
      for (let i = 0; i < N; i++) {
        const lo = D * EDGE[i] / (AREA[i] * STEP * STEP), hi = D * EDGE[i + 1] / (AREA[i] * STEP * STEP), out = SIGMA * B[i] * X[i] ** 4, slope = 4 * out / X[i];
        const m = C[i] + slope + lo + hi - (i ? lo * A[i - 1] : 0), rhs = C[i] * T[i] + R[i] - out + slope * X[i] + (i ? lo * k : 0);
        A[i] = hi / m;
        k = Q[i] = rhs / m;
      }
      for (let i = N; i--;) {
        const goal = clamp(Q[i] + (i < N - 1 ? A[i] * X[i + 1] : 0), 2.7, 6000), next = clamp(goal, X[i] * .4, X[i] * 2.5);
        move = Math.max(move, Math.abs(next - X[i])); X[i] = next;
      }
      if (move < 1e-3) break;
    }
    const keep = Math.exp(-years / Math.max(1e-6, s.year ?? 1));
    for (let i = 0; i < N; i++) {
      let t = X[i];
      if (point && (t < point || s.snow[i] > 0)) {             // embun beku menahan suhu di titik bekunya
        s.snow[i] += C[i] * dt * (point - t) / s.frost.latent; t = point;
        if (s.snow[i] < 0) { t -= s.snow[i] * s.frost.latent / (C[i] * dt); s.snow[i] = 0; }
      } else s.snow[i] = 0;
      T[i] = t;
      s.avg[i] = t + (s.avg[i] - t) * keep;
    }
    return w;
  }

  // Tebakan awal: seluruh bola setimbang dengan penyinaran rata-rata. Dimulai dari
  // keadaan tanpa es, jadi planet yang bisa hangat memang mulai hangat.
  function begin(s, b, matter, suns) {
    let sum = 0;
    for (const x of suns) sum += x.flux * SOLAR / 4;
    let T = 200;
    for (let n = 0; n < 60; n++) {
      s.T.fill(T); s.avg.fill(T);
      const w = weather(s, b, matter), tau = w.dry + .37 * Math.sqrt(Math.min(.7 * steam(T), w.water) / (.7 * .017));
      T = .5 * T + .5 * Math.max(2.7, ((sum * (1 - s.albedo) + s.internal) * (1 + .75 * tau) / SIGMA) ** .25);
      T = Math.min(T, 1500);
    }
    s.T.fill(T); s.avg.fill(T);
  }

  // Jalankan sampai iklim berulang dari tahun ke tahun, tanpa memajukan simulasi.
  // orbit(fase 0..1) memberi `suns`; year = lama satu putaran dalam tahun.
  function settle(s, b, matter, orbit, pole, year, { fresh = false, turns = 90, tired } = {}) {
    const STEPS = 36;
    s.year = year;
    if (fresh || !(s.T[0] > 0)) begin(s, b, matter, [0, .25, .5, .75].flatMap(p => orbit(p).map(x => ({ ...x, flux: x.flux / 4 }))));
    const around = Array.from({ length: STEPS }, (_, n) => orbit((n + 1) / STEPS));
    let was = mean(i => s.T[i]), move = 0;
    for (let turn = 1; turn <= turns; turn++) {
      for (const suns of around) step(s, b, matter, suns, pole, year / STEPS);
      const at = mean(i => s.T[i]), last = move;
      move = at - was;
      if (turn > 2 && Math.abs(move) < .01) return turn;
      // Planet yang lambat berubah dilompatkan maju (deret geometris).
      const r = move / last;
      if (turn % 4 === 0 && r > .3 && r < .995) { const jump = clamp(move * r / (1 - r), -15, 15); for (let i = 0; i < N; i++) { s.T[i] = Math.max(2.7, s.T[i] + jump); s.avg[i] = s.T[i]; } }
      was = mean(i => s.T[i]);
      if (tired?.()) return -turn;
    }
    return turns;
  }

  // ---------- Kelayakan huni ----------
  // Tiga nilai 0..1 yang rumusnya ditampilkan di panel; skor = 100 x akar pangkat
  // tiga dari hasil kalinya, jadi satu nilai nol membuat skornya nol.
  const cosy = T => ramp0(253, 278, T) * (1 - ramp0(308, 333, T));       // penuh 5 sampai 35 C, nol di bawah -20 C dan di atas 60 C
  const ramp0 = (a, b, x) => clamp((x - a) / (b - a));
  const airy = P => P <= 0 ? 0 : ramp0(Math.log(.0061), Math.log(.5), Math.log(P)) * (1 - ramp0(Math.log(5), Math.log(100), Math.log(P)));   // penuh 0,5 sampai 5 bar
  function report(s, b, matter, suns, pole, heat = 0) {
    const w = weather(s, b, matter, heat), T = i => s.T[i] + heat, Y = i => s.avg[i] + heat;
    const melted = i => ramp(COLD, MELT, Y(i));
    const liquid = w.sea * mean(melted), warm = mean(i => cosy(Y(i)));
    const hasGround = w.gas < .99;
    const score = { warm, water: hasGround ? clamp(liquid / .3) : 0, air: hasGround ? airy(w.pressure) : 0 };
    score.total = 100 * Math.cbrt(score.warm * score.water * score.air);
    const main = suns.reduce((a, x) => !a || x.flux > a.flux ? x : a, null);
    return { ...w, heat, mean: mean(T), year: mean(Y), min: Math.min(...s.T) + heat, max: Math.max(...s.T) + heat, liquid, ice: mean(i => s.ice[i]), frost: mean(i => +(s.snow[i] > 5)),
      flux: suns.reduce((a, x) => a + x.flux, 0), noon: main ? Math.asin(clamp(dot(main.dir, pole), -1, 1)) / DEG : 0, score, hasGround };
  }

  // Angin, awan, dan beda siang-malam. day = laju Matahari melintasi langit (rad/tahun),
  // nol bila satu sisi selalu menghadap bintang.
  function winds(s, b, r, day) {
    const w = Math.max(1e-12, s.omega / YEAR_S), R = b.radius * Matter.AU_M, T = Math.max(20, r.mean), gas = s.kind === 'gas' || r.gas > .5;
    const H = 8.314 * T / ((gas ? .0023 : .029) * r.g), d = clamp((s.T[N / 2] - .5 * (s.T[0] + s.T[N - 1])) / T, .02, .6);
    const edge = Math.sqrt(5 * r.g * H * d / 3) / (w * R), cells = clamp(.59 * (Math.PI / 2) / edge, 1, 12);
    const airy = gas ? 1 : r.pressure > .0005 ? 1 : 0, speed = airy * Math.min(r.g * H * d / (2 * w * R * .707), Math.sqrt(r.g * H * d));
    // Respons linear: S / |i C W + 4 sigma T^3 B|; permukaan kering memakai inersia termal.
    const W = Math.abs(day) / YEAR_S, noon = r.flux * SOLAR / 2 * (1 - s.albedo), B = 1 / (1 + .75 * r.dry);
    const hold = (60 + 140 * clamp(r.pressure / .006)) * Math.sqrt(W) + (3e7 * Math.min(100, r.pressure) / r.g + 2e7 * r.sea) * W + 4 * SIGMA * T ** 3 * B + (W ? 0 : .55 * Math.min(100, r.pressure) * 4);
    const swing = gas ? 0 : Math.min(.65 * T, noon / hold);
    const wet = clamp(r.liquid / .3), cover = gas ? 0 : clamp(.85 * wet + .6 * clamp(r.vapor), 0, .95) * clamp(r.pressure / .1);
    return { cells, speed, swing, cover, still: W === 0 };
  }

  // Penyinaran sepanjang orbit Kepler dari posisi dan kecepatan relatif sekarang.
  // null bila tidak terikat.
  function kepler(mu, p, v) {
    const r = Math.hypot(...p), a = 1 / (2 / r - dot(v, v) / mu);
    if (!(a > 0) || !Number.isFinite(a)) return null;
    const rv = dot(p, v), e3 = p.map((x, k) => ((dot(v, v) - mu / r) * x - rv * v[k]) / mu), e = Math.hypot(...e3);
    if (e >= .999) return null;
    const h = [p[1] * v[2] - p[2] * v[1], p[2] * v[0] - p[0] * v[2], p[0] * v[1] - p[1] * v[0]], H = Math.hypot(...h);
    if (!H) return null;
    const x = e > 1e-6 ? e3.map(c => c / e) : p.map(c => c / r), z = h.map(c => c / H), y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const X0 = dot(p, x) / a + e, Y0 = dot(p, y) / a / Math.sqrt(1 - e * e), E0 = Math.atan2(Y0, X0), M0 = E0 - e * Math.sin(E0);
    return { year: 2 * Math.PI * Math.sqrt(a ** 3 / mu), at(phase) {
      const M = M0 + 2 * Math.PI * phase; let E = M + e * Math.sin(M);
      for (let n = 0; n < 12; n++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
      const c = a * (Math.cos(E) - e), d = a * Math.sqrt(1 - e * e) * Math.sin(E);
      return x.map((q, k) => c * q + d * y[k]);
    } };
  }

  return { N, LAT, FROST, make, step, settle, report, weather, luminosity, kepler, winds, daily, mean, steam };
})();
