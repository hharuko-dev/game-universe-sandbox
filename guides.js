// ============================================================
// PANDUAN INTERAKTIF. Tiap langkah menunjuk satu kontrol (`at`, selektor CSS) dan selesai
// sendiri begitu `done` benar. `s` = keadaan aplikasi sekarang, `a` = saat langkahnya dimulai.
// ============================================================
export const GUIDES = [
  { id: 'mulai', name: 'Mulai dari sini', steps: [
    { text: 'Tarik layar untuk memutar kamera, lalu gulir atau cubit untuk mendekat.', done: (s, a) => s.turned(a) > .25 },
    { text: 'Klik sebuah planet untuk mendatanginya.', done: s => !!s.focus },
    { text: 'Percepat waktunya dengan slider ini.', at: '#scale', done: (s, a) => s.rate > 1.3 * a.rate },
    { text: 'Jeda dengan tombol ini atau Spasi.', at: '#play', done: (s, a) => s.playing !== a.playing },
    { text: 'Kembali ke seluruh sistem.', at: '#back', done: s => !s.focus }] },
  { id: 'lempar', name: 'Lempar bintang ke Tata Surya', steps: [
    { text: 'Buka laci Tambah.', at: '#spawn', done: s => s.sheet === 'add' },
    { text: 'Pilih kategori Bintang, lalu pilih satu bintang.', at: '#cats', done: s => !!s.spawning },
    { text: 'Tekan di layar, tarik ke arah Matahari, lepas.', done: (s, a) => s.spawned > a.spawned },
    { text: 'Jalankan waktunya dan lihat orbit planet berantakan.', at: '#play', done: (s, a) => s.playing && s.now > a.now + .15 },
    { text: 'Undo mengembalikan semuanya.', at: '#a-undo', done: (s, a) => s.undone > a.undone }] },
  { id: 'ledak', name: 'Ledakkan planet', steps: [
    { text: 'Buka Tools.', at: '[data-sheet=tools]', done: s => s.sheet === 'tools' },
    { text: 'Pilih Ledakkan.', at: '[data-tool=blast]', done: s => s.tool === 'blast' },
    { text: 'Klik sebuah planet. Pecahannya terbang membawa seluruh massa planet itu.', done: (s, a) => s.blasts > a.blasts },
    { text: 'Undo bila menyesal.', at: '#a-undo', done: (s, a) => s.undone > a.undone }] },
  { id: 'cincin', name: 'Beri Bumi cincin', steps: [
    { text: 'Cari Bumi di sini, lalu klik namanya.', at: '[data-sheet=find]', done: s => s.selected === 'earth' },
    { text: 'Buka Tools.', at: '[data-sheet=tools]', done: s => s.sheet === 'tools' },
    { text: 'Pilih Cincin.', at: '[data-tool=ring]', done: s => s.tool === 'ring' },
    { text: 'Atur ukurannya, lalu buat.', at: '#ring-make', done: (s, a) => s.rings > a.rings }] },
  { id: 'gravitasi', name: 'Ubah kuat gravitasi', steps: [
    { text: 'Buka Sim.', at: '[data-sheet=sim]', done: s => s.sheet === 'sim' },
    { text: 'Geser Gravitasi ke 0. Planet kini melaju lurus.', at: '#gain', done: s => s.gain < .05 },
    { text: 'Biarkan beberapa bulan berlalu.', at: '#play', done: (s, a) => s.now > a.now + .2 },
    { text: 'Naikkan lagi ke 1. Orbit lamanya tidak kembali.', at: '#gain', done: s => s.gain > .9 }] },
  { id: 'beku', name: 'Bekukan Bumi', steps: [
    { text: 'Klik Bumi, atau cari di sini.', at: '[data-sheet=find]', done: s => s.selected === 'earth' },
    { text: 'Buka tab Iklim.', at: '#tab-climate', done: s => s.page === 'climate' },
    { text: 'Turunkan Rumah kaca sampai habis.', at: '#ghg', done: s => s.ghg !== undefined && s.ghg < .15 },
    { text: 'Tunggu esnya mencapai khatulistiwa.', done: s => s.ice > .85 },
    { text: 'Undo mencairkannya lagi.', at: '#a-undo', done: (s, a) => s.undone > a.undone }] },
  { id: 'bagan', name: 'Bandingkan semua benda', steps: [
    { text: 'Buka Bagan.', at: '#a-chart', done: s => !!s.chart },
    { text: 'Ganti ke Sebaran.', at: '[data-chart=scatter]', done: s => s.chart === 'scatter' },
    { text: 'Klik satu benda untuk mendatanginya.', done: s => !s.chart && !!s.focus }] }
];

// box = elemen kartunya; read() mengembalikan keadaan aplikasi.
export function createGuides({ box, read, calm }) {
  let guide = null, step = 0, base = null, lit = null, over = 0;
  const [title, count, text, skip, stop] = ['b', 'i', 'p', '[data-skip]', '[data-stop]'].map(q => box.querySelector(q));
  const light = el => { if (lit === el) return; lit?.classList.remove('spot'); lit = el; el?.classList.add('spot'); };
  function show() {
    const s = guide.steps[step];
    title.textContent = guide.name;
    count.textContent = s ? `${step + 1}/${guide.steps.length}` : '';
    text.textContent = s ? s.text : 'Selesai. Panduan lain ada di Menu.';
    skip.hidden = !s; stop.textContent = s ? 'Tutup' : 'Oke';
    base = read();
  }
  function start(id) { guide = GUIDES.find(g => g.id === id) ?? null; step = over = 0; box.hidden = !guide; light(null); if (guide) show(); }
  function next() { step++; light(null); show(); }
  skip.onclick = next;
  stop.onclick = () => start(null);
  return {
    start, get active() { return guide && { id: guide.id, step }; },
    tick() {
      const s = guide?.steps[step];
      if (!s) return;
      if (s.done(read(), base)) return next();
      const el = s.at && document.querySelector(s.at);
      light(el && !el.disabled && el.offsetParent !== null ? el : null);
    }
  };
}
