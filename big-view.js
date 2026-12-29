// ============================================================
// PETA 4K DAN 8K, DAN ANGGARAN MEMORI GPU (Fase 9, 11).
//
// Peta besar tidak pernah didekode atau diunggah sekaligus di thread utama: big-worker.js
// mendekodenya, lalu paling banyak ~4 MB dikirim ke GPU tiap frame, jadi gambar tidak tersendat.
//
// Semua texture yang dibuat didaftarkan di sini. LIMIT adalah batas untuk seluruh memori
// GPU (texture + target gambar + geometri). Angkanya dihitung dari ukuran tiap texture dan
// buffer, bukan dibaca dari driver, karena WebGL tidak menyediakannya; RESERVE menutup
// yang tidak terhitung.
// ============================================================
const MB = 2 ** 20;
export const LIMIT = 750 * MB, RESERVE = 70 * MB;
const STRIP = 4 * MB, HANDS = Math.min(3, Math.max(1, (self.navigator?.hardwareConcurrency || 2) - 1));

export function createBig({ THREE, renderer, anisotropy, extra }) {
  const held = new Map(), jobs = new Map(), queue = [], ready = [], size = new THREE.Vector2();
  const busy = new Set(), hands = [];
  let turn = 0, hired = 0, booked = 0;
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

  // Hasil: texture, atau null bila dibatalkan (alive() = false). born() dipanggil saat memorinya
  // dialokasikan. late = boleh menunggu: peta 8K antre di belakang peta 4K, satu per satu.
  function load(file, channels, alive, { born = () => {}, late = false } = {}) {
    return new Promise((ok, fail) => { queue.push({ id: ++turn, file, channels, alive, born, late, ok, fail }); next(); });
  }
  // Piksel yang sudah ada di memori (dunia rekaan) menempuh jalur yang sama. Baris pertamanya di atas.
  function stream({ data, w, h }, channels, alive) {
    return new Promise((ok, fail) => {
      const job = { id: ++turn, channels, alive, flip: true, born() {}, ok, fail };
      job.stop = finish(job);
      jobs.set(job.id, job);
      ready.push({ id: job.id, w, h });
      for (let y = 0; y < h; y += 256) { const n = Math.min(256, h - y); ready.push({ id: job.id, y: h - y - n, n, part: data.subarray(y * w * channels, (y + n) * w * channels), last: y + n >= h }); }
    });
  }
  const finish = job => (how, x) => {
    if (job.over) return;
    job.over = true; busy.delete(job); jobs.delete(job.id);
    if (how !== 'ok' || !x) job.map?.dispose();
    job[how](x);
    next();
  };
  function hire() {
    const w = new Worker('big-worker.js');
    w.onmessage = ({ data }) => { ready.push(data); if (data.last || data.error) { hands.push(w); next(); } };
    w.onerror = e => { w.job?.stop('fail', new Error('pendekode peta gagal: ' + e.message)); hired--; next(); };
    hired++;
    return w;
  }
  function next() {
    const big = [...busy].some(j => j.late), i = Math.max(-1, queue.findIndex(j => !j.late)), at = i >= 0 ? i : big ? -1 : 0;
    if (at < 0 || !queue.length || !hands.length && hired >= HANDS) return;
    const job = queue.splice(at, 1)[0];
    job.stop = finish(job);
    if (!job.alive()) return job.stop('ok', null);
    const hand = hands.pop() ?? hire();
    hand.job = job; busy.add(job); jobs.set(job.id, job);
    const back = () => { hands.push(hand); };
    fetch('maps/' + job.file).then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.blob(); }).then(blob => {
      if (job.over || !job.alive()) { back(); return job.over ? next() : job.stop('ok', null); }
      hand.postMessage({ id: job.id, blob, channels: job.channels });
    }).catch(e => { back(); job.stop('fail', new Error(`${job.file}: ${e.message}`)); next(); });
    next();
  }
  // Tiap frame: unggah beberapa MB saja, dan paling banyak satu peta yang selesai (mipmap-nya dibuat saat itu).
  function pump() {
    let sent = 0;
    while (ready.length && sent < STRIP) {
      const m = ready.shift(), job = jobs.get(m.id);
      if (!job) continue;
      if (m.error) { job.stop('fail', new Error(`${job.file}: ${m.error}`)); continue; }
      if (!job.alive()) { job.stop('ok', null); continue; }
      if (m.w) {
        const t = job.map = new THREE.DataTexture(null, m.w, m.h, job.channels === 1 ? THREE.RedFormat : THREE.RGFormat);
        t.source.dataReady = false;    // alokasi saja; isinya menyusul per jalur
        t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
        t.generateMipmaps = true; t.anisotropy = anisotropy; t.wrapS = THREE.RepeatWrapping; t.flipY = !!job.flip; t.needsUpdate = true;
        renderer.initTexture(t);
        hold(t);
        job.born();                    // mulai sekarang terhitung lewat hold()
        continue;
      }
      // Langsung ke WebGL: copyTextureToTexture menanyakan keadaan ke driver beberapa kali tiap jalur.
      const gl = renderer.getContext();
      renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(job.map).__webglTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, !!job.flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, m.y, job.map.image.width, m.n, job.channels === 1 ? gl.RED : gl.RG, gl.UNSIGNED_BYTE, m.part);
      if (m.last) gl.generateMipmap(gl.TEXTURE_2D);
      sent += m.part.length;
      if (m.last) { job.stop('ok', job.map); return; }
    }
  }
  const drop = () => { queue.splice(0).forEach(j => j.ok(null)); for (const j of [...jobs.values()]) j.stop('ok', null); ready.length = 0; };
  return { hold, load, stream, pump, room, book, used, textures, targets, drop, get idle() { return !jobs.size && !queue.length; } };
}
