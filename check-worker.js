// Web Worker: menguji kestabilan tata surya acak dengan engine yang sama seperti halaman.
// Pesan masuk { bodies, reach, years, ms }; balasan hasil Planetary.check().
importScripts('impacts.js', 'atmosphere.js', 'laser.js', 'compact.js', 'belt.js', 'satellites.js', 'matter.js', 'climate.js', 'stellar.js', 'zone.js', 'physics.js', 'tree.js', 'planetary.js');
onmessage = ({ data }) => {
  try { postMessage(Planetary.check(data, data.years, Date.now() + data.ms)); } catch (e) { postMessage({ ok: false, error: String(e?.message ?? e), broken: true }); }
};
