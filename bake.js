// Memanggang permukaan rekaan (surfaces.js) dan atlas batuan menjadi peta 4K mentah:
//   node bake.js <folder> <nama|rocks> <keluaran> [bagian 0..3]
// Keluaran per bagian: .y (terang), .c (Cb/Cr setengah resolusi), .h (relief). Disatukan encode.py.
const fs = require('fs'), [dir, id, out, part = '0'] = process.argv.slice(2), W = 4096, H = 2048, k0 = +part;
let got; globalThis.postMessage = m => { got = m; };
new Function(fs.readFileSync(dir + '/surfaces.js', 'utf8').replace(/\nonmessage =/, '\nglobalThis.kit = { fbm, ridge, rough, craters, step, clamp, grain };\nglobalThis.paint ='))();
const base = `${out}/${id}.${part}`;
if (id !== 'rocks') {
  paint({ data: { id, w: W, h: H, from: H * k0 / 4, to: H * (k0 + 1) / 4 } });
  fs.writeFileSync(base + '.y', got.y); fs.writeFileSync(base + '.c', got.c); fs.writeFileSync(base + '.h', got.height);
} else {
  // Satu jenis batu per bagian: petak 2048 x 1024 dengan tepi 16 px yang melanjutkan polanya.
  const { fbm, ridge, rough, craters, step, clamp, grain } = kit, S = 2048, T = 1024, PAD = 16;
  const KIND = [
    (x, y, z) => { const k = rough(x, y, z, 4, .7, 3), n = fbm(x * 3, y * 3, z * 3), g = fbm(x * 26, y * 26, z * 26, 5); return [.45 * n + .5 * (g - .5) + .1 * k[0], .45 + .3 * k[0] + .3 * (g - .5)]; },                 // karbon, berkawah
    (x, y, z) => { const b = ridge(x * 7, y * 7, z * 7, 6), n = fbm(x * 2 + 4, y * 2, z * 2), g = fbm(x * 40, y * 40, z * 40, 4), k = rough(x, y, z, 3, .4, 9); return [.4 * b + .5 * (g - .5) + .3 * (n - .5) + .08 * k[0], .15 + .55 * b + .25 * (g - .5) + .18 * k[0]]; },   // tumpukan bongkah
    (x, y, z) => { const o = [0, 0]; craters(x, y, z, 6, .8, 14, o); craters(x, y, z, 15, .8, 21, o); const n = fbm(x * 2.2 + 9, y * 5, z * 2.2), g = fbm(x * 30, y * 30, z * 30, 5); return [.35 * (n - .5) + .3 * (g - .5) + .14 * o[0], .5 + .45 * o[0] + .12 * (g - .5)]; },       // logam, berlubang
    (x, y, z) => { const n = fbm(x * 2 + 2, y * 2, z * 2), r = ridge(x * 2.6 + 2 * n, y * 2.6, z * 2.6, 4), f = step(.78, .93, r), g = fbm(x * 24, y * 24, z * 24, 5), k = rough(x, y, z, 5, .45, 17); return [.3 * (n - .5) + .45 * (g - .5) - .28 * f + .08 * k[0], .55 - .3 * f + .3 * (g - .5) + .22 * k[0]]; }   // silikat, retak
  ][k0], px = new Float32Array(2 * S * T), sum = [0, 0], c = Buffer.alloc(2 * S * T);
  for (let j = 0, o = 0; j < T; j++) for (let i = 0; i < S; i++, o += 2) {
    const a = Math.PI * (j + .5 - PAD) / (T - 2 * PAD), b = 2 * Math.PI * (i + .5 - PAD) / (S - 2 * PAD), r = Math.sin(a), x = -r * Math.cos(b), y = Math.cos(a), z = r * Math.sin(b);
    const q = KIND(x, y, z), g = grain(x, y, z);
    sum[0] += px[o] = q[0] + .18 * g; sum[1] += px[o + 1] = q[1] + .12 * g;
  }
  for (let o = 0; o < 2 * S * T; o++) c[o] = 255 * clamp(px[o] + .5 - sum[o & 1] / S / T);     // rata-rata 0,5 supaya kecerahan batuan tetap
  fs.writeFileSync(base + '.rg', c);
}
