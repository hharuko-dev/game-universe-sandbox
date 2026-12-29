// ============================================================
// MASUK ATMOSFER (Fase 5). JavaScript murni: tidak mengenal Three.js atau DOM.
// Dimuat sebelum physics engine, yang memanggil enter() saat benda kecil melewati
// batas atmosfer planet.
//
// Perjalanan di atmosfer hanya belasan detik sampai beberapa menit, sedangkan satu
// dt engine 8,8 jam, jadi lintasannya dihitung tuntas di sini, dalam kerangka
// planet dan satuan SI, lalu hasil akhirnya dikembalikan ke engine.
//   gravitasi  Newton tanpa softening
//   drag       dv/dt = -Cd rho A u^2 / (2 m), u = laju terhadap udara yang ikut berputar
//   ablasi     dm/dt = -A min(Ch rho u^3 / 2, sigma T^4) / Q
//   pecah      bila rho u^2 > kekuatan bahan, benda melebar (model pancake):
//              d2L/dt2 = Cd rho u^2 / (rho_benda L), Cd naik dari 1 (bola) ke 2 (cakram)
// Acuan: Chyba, Thomas & Zahnle (1993); Collins dkk. (2005, 2017).
// ============================================================
const Atmosphere = (() => {
  const G = 4 * Math.PI ** 2, G_SI = 6.6743e-11, M_KG = 1.98841e30, AU_M = 149597870700, YEAR_S = 31557600;
  const MS = AU_M / YEAR_S;              // 1 AU/tahun dalam m/detik
  const SMALL = 5e4 / AU_M;              // "objek kecil": radius sampai 50 km
  // Benda besar (50 sampai 1000 km) lebih lebar dari atmosfernya: udara hampir tidak menahannya,
  // jadi hanya kilat dan jalurnya yang dihitung di sini, sedangkan tabrakannya dihitung penuh.
  const LARGE = 1e6 / AU_M;
  const EDGE = 2e-8;                     // batas atmosfer: kerapatan 2e-8 kg/m^3 (Bumi: ~120 km)
  const CH = .1, HOTTEST = 5.67e-8 * 25000 ** 4;   // koefisien panas; batas radiasi gas kejut 25.000 K
  const BURST = 6;                       // benda habis tersebar setelah melebar 6x
  const TNT = 4.184e12;                  // J per kiloton TNT
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // Bahan ditebak dari kerapatan benda. strength (Pa), Q = panas ablasi (J/kg).
  const MATTER = {
    ice: { name: 'es', density: 1000, strength: 1e5, Q: 2.5e6 },
    stone: { name: 'batu', density: 3300, strength: 2e6, Q: 8e6 },
    iron: { name: 'besi', density: 7800, strength: 5e7, Q: 8e6 }
  };
  const matterOf = rho => rho < 2000 ? MATTER.ice : rho < 5500 ? MATTER.stone : MATTER.iron;

  // Profil = [[ketinggian km, kerapatan kg/m^3], ...]; di antaranya, di bawahnya, dan
  // di atasnya eksponensial. Planet raksasa: ketinggian 0 = tekanan 1 bar, tanpa tanah.
  const ready = new WeakMap();
  function profile(air) {
    let p = ready.get(air);
    if (p) return p;
    const z = air.profile.map(x => x[0] * 1000), ln = air.profile.map(x => Math.log(x[1])), n = z.length;
    const H = z.slice(1).map((x, i) => (x - z[i]) / (ln[i] - ln[i + 1]));   // tinggi skala tiap lapis, m
    const density = h => {
      let i = 0;
      while (i < n - 2 && h > z[i + 1]) i++;
      return Math.exp(ln[i] - (h - z[i]) / H[i]);
    };
    const scale = h => { let i = 0; while (i < n - 2 && h > z[i + 1]) i++; return H[i]; };
    p = { density, scale, top: z[n - 1] + H[n - 2] * (ln[n - 1] - Math.log(EDGE)) };
    ready.set(air, p);
    return p;
  }
  const top = b => b.air ? profile(b.air).top / AU_M : 0;     // tebal sampai batas atmosfer, AU
  const enters = (small, planet) => !!planet.air && small.radius <= LARGE && small.radius < planet.radius / 2 && !small.host;

  // Lintasan dari batas atmosfer. dir = arah dari pusat planet, vel = kecepatan
  // terhadap pusat planet (m/s). Hasil (`fate`):
  //   burn    habis terkikis            burst  tersebar di udara
  //   ground  menghantam permukaan      fall   jatuh perlahan sebagai meteorit
  //   skip    keluar lagi ke antariksa dengan sisa massa dan kecepatan
  // `leaves(u)` memberi tahu apakah laju keluar cukup untuk lepas; bila tidak, benda
  // tertangkap dan masuk lagi. Di luar atmosfer orbitnya Kepler, jadi titik masuk
  // berikutnya didapat dengan mencerminkan kecepatan radial, tanpa integrasi.
  function fly({ mass, radius, air, spin = [0, 0, 0] }, body, dir, vel, leaves = () => true) {
    const P = profile(air), R = radius * AU_M, gm = G_SI * mass * M_KG, w = spin.map(x => x / YEAR_S), edge = R + P.top;
    const m0 = body.mass * M_KG, r0 = body.radius * AU_M, rho = m0 / (4 / 3 * Math.PI * r0 ** 3), stuff = matterOf(rho);
    let r = dir.map(x => x * edge), v = [...vel], m = m0, wide = 1, rate = 0, broke = null, t = 0, passes = 1, path = [], fate = '', peak = { power: 0, alt: 0 }, load = 0, shed = 0;
    const base = () => r0 * Math.cbrt(m / m0);
    const speed0 = Math.hypot(...v), angle = Math.asin(Math.min(1, Math.max(0, -dot(dir, vel) / speed0)));

    // Setengah langkah drag, diselesaikan persis untuk kerapatan tetap: u -> u / (1 + k u h).
    const drag = (h, air) => {
      const wind = cross(w, r), u = v.map((x, k) => x - wind[k]), U = Math.hypot(...u);
      const k = .5 * (1 + Math.min(1, wide - 1)) * air * Math.PI * (wide * base()) ** 2 / m, f = 1 / (1 + k * U * h);
      for (let a = 0; a < 3; a++) v[a] = wind[a] + u[a] * f;
      return .5 * m * U * U * (1 - f * f);                                   // energi yang hilang, J
    };
    const kick = h => { const f = -gm / Math.hypot(...r) ** 3 * h; for (let a = 0; a < 3; a++) v[a] += f * r[a]; };

    for (let n = 0; !fate; n++) {
      const d = Math.hypot(...r), alt = d - R, air0 = P.density(alt), U = Math.hypot(...v), up = Math.abs(dot(r, v)) / d;
      const size = base(), k = Math.PI * (wide * size) ** 2 * air0 / m;
      // Langkah: paling jauh 2 km, 5% tinggi skala secara vertikal, 3% perubahan laju
      // karena drag, dan 5% waktu melebar. Batas bawahnya mencegah langkah tak berujung.
      let h = Math.min(2000 / U, .05 * P.scale(alt) / Math.max(up, .02 * U));
      h = Math.min(h, Math.max(.03 / (k * U), 1e-3 * P.scale(alt) / U));
      if (broke) h = Math.min(h, Math.max(1e-4, .05 * wide * size / Math.sqrt(air0 / rho) / U));

      // Verlet dengan drag terpisah simetris: kick, drag, geser, drag, kick.
      kick(h / 2);
      let lost = drag(h / 2, air0);
      for (let a = 0; a < 3; a++) r[a] += v[a] * h;
      const D = Math.hypot(...r), alt1 = D - R, air1 = P.density(alt1);
      lost += drag(h / 2, air1);
      kick(h / 2);
      t += h;

      const wind = cross(w, r), u = Math.hypot(...v.map((x, a) => x - wind[a])), mid = Math.sqrt(air0 * air1), press = mid * u * u;
      load = Math.max(load, press);
      if (!broke && press > stuff.strength) broke = { alt: alt1, speed: u };
      if (broke) { rate += (1 + Math.min(1, wide - 1)) * press / (2 * rho * wide * size * size) * h; wide += rate * h; }
      const flux = Math.min(.5 * CH * mid * u ** 3, HOTTEST), eaten = Math.min(m, Math.PI * (wide * size) ** 2 * flux / stuff.Q * h);
      m -= eaten;
      lost += .5 * eaten * u * u;
      shed += lost;
      const power = lost / h;
      if (power > peak.power) peak = { power, alt: alt1, speed: u };
      path.push([t, r[0] / D, r[1] / D, r[2] / D, alt1, u, power, wide, m / m0]);

      if (alt1 <= 0 && !air.gas) fate = u > 1000 ? 'ground' : 'fall';
      else if (m <= 1e-4 * m0) fate = 'burn';
      else if (wide >= BURST) fate = 'burst';
      else if (u < 60 && air.gas || n > 60000) fate = 'fall';
      else if (D >= edge && dot(r, v) > 0) {
        const away = Math.hypot(...v);
        if (leaves(away)) { fate = 'skip'; break; }
        // Tertangkap: loncati busur Kepler di luar atmosfer.
        const a = 1 / (2 / D - away * away / gm), L = cross(r, v), hh = dot(L, L), e = Math.sqrt(Math.max(0, 1 - hh / (gm * a)));
        const E = Math.acos(Math.max(-1, Math.min(1, (1 - D / a) / e))), wait = 2 * (Math.PI - (E - e * Math.sin(E))) * Math.sqrt(a ** 3 / gm);
        const true1 = Math.acos(Math.max(-1, Math.min(1, (hh / gm / D - 1) / e))), turn = 2 * (Math.PI - true1);
        const rn = r.map(x => x / D), axis = L.map(x => x / Math.sqrt(hh)), side = cross(axis, rn), vr = dot(v, rn), vt = dot(v, side);
        const rr = rn.map((x, i) => x * Math.cos(turn) + side[i] * Math.sin(turn)), ss = cross(axis, rr);
        r = rr.map(x => x * edge); v = rr.map((x, i) => -vr * x + vt * ss[i]);
        t += wait; path = []; passes++;
        if (passes > 400) fate = 'fall';
      }
    }
    if (fate === 'fall' && !air.gas) for (const p of path) p[4] = Math.max(0, p[4]);
    const D = Math.hypot(...r);
    // seconds = lama perjalanan (termasuk orbit di antaranya); energy = J yang dilepas di udara;
    // benda yang tersebar melepas sisa energinya di tempat itu juga
    return { fate, gas: !!air.gas, passes, seconds: t, path, matter: stuff, speed: speed0, angle, broke, peak, load,
      mass: m / M_KG, left: m / m0, radius: base() / AU_M, dir: r.map(x => x / D), vel: v, end: Math.hypot(...v),
      energy: shed + (fate === 'burst' ? .5 * m * dot(v, v) : 0), top: P.top, R };
  }

  // Dipanggil engine. touch = r_kecil - r_planet saat bersentuhan dan vel = kecepatan
  // relatifnya (AU/tahun). Arah dan sudutnya dipakai apa adanya. Lajunya dihitung ulang
  // di batas atmosfer sebenarnya, karena softening dan batas "Ukuran gambar" membuat
  // benda bersentuhan sebelum gravitasi selesai mempercepatnya:
  //   U^2 = v^2 - 2GM/sqrt(d^2 + eps^2) + 2GM/(R + tebal atmosfer)
  function enter(planet, body, touch, vel, eps2) {
    const M = planet.mass, d = Math.hypot(...touch), v = Math.hypot(...vel), r = planet.radius + top(planet);
    const far = 2 * G * M / Math.sqrt(d * d + eps2), near = 2 * G * M / r;
    const U = Math.sqrt(Math.max(0, v * v - far) + near), out = fly(planet, body, touch.map(x => x / d), vel.map(x => x / v * U * MS), u => (u / MS) ** 2 > near - far);
    out.big = body.radius > SMALL;
    // Benda besar yang lolos di atas titik pusatnya tetap menyerempet tanah dengan badannya.
    if (out.big && out.fate === 'skip') out.scrape = out.path.some(p => p[4] < body.radius * AU_M);
    if (out.fate === 'skip') {           // kembali ke laju di titik sentuh
      const back = Math.sqrt((out.end / MS) ** 2 - near + far);
      out.leave = out.vel.map(x => x / out.end * back);
    }
    out.vel = out.vel.map(x => x / MS);
    return out;
  }

  return { SMALL, LARGE, MATTER, TNT, MS, AU_M, M_KG, profile, top, enters, enter, fly, matterOf };
})();
