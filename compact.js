// ============================================================
// OBJEK KOMPAK (Fase 5): lubang hitam dan pulsar. JavaScript murni: tidak mengenal
// Three.js atau DOM. Dimuat sebelum physics engine.
// Satuan masuk dan keluar: AU, massa Matahari, tahun Julian, kecuali disebut lain.
//
// Gravitasinya tetap Newton dengan softening engine. Itu cukup teliti karena
// jarak antarbenda di sini jutaan kali radius horizon. Yang berbeda hanya:
//   ukuran    r_s = 2GM/c^2 (2,95 km per massa Matahari), bukan kerapatan tetap
//   tabrakan  benda tercabik di radius tidal R (M/m)^(1/3), lalu ditelan
//   batas     bintang neutron di atas 2,2 massa Matahari runtuh jadi lubang hitam
//   putaran   pulsar melambat oleh radiasi dipol magnet: P dP/dt = (B / 3,2e19)^2
// body.compact = { type: 'hole', disk, axis } atau { type: 'pulsar', B, tilt }.
// Objek ini selalu diganti, tidak pernah diubah isinya, jadi aman dipakai salinan.
// ============================================================
const Compact = (() => {
  const G = 4 * Math.PI ** 2, AU_KM = 149597870.7, YEAR_S = 31557600, C = 299792.458;   // km/detik
  const RS_KM = 2.95325;               // 2 G Msun / c^2
  const NEUTRON_KM = 12;
  const TOV = 2.2, LEAST = .1;         // massa bintang neutron, Msun
  const FEED = 1e-9;                   // mangsa lebih ringan tidak membentuk piringan yang tampak
  const DIPOLE = 3.2e19;               // B = 3,2e19 sqrt(P dP/dt) gauss (R = 10 km, I = 1e45 g cm^2)
  const INERTIA = 1e38;                // kg m^2, untuk daya perlambatan
  const EMIT_KM = 300;                 // ketinggian pancaran radio
  const isHole = b => b.compact?.type === 'hole', isPulsar = b => b.compact?.type === 'pulsar';
  const horizonKm = mass => RS_KM * mass;
  const radius = (type, mass) => (type === 'hole' ? horizonKm(mass) : NEUTRON_KM) / AU_KM;
  const unitOf = v => { const d = Math.hypot(...v); return d > 0 ? v.map(x => x / d) : [0, 0, 1]; };

  const periodOf = b => { const w = Math.hypot(...b.spin); return w ? 2 * Math.PI / w * YEAR_S : Infinity; };   // detik
  const spinOf = (seconds, axis = [0, 0, 1]) => axis.map(x => x * 2 * Math.PI * YEAR_S / seconds);

  // Lengkapi data mentah: radius selalu mengikuti jenis dan massanya.
  function make(raw, mass) {
    if (raw.type !== 'hole' && raw.type !== 'pulsar') throw new Error(`Jenis objek kompak "${raw.type}" tidak dikenal`);
    if (raw.type === 'pulsar' && !(mass >= LEAST && mass <= TOV)) throw new Error(`Massa pulsar harus ${LEAST} sampai ${TOV}`);
    return raw.type === 'hole' ? { type: 'hole', disk: !!raw.disk, axis: unitOf(raw.axis ?? [0, 0, 1]) } : { type: 'pulsar', B: raw.B ?? 1e12, tilt: raw.tilt ?? 45 };
  }
  // Samakan radius dengan massanya. Mengembalikan true bila bintang neutron runtuh.
  function refit(b) {
    const falls = isPulsar(b) && b.mass > TOV;
    if (falls) { b.compact = { type: 'hole', disk: false, axis: unitOf(b.spin) }; b.spin = [0, 0, 0]; }
    b.radius = radius(b.compact.type, b.mass);
    return falls;
  }

  // Jarak pusat saat benda tercabik gaya pasang surut objek kompak; 0 bila bukan
  // pasangan seperti itu. Bintang seperti Matahari di dekat 10 Msun: 0,010 AU.
  function tearing(A, B) {
    if (!A.compact === !B.compact) return 0;
    const [c, b] = A.compact ? [A, B] : [B, A];
    return b.radius * Math.cbrt(c.mass / b.mass);
  }
  // Yang bertahan: lubang hitam, lalu bintang neutron, lalu yang lebih berat.
  const rank = b => isHole(b) ? 2 : isPulsar(b) ? 1 : 0;
  const wins = (A, B) => rank(A) - rank(B) || A.mass - B.mass;

  // A menelan B; massa A sudah dijumlahkan. turn = r x v relatif. Gas masuk lewat
  // piringan, jadi momentum sudut yang sampai ke permukaan bintang neutron paling
  // banyak m sqrt(G M R); sisanya terbawa keluar dan tidak dicatat.
  function feed(A, lost, turn) {
    const axis = Math.hypot(...turn) > 0 ? unitOf(turn) : null;
    const fed = !lost.compact && lost.mass >= FEED;
    if (isPulsar(A)) {
      const R = A.radius, L = Math.min(Math.hypot(...turn), Math.sqrt(G * A.mass * R)) * lost.mass, I = .4 * A.mass * R * R;
      if (axis) A.spin = A.spin.map((x, k) => x + axis[k] * L / I);
      const w = Math.hypot(...A.spin), top = .7 * Math.sqrt(G * A.mass / R ** 3);   // batas lepas massa
      if (w > top) A.spin = A.spin.map(x => x * top / w);
    }
    const falls = refit(A);
    if (isHole(A) && fed) A.compact = { type: 'hole', disk: true, axis: axis ?? A.compact.axis };
    return falls;
  }

  // Rem magnetik selama `years`: P^2 = P0^2 + 2 (B/3,2e19)^2 t.
  function age(b, years) {
    if (!isPulsar(b) || !(years > 0)) return;
    const P = periodOf(b);
    if (!Number.isFinite(P)) return;
    const k = P / Math.sqrt(P * P + 2 * (b.compact.B / DIPOLE) ** 2 * years * YEAR_S);
    b.spin = b.spin.map(x => x * k);
  }

  // Setengah sudut kerucut sinar (derajat): rho = sqrt(9 pi h / (2 P c)).
  const beamAngle = P => Math.min(90, Math.sqrt(9 * Math.PI * EMIT_KM / (2 * P * C)) * 180 / Math.PI);

  function describe(b) {
    if (isHole(b)) {
      const rs = horizonKm(b.mass);
      return { horizon: rs / AU_KM, shadow: 3 * Math.sqrt(3) / 2 * rs / AU_KM, isco: 3 * rs / AU_KM, turn: 2 * Math.PI * 6 ** 1.5 * rs / 2 / C };   // detik; P = 2 pi 6^1,5 GM/c^3
    }
    const P = periodOf(b), rate = (b.compact.B / DIPOLE) ** 2 / P;
    return { P, rate, power: 4 * Math.PI ** 2 * INERTIA * rate / P ** 3, age: P / (2 * rate) / YEAR_S, beam: beamAngle(P) };
  }

  // Pembelokan cahaya (radian) pada parameter dampak b, dalam satuan r_s, sampai
  // suku ketiga. Dipakai shader untuk b besar; di dekat lubang shader menelusuri
  // geodesik Schwarzschild secara numerik.
  const deflection = b => 2 / b + 15 * Math.PI / 16 / b ** 2 + 16 / 3 / b ** 3;

  return { isHole, isPulsar, make, radius, refit, tearing, wins, feed, age, periodOf, spinOf, beamAngle, describe, deflection, horizonKm, TOV, LEAST, AU_KM };
})();
