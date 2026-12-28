// ============================================================
// ZONA LAYAK HUNI. JavaScript murni: tidak mengenal Three.js atau DOM, dan tidak
// memengaruhi engine. Batas konservatif Kopparapu dkk. (2014) untuk planet seukuran
// Bumi: tepi dalam = runaway greenhouse, tepi luar = maximum greenhouse.
//   S(T) = S0 + a t + b t^2 + c t^3 + d t^4,  t = T - 5780 K,  jarak = sqrt(L / S) AU
// Berlaku untuk suhu bintang 2600-7200 K; di luar itu dipakai suhu batasnya.
// ============================================================
const Zone = (() => {
  const INNER = [1.107, 1.332e-4, 1.58e-8, -8.308e-12, -1.931e-15];
  const OUTER = [.356, 6.171e-5, 1.698e-9, -3.198e-12, -5.575e-16];
  function edges(L, T) {
    const t = Math.min(7200, Math.max(2600, T)) - 5780, at = k => Math.sqrt(L / k.reduceRight((s, x) => s * t + x, 0));
    return [at(INNER), at(OUTER)];     // AU
  }
  return { edges };
})();
