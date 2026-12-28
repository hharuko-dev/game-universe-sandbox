// ============================================================
// KOMPOSISI (Fase 6). JavaScript murni: tidak mengenal Three.js atau DOM.
// Komposisi = pecahan massa { H, He, Fe, Si, H2O } yang berjumlah 1 (Si = silikat).
// Objeknya selalu diganti, tidak pernah diubah isinya.
//
// Menukar bahan tidak mengubah massa, jadi gravitasi dan orbit tetap. Yang berubah
// radiusnya. Radius dicari dari kesetimbangan hidrostatik benda berlapis (besi di
// pusat, lalu silikat, air, dan selubung H/He di luar):
//   dr/dm = 1 / (4 pi r^2 rho)      dP/dm = -G m / (4 pi r^4)
// dengan persamaan keadaan dingin:
//   padat    rho = rho0 + c P^n                    Seager dkk. (2007), tabel 3
//   H dan He rho = sqrt(P / K), volume dijumlahkan; K disetel supaya campuran
//            surya bermassa Jupiter mendapat radius Jupiter, He dianggap 2,7x lebih
//            rapat daripada H pada tekanan yang sama
// Benda nyata tidak persis mengikuti model, jadi yang dipakai hanya perbandingannya:
//   R_baru = R_sekarang x model(komposisi baru) / model(komposisi lama)
// ============================================================
const Matter = (() => {
  const G = 6.6743e-11, M_KG = 1.98841e30, AU_M = 149597870700;
  const KEYS = ['H', 'He', 'Fe', 'Si', 'H2O'];
  const NAMES = { H: 'Hidrogen', He: 'Helium', Fe: 'Besi', Si: 'Silikat', H2O: 'Air (H₂O)' };
  const SOLID = { Fe: [8300, .00349, .528], Si: [4100, .00161, .541], H2O: [1460, .00311, .513] };
  const K_H = 2.9e5, HE = 2.7;
  const pure = k => Object.fromEntries(KEYS.map(x => [x, +(x === k)]));

  function normal(c) {
    const v = KEYS.map(k => Math.max(0, +c[k] || 0)), sum = v.reduce((a, x) => a + x, 0);
    if (!(sum > 0) || !Number.isFinite(sum)) throw new RangeError('Komposisi kosong');
    return Object.fromEntries(KEYS.map((k, i) => [k, v[i] / sum]));
  }

  // Pindahkan `amount` (pecahan massa benda) dari satu bahan ke bahan lain.
  // Yang dipindahkan paling banyak sebanyak yang ada.
  function swap(c, from, to, amount) {
    const moved = from === to ? 0 : Math.min(Math.max(0, amount), c[from]);
    return { matter: { ...c, [from]: moved === c[from] ? 0 : c[from] - moved, [to]: c[to] + moved }, moved };
  }
  // Campuran dua benda; w = bagian massa benda kedua.
  const blend = (a, b, w) => normal(Object.fromEntries(KEYS.map(k => [k, a[k] * (1 - w) + b[k] * w])));

  // Radius model (m) untuk massa kg. Kulit dibagi menurut massa, makin tipis ke luar.
  const SHELLS = 40;
  function radius(c, kg) {
    const gas = c.H + c.He, X = gas ? c.H / gas : 0, K = K_H * (X + (1 - X) / HE) ** 2;
    const shells = [];                 // [massa kulit, rapat(P)] dari pusat ke luar
    for (const k of ['Fe', 'Si', 'H2O']) if (c[k] > 0) {
      const [r0, a, n] = SOLID[k];
      for (let i = 0; i < SHELLS; i++) shells.push([c[k] * kg / SHELLS, P => r0 + a * P ** n]);
    }
    if (gas > 0) for (let i = 0, left = 1; i < 3 * SHELLS; i++) {   // kulit terluar 1e-6 dari selubung
      const cut = i === 3 * SHELLS - 1 ? left : left * (1 - 1e-6 ** (1 / (3 * SHELLS)));
      left -= cut;
      shells.push([gas * kg * cut, P => Math.sqrt(P / K)]);
    }
    const n = shells.length, rho = new Float64Array(n).fill(5000), r = new Float64Array(n), mid = new Float64Array(n);
    let last = 0;
    for (let turn = 0; turn < 400; turn++) {
      let v = 0;
      for (let i = 0; i < n; i++) {
        const dv = shells[i][0] / rho[i] * 3 / (4 * Math.PI);
        mid[i] = Math.cbrt(v + dv / 2); v += dv; r[i] = Math.cbrt(v);
      }
      if (Math.abs(r[n - 1] / last - 1) < 1e-7) break;
      last = r[n - 1];
      let P = 0, m = kg;               // dari permukaan ke pusat
      for (let i = n; i--;) {
        const half = shells[i][0] / 2, g = x => G * x / (4 * Math.PI * mid[i] ** 4) * half;
        m -= half; P += g(m);
        rho[i] = Math.sqrt(rho[i] * shells[i][1](P));           // rata-rata geometris: meredam iterasi
        P += g(m); m -= half;
      }
    }
    return r[n - 1];
  }
  const ratio = (old, next, mass) => radius(next, mass * M_KG) / radius(old, mass * M_KG);

  // Tebakan untuk benda tanpa data: komposisi dengan radius model yang cocok, di
  // sepanjang jalur besi, silikat, air, lalu selubung H/He yang makin tebal.
  // 0,96 = radius model Bumi dibagi radius aslinya, supaya planet mirip Bumi ditebak mirip Bumi.
  const PATH = [pure('Fe'), pure('Si'), { H: 0, He: 0, Fe: .1, Si: .4, H2O: .5 }, { H: .72, He: .27, Fe: .001, Si: .003, H2O: .006 }];
  const SUN = { H: .7346, He: .2485, Fe: .0018, Si: .0035, H2O: .0116 };
  function guess(mass, au) {
    if (mass >= .0124) return SUN;     // bintang
    const goal = au * AU_M * .96, kg = mass * M_KG, at = t => blend(PATH[Math.floor(t)], PATH[Math.min(3, Math.floor(t) + 1)], t % 1);
    if (radius(PATH[0], kg) >= goal) return PATH[0];
    if (radius(PATH[3], kg) <= goal) return PATH[3];
    let a = 0, b = 3;
    for (let n = 0; n < 24; n++) { const m = (a + b) / 2; if (radius(at(m), kg) < goal) a = m; else b = m; }
    return normal(at(a));
  }
  const density = (mass, au) => mass * M_KG / (4 / 3 * Math.PI * (au * AU_M) ** 3);

  return { KEYS, NAMES, SUN, normal, swap, blend, radius, ratio, guess, density, M_KG, AU_M };
})();
