// ============================================================
// KONSEKUENSI. JavaScript murni: tidak mengenal Three.js atau DOM.
// Membandingkan keadaan tiap benda dengan keadaan acuannya, lalu melaporkan perubahan
// besar sekali saja. Setelah dilaporkan, keadaan baru menjadi acuan.
//
// Tiap item: { id, name, around, a, e, q, bound, touch, polar, sea, vapor, T, score, stress, rate }
//   around  benda yang dikelilingi; a, e, q = sumbu panjang, kelonjongan, titik terdekat
//   touch   jarak sentuh dengan pusatnya; polar, sea = rata-rata setahun, 0..1
// ============================================================
const Consequences = (() => {
  const RULES = [
    // [kunci, sedang terjadi?, teks, nada]
    ['fall', (x, m) => x.bound && x.q < x.touch && m.q > 1.2 * m.touch, x => `Akan jatuh ke ${x.around}`, 'bad'],
    ['free', (x, m) => !x.bound && m.bound, x => `Lepas dari ${x.around}`, 'bad'],
    ['orbit', (x, m) => x.bound && m.bound && x.around === m.around && (Math.abs(x.a / m.a - 1) > .1 || Math.abs(x.e - m.e) > .1), () => 'Orbit tidak stabil', 'bad'],
    ['spin', (x, m) => x.stress > .85 && m.stress <= .85, () => 'Rotasi nyaris pecah', 'bad'],
    ['lava', (x, m) => x.T > 1000 && m.T <= 1000, () => 'Permukaan jadi lava', 'bad'],
    ['boil', (x, m) => m.sea > .05 && (x.sea < m.sea - .1 || x.vapor > 5 && m.vapor <= 5) && x.T > 300, () => 'Lautan menguap', 'bad'],
    ['iceUp', (x, m) => x.polar > m.polar + .3, () => 'Es kutub naik', 'cold'],
    ['iceDown', (x, m) => x.polar < m.polar - .3, () => 'Es kutub mencair', 'warm'],
    ['snowball', (x, m) => x.ice > .95 && m.ice <= .95, () => 'Membeku seluruhnya', 'cold'],
    ['dead', (x, m) => x.score < 30 && m.score >= 60, () => 'Tidak layak huni lagi', 'bad'],
    ['alive', (x, m) => x.score >= 60 && m.score < 30, () => 'Kini layak huni', 'good'],
    ['slow', (x, m) => x.rate < .999 && m.rate >= .999, x => `Waktu melambat ${(100 * (1 - x.rate)).toFixed(1).replace('.', ',')}%`, 'cold']
  ];
  const PARTS = { fall: ['a', 'e', 'q', 'bound', 'touch', 'around'], free: ['a', 'e', 'q', 'bound', 'touch', 'around'], orbit: ['a', 'e', 'q', 'touch', 'around'], spin: ['stress'], lava: ['T'], boil: ['sea', 'vapor'],
    iceUp: ['polar'], iceDown: ['polar'], snowball: ['ice'], dead: ['score'], alive: ['score'], slow: ['rate'] };
  const REST = { stress: x => x < .7, T: x => x < 900, rate: x => x > .9995 };       // kembali tenang: boleh dilaporkan lagi

  // `memory` = Map id -> acuan, milik pemanggil.
  function check(list, memory) {
    const out = [], ids = new Set(list.map(x => x.id));
    for (const id of memory.keys()) if (!ids.has(id)) memory.delete(id);
    for (const x of list) {
      const m = memory.get(x.id);
      if (!m) {                        // benda baru dari pengguna: nasibnya dikatakan sejak awal
        memory.set(x.id, { ...x });
        if (x.fresh && x.around) for (const [key, on, text, tone] of RULES.slice(0, 2)) if (on(x, { bound: true, q: 1e9, touch: 1 })) out.push({ id: x.id, key, name: x.name, text: text(x), tone });
        continue;
      }
      for (const k in x) if (m[k] === undefined) m[k] = x[k];
      for (const [key, on, text, tone] of RULES) if (on(x, m)) { out.push({ id: x.id, key, name: x.name, text: text(x), tone }); for (const k of PARTS[key]) m[k] = x[k]; }
      if (x.around !== m.around || x.bound && !m.bound) for (const k of PARTS.free) m[k] = x[k];
      for (const k in REST) if (REST[k](x[k])) m[k] = x[k];
    }
    return out;
  }
  return { check };
})();
