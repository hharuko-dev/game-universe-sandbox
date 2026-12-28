// ============================================================
// RUANG-WAKTU. JavaScript murni: tidak mengenal Three.js atau DOM.
// Hanya membaca benda di physics engine; orbit tetap Newton dan tidak berubah.
//
// Laju jam di permukaan benda i dibanding jam yang jauh dari semua massa, orde
// pertama (medan lemah), dengan c = 63.241 AU/tahun:
//   laju = sqrt(1 - 2 U / c^2 - v^2 / c^2)
//   U = G m_i / R_i + jumlah G m_j / r_ij        (positif)
// Untuk benda sendirian yang diam, rumus ini sama dengan Schwarzschild yang eksak,
// jadi tepat di horizon lubang hitam lajunya nol.
// Cahaya yang naik dari sana kehilangan energi dengan faktor yang sama:
//   1 + z = 1 / laju
// ============================================================
const Relativity = (() => {
  const G = 4 * Math.PI ** 2, C = 63241.077, C2 = C * C, YEAR_S = 31557600;

  function rate(sim, i) {
    const { bodies, pos, vel } = sim, b = bodies[i];
    let U = G * b.mass / b.radius;
    for (let j = 0; j < bodies.length; j++) if (j !== i) U += G * bodies[j].mass / Math.max(bodies[j].radius, sim.distance(i, j));
    const v2 = vel[3 * i] ** 2 + vel[3 * i + 1] ** 2 + vel[3 * i + 2] ** 2;
    return Math.sqrt(Math.max(0, 1 - (2 * U + v2) / C2));
  }
  const redshift = k => k > 0 ? 1 / k - 1 : Infinity;
  // Detik yang tertinggal tiap tahun.
  const lost = k => (1 - k) * YEAR_S;
  // Perubahan warna cahaya untuk faktor g = laju di sumber / laju di pengamat.
  const tint = g => [g ** 1.5, g ** 3, g ** 4.5];

  return { rate, redshift, lost, tint, C };
})();
