// ============================================================
// LASER (Fase 5). JavaScript murni: tidak mengenal Three.js atau DOM.
// Dimuat sesudah impacts.js. UI menembakkan sinar dengan raycast, lalu memanggil
// expose() di antara dua langkah engine; tanpa laser tidak ada yang berubah.
// Masuk: daya W, garis tengah titik AU, lama tahun. Dihitung dalam SI.
//
//   titik    rho L du/dt = P/A - sigma (T^4 - T0^4),  L = min(1 km, titik/10)
//   heat     dayanya ditahan supaya bahan tidak melewati titik didih
//   ablate   daya lebih menguapkan bahan:
//              dm/dt = (P - P_radiasi) / (Q_uap + v_lepas^2/2 + v_uap^2/2)
//            uapnya mendorong balik benda: dv = v_uap ln(m0/m1), melawan normal
//   push     permukaan dianggap cermin: F = 2 P cos(theta) / c, melawan normal
// Cahaya yang diserap (heat, ablate) mendorong F = P/c searah sinar dan memberi
// torsi r x F. Sinar dan uap berasal dari luar sistem, jadi momentum dan energi
// total benda memang berubah sebesar itu.
// ============================================================
const Laser = (() => {
  const M_KG = 1.98841e30, AU_M = 149597870700, YEAR_S = 31557600, MS = AU_M / YEAR_S;
  const C = 299792458, SIGMA = 5.67e-8, G_SI = 6.6743e-11;
  const LAYER = 1000;                  // lapisan lebur yang teraduk, m (anggapan)
  const WALL = .2;                     // lubang lebih dalam dari 0,2 x lebarnya runtuh melebar
  const BURNS = 16;                    // bekas yang disimpan tiap benda
  const RATE = { small: 1 / 12, big: 1e-4 };   // saran daya: bagian massa yang hilang per detik nyata
  // T0 = suhu dasar, hold = energi jenis saat mulai menguap (J/kg), latent = panas
  // penguapan, jet = laju rata-rata uap searah normal: 2/3 sqrt(8kT / pi m).
  const MATTER = {
    rock: { T0: 255, hold: 3.4e6, latent: 6e6, jet: 834 },        // SiO pada 3255 K
    gas: { T0: 255, hold: 14300 * 5000, latent: 0, jet: 4970 },   // H2 pada 5255 K
    star: { T0: 5772, hold: 14300 * 15000, latent: 0, jet: 18000 } // plasma H pada 20800 K
  };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const kindOf = b => Impacts.kind(b.mass);
  const heatOf = (u, kind) => MATTER[kind].T0 + Impacts.rise(u, kind);
  const radiated = (u, kind) => SIGMA * (heatOf(u, kind) ** 4 - MATTER[kind].T0 ** 4);   // W/m^2
  const rhoOf = b => b.mass * M_KG / (4 / 3 * Math.PI * (b.radius * AU_M) ** 3);
  const loadOf = (b, size) => rhoOf(b) * Math.min(LAYER, size * AU_M / 10);              // kg/m^2
  const escape2 = b => 2 * G_SI * b.mass * M_KG / (b.radius * AU_M);                     // (m/s)^2
  const costOf = (b, m) => m.hold + m.latent + escape2(b) / 2 + m.jet ** 2 / 2;          // J per kg yang lepas

  // Euler mundur, diselesaikan dengan bagi dua. Stabil untuk langkah berapa pun dan
  // berhenti di suhu setimbang. over = energi yang tak tertampung di titik didih, J/m^2.
  function warm(u, flux, load, s, kind) {
    const { hold } = MATTER[kind], net = x => x - u - s / load * (flux - radiated(x, kind));
    if (net(hold) <= 0) return { u: hold, over: -net(hold) * load };
    let a = 0, b = hold;
    if (net(0) >= 0) return { u: 0, over: 0 };
    for (let n = 0; n < 50; n++) { const m = (a + b) / 2; if (net(m) < 0) a = m; else b = m; }
    return { u: b, over: 0 };
  }

  // Bekas di permukaan: { at, size, heat, depth, volume, melted }. `at` = arah satuan
  // yang menempel pada bola (kerangka tampilan), jadi bekasnya ikut berputar.
  function burnAt(b, at, size) {
    const list = b.burns ??= [], near = .7 * Math.asin(Math.min(1, size / (2 * b.radius)));
    let burn = list.filter(x => Math.acos(Math.min(1, dot(x.at, at))) < near).sort((x, y) => dot(y.at, at) - dot(x.at, at))[0];
    if (burn) return burn;
    if (list.length >= BURNS) list.splice(list.reduce((m, x, i) => worth(x) < worth(list[m]) ? i : m, 0), 1);
    list.push(burn = { at: [...at], size, heat: 0, depth: 0, volume: 0, melted: false });
    return burn;
  }
  const worth = x => x.depth / x.size + x.heat / 1e8 + (x.melted ? .01 : 0);

  // Sinari benda b selama `years`. out = normal permukaan, beam = arah sinar (vektor
  // satuan engine). Mengubah massa, radius, putaran, dan bekas pada b. Kecepatan
  // dikembalikan sebagai dv (AU/tahun), karena letaknya berbeda untuk satelit.
  function expose(b, { mode, power, size, out, beam, at = [0, 0, 1] }, years) {
    const s = years * YEAR_S, cos = -dot(out, beam), kg = b.mass * M_KG, kind = kindOf(b), m = MATTER[kind];
    const res = { dv: [0, 0, 0], lost: 0, power: 0, force: 0, T: m.T0, gone: false };
    if (!(cos > 0)) return res;
    if (mode === 'push') {
      res.power = power;
      res.force = 2 * power * cos / C;
      res.dv = out.map(x => -x * res.force * s / kg / MS);
      return res;
    }
    const burn = burnAt(b, at, size), d = size * AU_M, area = Math.PI / 4 * d * d / Math.max(.2, cos), load = loadOf(b, size);
    const { u, over } = warm(burn.heat, power / area, load, s, kind);
    burn.heat = u;
    burn.lit = true;                   // sudah meradiasi pada langkah ini
    if (kind === 'rock' && Impacts.rise(u, kind) >= Impacts.MELT) burn.melted = true;
    res.T = heatOf(u, kind);
    res.burn = burn;
    res.power = mode === 'heat' && s ? power - over * area / s : power;
    res.force = res.power / C;
    res.dv = beam.map(x => x * res.force * s / kg / MS);
    // torsi: L = r x F t, I = 2/5 m R^2; putaran engine dalam rad/tahun
    const R = b.radius * AU_M, L = cross(out, beam).map(x => x * R * res.force * s);
    b.spin = b.spin?.map((x, k) => x + L[k] / (.4 * kg * R * R) * YEAR_S);
    if (mode === 'heat' || !over) return res;

    const lost = Math.min(kg, over * area / costOf(b, m)), left = kg - lost;
    b.fresh ??= b.mass;
    res.lost = lost / M_KG;
    if (left / M_KG < 1e-3 * b.fresh) { res.gone = true; res.lost = b.mass; return res; }
    for (let k = 0; k < 3; k++) res.dv[k] -= out[k] * m.jet * Math.log(kg / left) / MS;
    if (kind === 'rock') {             // lubang; benda gas dan bintang menutup lagi
      burn.volume += lost / rhoOf(b);
      burn.size = Math.max(burn.size, Math.min(1.4 * b.radius, Math.cbrt(burn.volume / (Math.PI / 4 * WALL)) / AU_M));
      burn.depth = burn.volume / (Math.PI / 4 * (burn.size * AU_M) ** 2) / AU_M;
    }
    b.mass = left / M_KG;              // kerapatan dan laju putar tetap
    b.radius *= Math.cbrt(left / kg);
    return res;
  }

  // Bekas mendingin sesudah sinarnya pergi. Yang dingin tanpa jejak dihapus.
  function cool(b, years) {
    if (!b.burns) return;
    const kind = kindOf(b);
    for (const x of b.burns) {
      if (!x.lit && x.heat) x.heat = warm(x.heat, 0, loadOf(b, x.size), years * YEAR_S, kind).u;
      if (x.heat < 1000) x.heat = 0;
      x.lit = false;
    }
    b.burns = b.burns.filter(x => x.heat || x.melted || x.depth);
    if (!b.burns.length) b.burns = null;
  }

  // Daya yang memberi hasil terlihat dalam beberapa detik nyata. pace = detik
  // simulasi per detik nyata.
  function suggest(b, mode, size, pace) {
    const kg = b.mass * M_KG, kind = kindOf(b), m = MATTER[kind], area = Math.PI / 4 * (size * AU_M) ** 2;
    if (mode === 'push') return kg * 500 / pace * C / 2;                                  // 500 m/detik per detik nyata
    const boil = area * (radiated(m.hold, kind) + loadOf(b, size) * m.hold / (1.5 * pace));
    return mode === 'heat' ? boil : Math.max(boil, area * radiated(m.hold, kind) + kg * (b.radius < 1e6 / AU_M ? RATE.small : RATE.big) / pace * costOf(b, m));
  }

  return { expose, cool, suggest, heatOf, kindOf, MS, M_KG, AU_M, C, MATTER, warm };
})();
