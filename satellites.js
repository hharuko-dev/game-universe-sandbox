// ============================================================
// SATELIT ALAMI. JavaScript murni: tidak mengenal Three.js atau DOM.
// Dimuat sebelum physics engine. Satuan: AU, massa Matahari, tahun Julian.
//
// Satelit adalah benda N-body biasa: ia ditarik dan menarik semua benda lain. Berkas ini
// hanya mengubah elemen orbitnya menjadi posisi dan kecepatan awal, dan menelusuri mundur
// orbitnya di antara dua langkah untuk gambar. Gayanya dihitung physics.js.
// ============================================================
const Satellites = (() => {
  const G = 4 * Math.PI ** 2, RAD = Math.PI / 180, TILT = 84381.448 / 3600 * RAD;
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const ecliptic = v => [v[0], v[1] * Math.cos(TILT) + v[2] * Math.sin(TILT), v[2] * Math.cos(TILT) - v[1] * Math.sin(TILT)];
  // Arah kutub (asensio rekta, deklinasi) di ekuator J2000 menjadi vektor ekliptika.
  const poleVector = ([ra, dec]) => ecliptic([Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.cos(dec * RAD) * Math.sin(ra * RAD), Math.sin(dec * RAD)]);

  // Tambahkan satelit `s` (elemen orbit terhadap planetnya) ke daftar benda. Posisi planet di
  // data berlaku untuk pusat massa sistemnya, jadi planetnya digeser sedikit ke arah berlawanan.
  function attach(placed, s, make) {
    const host = placed.get(s.satelliteOf), o = s.orbit;
    if (!host) return;
    const mu = G * (host.mass + s.massSolar), k = make(mu, o.aAu, o.e, o.incDeg * RAD, o.nodeDeg * RAD, o.periDeg * RAD, o.meanAnomalyDeg * RAD);
    const p = poleVector(o.poleRaDec), z = ecliptic([0, 0, 1]), x = cross(z, p), X = x.map(c => c / Math.hypot(...x)), Y = cross(p, X);
    const turn = v => [0, 1, 2].map(i => X[i] * v[0] + Y[i] * v[1] + p[i] * v[2]);
    const pos = turn(k.positionAu), vel = turn(k.velocityAuPerYr), h = cross(pos, vel), H = Math.hypot(...h), part = s.massSolar / (host.mass + s.massSolar);
    placed.set(s.id, { id: s.id, name: s.name, host: host.id, mass: s.massSolar, radius: s.radiusAu, cohesion: 1e6,
      spin: h.map(c => c / H * Math.sqrt(mu / o.aAu ** 3)),        // satu sisi selalu menghadap planet
      pos: pos.map((c, i) => c + host.pos[i]), vel: vel.map((c, i) => c + host.vel[i]) });
    for (const b of placed.values()) if (b === host || b.host === host.id) for (let i = 0; i < 3; i++) { b.pos[i] -= part * pos[i]; b.vel[i] -= part * vel[i]; }
  }

  // Posisi relatif satelit `ago` tahun (<= 0) dari sekarang, atau null bila tidak terikat.
  const seen = new WeakMap();
  function back(b, pos, vel, mu, ago, step) {
    let s = seen.get(b);
    if (!s || s.step !== step || s.x !== pos[0] || s.v !== vel[0]) seen.set(b, s = { step, x: pos[0], v: vel[0], o: Belt.ellipse(mu, pos, vel) });
    const { o } = s;
    if (!o) return null;
    const m = o.E - o.e * Math.sin(o.E) + o.rate * ago;
    let E = m;
    for (let n = 0; n < 8; n++) E -= (E - o.e * Math.sin(E) - m) / (1 - o.e * Math.cos(E));
    return [0, 1, 2].map(k => o.A[k] * (Math.cos(E) - o.e) + o.B[k] * Math.sin(E));
  }
  return { attach, back, poleVector };
})();
