// ============================================================
// PETA 8K DAN ANGGARAN MEMORI GPU (Fase 9).
//
// Peta 8K tidak pernah diunggah sekaligus: big-worker.js mendekodenya, lalu satu jalur
// 2-4 MB dikirim ke GPU tiap frame, jadi gambar tidak tersendat.
//
// Semua texture yang dibuat didaftarkan di sini. LIMIT adalah batas untuk seluruh memori
// GPU (texture + target gambar + geometri). Angkanya dihitung dari ukuran tiap texture dan
// buffer, bukan dibaca dari driver, karena WebGL tidak menyediakannya; RESERVE menutup
// yang tidak terhitung.
// ============================================================
const MB = 2 ** 20;
export const LIMIT = 750 * MB, RESERVE = 70 * MB;

export function createBig({ THREE, renderer, anisotropy, extra }) {
  const held = new Map(), jobs = new Map(), queue = [], ready = [], size = new THREE.Vector2(), at = new THREE.Vector2();
  let worker, turn = 0, busy = null, booked = 0;
  const LAYERS = new Map([[THREE.RedFormat, 1], [THREE.RGFormat, 2], [THREE.RGBAFormat, 4]]);
  function hold(t, w = t.image.width, h = t.image.height) {
    held.set(t, w * h * (LAYERS.get(t.format) ?? 4) * (t.generateMipmaps ? 4 / 3 : 1));
    t.addEventListener('dispose', () => held.delete(t));
    return t;
  }
  function targets() {                 // layar: MSAA 4x warna + kedalaman, dua buffer tampil, bloom, lensa
    renderer.getDrawingBufferSize(size);
    return size.x * size.y * (4 * 8 + 8 + 5) + extra(size.x * size.y);
  }
  const textures = () => { let n = 0; for (const b of held.values()) n += b; return n; };
  const used = () => textures() + targets() + booked;
  const room = bytes => used() + bytes <= LIMIT - RESERVE;
  const book = bytes => { booked += bytes; let open = true; return () => { if (open) booked -= bytes; open = false; }; };

  // Hasil: texture, atau null bila dibatalkan (alive() = false). born() dipanggil saat memorinya dialokasikan.
  function load(file, channels, alive, born = () => {}) {
    return new Promise((ok, fail) => { queue.push({ id: ++turn, file, channels, alive, born, ok, fail }); next(); });
  }
  async function next() {
    if (busy || !queue.length) return;
    const job = busy = queue.shift(), stop = (how, x) => { busy = null; jobs.delete(job.id); if (how !== 'ok' || !x) job.map?.dispose(); job[how](x); next(); };
    job.stop = stop;
    if (!job.alive()) return stop('ok', null);
    try {
      const res = await fetch('maps/' + job.file);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (!job.alive()) return stop('ok', null);
      if (!worker) {
        worker = new Worker('big-worker.js');
        worker.onmessage = ({ data }) => ready.push(data);
        worker.onerror = e => { worker = null; ready.length = 0; busy?.stop('fail', new Error('pendekode 8K gagal: ' + e.message)); };
      }
      jobs.set(job.id, job);
      worker.postMessage({ id: job.id, blob, channels: job.channels });
    } catch (e) { stop('fail', new Error(`${job.file}: ${e.message}`)); }
  }
  // Tiap frame: unggah satu jalur.
  function pump() {
    while (ready.length) {
      const m = ready.shift(), job = jobs.get(m.id);
      if (!job) continue;
      if (m.error) { job.stop('fail', new Error(`${job.file}: ${m.error}`)); continue; }
      if (!job.alive()) { job.stop('ok', null); continue; }
      if (m.w) {
        const t = job.map = new THREE.DataTexture(null, m.w, m.h, job.channels === 1 ? THREE.RedFormat : THREE.RGFormat);
        t.source.dataReady = false;    // alokasi saja; isinya menyusul per jalur
        t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
        t.generateMipmaps = true; t.anisotropy = anisotropy; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true;
        renderer.initTexture(t);
        hold(t);
        job.born();                    // mulai sekarang terhitung lewat hold()
        continue;
      }
      const strip = new THREE.DataTexture(m.part, job.map.image.width, m.n, job.map.format);
      job.map.generateMipmaps = !!m.last;
      renderer.copyTextureToTexture(strip, job.map, null, at.set(0, m.y));
      strip.dispose();
      job.map.generateMipmaps = true;
      if (m.last) job.stop('ok', job.map);
      return;
    }
  }
  const drop = () => { for (const j of [...jobs.values()]) j.stop('ok', null); ready.length = 0; };
  return { hold, load, pump, room, book, used, textures, targets, drop, get idle() { return !busy && !queue.length; } };
}
