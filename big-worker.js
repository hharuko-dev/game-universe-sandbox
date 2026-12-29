// Dekode peta besar di luar thread utama. Hanya kanal yang dipakai yang dikirim kembali,
// per jalur 256 baris, dari baris terbawah (urutan texture WebGL).
onmessage = async ({ data: { id, blob, channels } }) => {
  try {
    const img = await createImageBitmap(blob, { colorSpaceConversion: 'none' }), { width: w, height: h } = img, rows = 256;
    const g = new OffscreenCanvas(w, rows).getContext('2d', { willReadFrequently: true });
    postMessage({ id, w, h });
    for (let y = 0; y < h; y += rows) {
      const n = Math.min(rows, h - y);
      g.setTransform(1, 0, 0, -1, 0, n);
      g.drawImage(img, 0, h - y - n, w, n, 0, 0, w, n);
      const from = g.getImageData(0, 0, w, n).data, out = new Uint8Array(w * n * channels);
      if (channels === 1) for (let i = 0; i < out.length; i++) out[i] = from[4 * i];
      else for (let i = 0, k = 0; i < out.length; i += 2, k += 4) { out[i] = from[k]; out[i + 1] = from[k + 1]; }
      postMessage({ id, y, n, part: out, last: y + n >= h }, [out.buffer]);
    }
    img.close();
  } catch (e) { postMessage({ id, error: String(e?.message ?? e) }); }
};
