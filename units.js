// ============================================================
// SATUAN TAMPILAN. Hanya mengubah angka menjadi teks dan sebaliknya.
// Engine selalu bekerja dalam AU, massa Matahari, dan tahun Julian.
// ============================================================
const Units = (() => {
  const AU_KM = 149597870.7, LD_KM = 384400, EARTH_KM = 6371, YEAR_S = 31557600;
  // per = banyaknya satuan itu dalam 1 AU; speed = pengali dari AU/tahun
  const length = (name, symbol, km, speedSymbol, seconds) =>
    ({ name, symbol, per: AU_KM / km, speed: { symbol: speedSymbol, per: AU_KM / km / (YEAR_S / seconds) } });
  const LENGTHS = {
    au: length('Satuan astronomi (AU)', 'AU', AU_KM, 'AU/tahun', YEAR_S),
    km: length('Kilometer (km)', 'km', 1, 'km/s', 1),
    m: length('Meter (m)', 'm', 1e-3, 'm/s', 1),
    cm: length('Sentimeter (cm)', 'cm', 1e-5, 'cm/s', 1),
    ld: length('Jarak Bulan (LD)', 'LD', LD_KM, 'LD/hari', 86400),
    re: length('Radius Bumi (R⊕)', 'R⊕', EARTH_KM, 'R⊕/jam', 3600)
  };
  const MASSES = {
    sun: { name: 'Massa Matahari (M☉)', symbol: 'M☉', per: 1 },
    earth: { name: 'Massa Bumi (M⊕)', symbol: 'M⊕', per: 1 / 3.0034896e-6 },
    kg: { name: 'Kilogram (kg)', symbol: 'kg', per: 1.98841e30 }
  };
  const SUPER = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  const raise = k => String(k).replace(/[-\d]/g, c => SUPER[c] ?? '⁻');

  // Angka ringkas: `digits` angka penting, notasi ilmiah di luar 0,001 sampai 1 juta.
  // grouped = pemisah ribuan, hanya untuk teks yang tidak diketik.
  function number(x, digits = 4, grouped = true) {
    if (!x) return '0';
    const size = Math.abs(x);
    if (size >= 1e-3 && size < 999999.5) {
      const places = Math.min(12, Math.max(0, digits - 1 - Math.floor(Math.log10(size))));
      return x.toLocaleString('id-ID', { maximumFractionDigits: places, useGrouping: grouped });
    }
    const [m, k] = x.toExponential(digits - 1).split('e');
    return `${String(+m).replace('.', ',').replace('-', '−')} × 10${raise(+k)}`;
  }
  // Kilometer sehari-hari: 149,6 juta km. Satuan lain memakai notasi ilmiah.
  function distance(au, unit, digits = 4) {
    const u = LENGTHS[unit], x = au * u.per;
    if (unit === 'km' && Math.abs(x) >= 999999.5) {
      const big = Math.abs(x) >= 999.95e6;
      return `${number(x / (big ? 1e9 : 1e6), digits)} ${big ? 'miliar' : 'juta'} km`;
    }
    return `${number(x, digits)} ${u.symbol}`;
  }
  const speed = (v, unit, digits = 4) => `${number(v * LENGTHS[unit].speed.per, digits)} ${LENGTHS[unit].speed.symbol}`;

  const mass = (m, unit, digits = 4) => `${number(m * MASSES[unit].per, digits)} ${MASSES[unit].symbol}`;

  // Bentuk mudah diketik: "1,496 × 10¹³" menjadi "1,496e13", dan kebalikannya.
  const typed = t => t.replace(/\s*×\s*10([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)/, (_, k) => 'e' + [...k].map(c => c === '⁻' ? '-' : SUPER.indexOf(c)).join(''));
  function parse(text) {
    const t = typed(text.trim()).replace(/−/g, '-').replace(/\s/g, '').replace(',', '.');
    return /\d/.test(t) ? Number(t) : NaN;
  }
  return { LENGTHS, MASSES, number, distance, speed, mass, typed, parse };
})();
