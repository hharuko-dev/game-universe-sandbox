// ============================================================
// PERMUKAAN PROSEDURAL. Berjalan di Web Worker supaya simulasi tidak tersendat.
// Pesan masuk { id, w, h, from, to, world? }: hanya baris from..to yang dilukis, supaya
// satu permukaan bisa dibagi ke beberapa worker. Balasan { id, from, y, c, height }:
// terang penuh, warna Cb/Cr setengah resolusi (seperti JPEG), dan ketinggian (bump map). Gambar rekaan menurut ciri utama
// benda aslinya, bukan peta sungguhan. PAINT sudah dipanggang ke maps/ dengan bake.js.
// ============================================================
const LAT = new Float32Array(32768);
{ let s = 20240611; for (let i = 0; i < LAT.length; i++) LAT[i] = (s = s * 48271 % 2147483647) / 2147483647; }
const L = (a, b, c) => LAT[(a & 31) << 10 | (b & 31) << 5 | (c & 31)];
function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let u = x - i, v = y - j, w = z - k;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const e = (b, c) => { const p = L(i, b, c); return p + (L(i + 1, b, c) - p) * u; };
  const a = e(j, k), b = e(j, k + 1), c = a + (e(j + 1, k) - a) * v, d = b + (e(j + 1, k + 1) - b) * v;
  return c + (d - c) * w;
}
function fbm(x, y, z, n = 5) {
  let s = 0, a = .5, t = 0;
  for (let i = 0; i < n; i++) { s += a * noise(x, y, z); t += a; a *= .5; x = x * 2.03 + 7.1; y = y * 2.03 + 3.7; z = z * 2.03 + 1.9; }
  return s / t;
}
const ridge = (x, y, z, n = 4) => { let s = 0, a = .5, t = 0; for (let i = 0; i < n; i++) { s += a * (1 - Math.abs(2 * noise(x, y, z) - 1)); t += a; a *= .5; x = x * 2.1 + 5; y = y * 2.1 + 9; z = z * 2.1 + 2; } return s / t; };
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (A, B, t) => { t = clamp(t); return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]; };
const ramp = (S, t) => { const x = clamp(t, 0, .9999) * (S.length - 1), i = Math.floor(x); return mix(S[i], S[i + 1], x - i); };

// Kawah tersebar acak di sel-sel ruang; tiap sel yang memotong bola memuat paling
// banyak satu. Mengembalikan [tinggi, kilau berkas].
function craters(x, y, z, f, chance, seed, out) {
  const X = x * f, Y = y * f, Z = z * f, i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z);
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (let c = k - 1; c <= k + 1; c++) {
    if (L(a + seed, b, c) > chance) continue;
    const far = (a + .5) ** 2 + (b + .5) ** 2 + (c + .5) ** 2;
    if (far < (f - .9) ** 2 || far > (f + .9) ** 2) continue;
    let p = a + L(a, b + seed, c), q = b + L(a, b, c + seed), r = c + L(a + 9, b + seed, c + 4);
    const n = f / Math.hypot(p, q, r); if (n < .6 || n > 1.7) continue;
    p *= n; q *= n; r *= n;                                   // pusatnya ditarik ke permukaan bola
    const R = .16 + .5 * L(a + 5, b + 11, c + seed) ** 2.5, d = Math.sqrt((X - p) ** 2 + (Y - q) ** 2 + (Z - r) ** 2) / R;
    if (d > 2.4) continue;
    const bowl = d < 1 ? -(1 - d * d) * .9 : 0, rim = Math.exp(-(((d - 1) / .16) ** 2)) * .55, peak = d < .22 && R > .4 ? .35 * (1 - d / .22) : 0;
    out[0] += (bowl + rim + peak) * R / f * 14;
    if (L(a + 3, b + 7, c + 1) > .8) out[1] += (1 - d / 2.4) ** 2 * (.4 + .6 * noise((X - p) * 9 / (d + .2), (Y - q) * 9 / (d + .2), (Z - r) * 9 / (d + .2)));
  }
  return out;
}
function rough(x, y, z, big = 5, dense = .5, seed = 3) {     // tiga ukuran kawah
  const o = [0, 0];
  craters(x, y, z, big, dense, seed, o); craters(x, y, z, big * 2.4, dense, seed + 6, o); craters(x, y, z, big * 5.6, dense * .9, seed + 13, o);
  return o;
}
// Retakan berbentuk sel (Voronoi): 0 di batas dua sel, makin besar ke tengahnya.
function cracks(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let a = 9, b = 9;
  for (let p = i - 1; p <= i + 1; p++) for (let q = j - 1; q <= j + 1; q++) for (let r = k - 1; r <= k + 1; r++) {
    const d = (p + .15 + .7 * L(p, q, r) - x) ** 2 + (q + .15 + .7 * L(p + 7, q, r) - y) ** 2 + (r + .15 + .7 * L(p, q + 7, r) - z) ** 2;
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return Math.sqrt(b) - Math.sqrt(a);
}
const stone = (dark, light, big, dense, seed, bright = 60) => (x, y, z) => {
  const c = rough(x, y, z, big, dense, seed), n = fbm(x * 3 + seed, y * 3, z * 3), g = fbm(x * 14, y * 14 + seed, z * 14, 3);
  const q = mix(dark, light, .15 + .8 * n + .5 * (g - .5) + .14 * c[0]);
  return [q[0] + bright * c[1], q[1] + bright * c[1], q[2] + bright * c[1], .45 + .3 * c[0] + .25 * (g - .5)];
};
const grey = (q, t) => { const m = (q[0] + q[1] + q[2]) / 3; return mix(q, [m, m, m], t); };

// (x, y, z) di bola satuan, y = kutub utara. Balasan [r, g, b, tinggi 0..1].
const PAINT = {
  venus(x, y, z) {                                             // puncak awan, pola V yang ditarik angin
    const w = 1.6 * y * y, X = x * Math.cos(w) - z * Math.sin(w), Z = x * Math.sin(w) + z * Math.cos(w);
    const n = fbm(X * 1.6 + 3, y * 5.5, Z * 1.6, 6), m = fbm(X * 4 + 2 * n, y * 13 + 3 * n, Z * 4, 5);
    return [...ramp([[186, 146, 88], [220, 186, 126], [240, 216, 164], [250, 236, 200]], .1 + .75 * n + .4 * (m - .4)), .5];
  },
  ceres: (x, y, z) => { const q = stone([58, 57, 56], [128, 124, 120], 5, .55, 8, 40)(x, y, z), s = Math.hypot(x - .82, y - .34, z + .46); return s < .035 ? [235, 238, 240, q[3]] : q; },
  // Tombaugh Regio: dua lobus di belahan yang sama. Lobus barat (Sputnik Planitia) cekungan es
  // nitrogen yang halus dan bersel konveksi; sayap timur dataran tinggi berbercak yang memudar
  // ke sekitarnya. Di baratnya Cthulhu Macula yang gelap. (e, n) = timur dan utara dari
  // pusat hati, dalam radian; tepinya digeser noise supaya tidak terpotong lurus.
  pluto(x, y, z) {
    const n = fbm(x * 2.6 + 4, y * 2.6, z * 2.6, 6), m = fbm(x * 12, y * 12, z * 12, 4), fine = fbm(x * 38 + 3, y * 38, z * 38, 3), c = rough(x, y, z, 6, .4, 5);
    const up = clamp(.891 * x + .306 * y + .335 * z, -1, 1), k = Math.acos(up) / Math.sqrt(Math.max(1e-6, 1 - up * up));
    const w1 = fbm(x * 5 + 9, y * 5, z * 5, 5) - .5, w2 = fbm(x * 5, y * 5 + 21, z * 5, 5) - .5;
    const E = k * (.352 * x - .936 * z), N = k * (-.286 * x + .952 * y - .108 * z), e = E + .26 * w1 + .05 * (m - .5), u = N + .26 * w2 + .05 * (fine - .5);
    const oval = (a, b, p, q) => Math.hypot((e - a) / p, (u - b) / q);
    const meet = (a, b, r) => { const h = clamp(.5 + .5 * (b - a) / r); return b + (a - b) * h - r * h * (1 - h); };
    const west = meet(oval(-.24, .10, .34, .42), oval(-.10, -.30, .22, .34), .3), east = meet(oval(.36, .14, .36, .33), oval(.12, -.22, .30, .28), .3);
    // Tanah dasar: utara kekuningan, sabuk khatulistiwa gelap yang terputus-putus
    let q = ramp([[84, 56, 43], [136, 102, 79], [184, 156, 130], [212, 194, 172]], 1.35 * n - .2 + .3 * Math.abs(y) + .22 * (m - .5) + .1 * c[0]);
    q = mix(q, [198, 168, 130], .5 * step(.5, .78, y + .25 * (n - .5)));
    const belt = step(.10, -.06, y + .34 * (n - .5) + .1 * (m - .5)) * step(-.52, -.26, y + .34 * (n - .5));
    const far = Math.atan2(.352 * x - .936 * z, .936 * x + .352 * z) + .5 * w1, cthulhu = step(-.40, -.66, far) * step(-2.6, -2.0, far), knuckles = step(.52, .66, fbm(x * 3.4 + 17, y * 2.2, z * 3.4, 4));
    const tar = clamp(belt * Math.max(cthulhu, .85 * knuckles)) * (.86 + .9 * (m - .5) + .3 * (fine - .5));
    q = mix(q, [58 + 30 * (m - .3), 36 + 20 * (m - .3), 29 + 14 * (m - .3)], .93 * tar);
    // Sayap timur: es terang yang makin jarang ke tepi, bercampur dengan tanah di bawahnya
    const wing = step(1.32, .62, east + .8 * (m - .5) + .5 * (n - .5)), patch = clamp(wing * (.86 + 1.5 * (fbm(x * 8 + 2, y * 8, z * 8, 5) - .5)));
    q = mix(q, [230 + 30 * (fine - .5), 214 + 30 * (fine - .5), 192 + 28 * (fine - .5)], .92 * patch);
    // Dataran Sputnik: tepi berbulu halus, es muda di dalam, parit antarsel, noda debu di pinggir
    const soft = .12 + .2 * step(-.1, .16, e), plain = step(1 + soft, 1 - soft, west + (.12 + .9 * soft) * (m - .5)), deep = step(1, .55, west), hug = Math.exp(-(((west - 1.08) / .1) ** 2)) * (1 - .8 * step(-.05, .15, e));
    const cell = plain > 0 ? cracks(x * 23 + 1.6 * w1 + .5 * m, y * 23 + 1.6 * w2, z * 23 + .5 * m) : 1, ditch = (1 - step(0, .17, cell)) * plain * deep * step(.36, .6, fbm(x * 7 + 13, y * 7, z * 7, 3)), haze = fbm(x * 6 + 31, y * 9, z * 6, 5) - .5;
    const ice = mix([222, 203, 176], [246, 238, 222], .35 + .55 * deep + 1.1 * haze + .5 * (fine - .5));
    q = mix(q, mix(ice, [188, 166, 140], .5 * ditch), .97 * plain);
    // Pegunungan es air di tepi barat: bongkah terang di atas tanah gelap
    const block = hug * step(.5, .8, ridge(x * 20, y * 20, z * 20, 3));
    q = mix(q, [214, 200, 184], .55 * block);
    const land = .5 + .2 * c[0] * (1 - .55 * patch) + .42 * (m - .5) + .1 * patch * (ridge(x * 26, y * 26, z * 26, 2) - .5);
    return [...q, land + (.40 + .05 * (fine - .5) + .05 * haze - .07 * ditch - land) * plain + .2 * block];
  },
  io(x, y, z) {
    const n = fbm(x * 2.4 + 1, y * 2.4, z * 2.4 + 6, 6), m = fbm(x * 9, y * 9, z * 9, 4), o = [0, 0];
    let q = ramp([[178, 138, 70], [214, 188, 104], [230, 214, 150], [234, 230, 208]], .15 + .8 * n + .3 * (m - .5));
    q = mix(q, [150, 104, 66], step(.5, 1.05, Math.abs(y) + .7 * (n - .5)) * .6);
    let h = .5 + .3 * (m - .5);
    for (let i = 0; i < 44; i++) {                             // gunung api: titik gelap, sebagian bercincin jingga
      const Y = 1 - 2 * (i + .5) / 44, a = i * 2.39996 + 1.3 * LAT[i], r = Math.sqrt(1 - Y * Y), d = Math.hypot(x - r * Math.cos(a), y - Y, z - r * Math.sin(a)), R = .018 + .05 * LAT[i + 99] ** 2;
      const e = d + .09 * (m - .5);
      if (i === 13 || i === 27) q = mix(q, [190, 92, 56], .6 * step(.3, .6, fbm(x * 6, y * 6, z * 6, 3)) * Math.exp(-(((d - .2 + .05 * (m - .5)) / .045) ** 2)));
      if (d < 3 * R) q = mix(q, [116, 66, 34], .6 * step(3 * R, R, e));
      if (e < R) { q = mix(q, [34, 24, 20], step(R, R * .6, e)); h -= .2; }
    }
    return [...q, h];
  },
  europa(x, y, z) {
    const n = fbm(x * 2 + 8, y * 2, z * 2, 5), m = fbm(x * 16, y * 16, z * 16, 3), wx = .35 * (n - .5);
    let q = mix([196, 176, 150], [238, 234, 224], .1 + 1.1 * n + .3 * (m - .5)), h = .5 + .1 * (m - .5);
    for (let i = 0; i < 38; i++) {                             // retakan panjang: lingkaran besar yang berkelok
      const Y = 1 - 2 * LAT[i + 300], a = 6.283 * LAT[i + 400], r = Math.sqrt(1 - Y * Y), off = .7 * (LAT[i + 500] - .5);
      const d = Math.abs(x * r * Math.cos(a) + y * Y + z * r * Math.sin(a) - off + wx * (.4 + LAT[i + 600]) + .02 * (m - .5)), w = .004 + .012 * LAT[i + 700] ** 2;
      if (d > 4 * w || fbm(x * 1.7 + i, y * 1.7, z * 1.7, 2) < .4) continue;
      q = mix(q, [138, 84, 56], .62 * Math.exp(-((d / w) ** 2)) + .16 * Math.exp(-((d / (2.6 * w)) ** 2)));
      h += .16 * Math.exp(-(((d - w) / w) ** 2)) - .12 * Math.exp(-((d / (.5 * w)) ** 2));
    }
    return [...q, h];
  },
  ganymede(x, y, z) {
    const c = rough(x, y, z, 5, .42, 4), cell = fbm(x * 2.1 + 2, y * 2.1 + 5, z * 2.1, 4), light = step(.47, .53, cell);
    const groove = Math.sin(60 * (x * .6 + y * .5 + z * .4) + 26 * fbm(x * 3, y * 3, z * 3, 2)), g = fbm(x * 15, y * 15, z * 15, 3);
    let q = mix([88, 78, 68], [168, 158, 144], .85 * light + .5 * (g - .5) + .05 * groove * light + .08 * c[0]);
    q = mix(q, [206, 206, 206], .45 * step(.68, .95, Math.abs(y) + .2 * (cell - .5)));
    return [...q.map(v => v + 78 * c[1]), .5 + .24 * c[0] + .06 * groove * light + .15 * (g - .5)];
  },
  callisto(x, y, z) {
    const q = stone([48, 41, 35], [126, 112, 96], 6.5, .72, 7, 95)(x, y, z), d = Math.hypot(x - .5, y - .3, z - .81);
    const wave = d < .55 ? .5 + .5 * Math.sin(d * 75) : 0, k = Math.max(0, 1 - d / .55);   // cekungan bercincin Valhalla
    return [q[0] + 70 * k * k + 14 * wave * k, q[1] + 64 * k * k + 13 * wave * k, q[2] + 56 * k * k + 12 * wave * k, q[3] + .1 * wave * k];
  },
  titan(x, y, z) {
    const n = fbm(x * 1.6, y * 6, z * 1.6, 5);
    return [...mix(mix([196, 132, 46], [226, 168, 78], .5 + 1.2 * (n - .5) + .25 * y), [176, 116, 62], step(.72, 1, y) * .6), .5];
  },
  enceladus(x, y, z) {
    const c = rough(x, y, z, 6, y > -.2 ? .5 : .08, 9), n = fbm(x * 4, y * 4, z * 4, 5), r = ridge(x * 5, y * 5, z * 5, 3);
    let q = mix([206, 214, 220], [250, 252, 253], .2 + n + .06 * c[0]), h = .5 + .25 * c[0] + .2 * (r - .5);
    if (y < -.72) for (let i = -2; i < 2; i++) {               // empat "garis harimau" di kutub selatan
      const d = Math.abs(x - .13 * (i + .5) + .06 * (n - .5));
      if (Math.abs(z) < .42) { q = mix(q, [112, 164, 186], .8 * Math.exp(-((d / .014) ** 2))); h -= .25 * Math.exp(-((d / .012) ** 2)); }
    }
    return [...q, h];
  },
  rhea(x, y, z) {
    const q = stone([146, 142, 136], [216, 214, 210], 5.5, .66, 12, 40)(x, y, z), w = step(.72, .84, ridge(x * 1.8 + 3, y * 1.8, z * 1.8, 4)) * step(.1, -.5, x);
    return [q[0] + 36 * w, q[1] + 36 * w, q[2] + 38 * w, q[3]];
  },
  titania(x, y, z) {
    const q = stone([112, 104, 98], [186, 176, 168], 5.5, .55, 15, 50)(x, y, z), d = Math.abs(x * .5 + y * .2 - z * .84 + .14 * (fbm(x * 3, y * 3, z * 3) - .5));
    const v = Math.exp(-((d / .016) ** 2)) * step(-.1, .3, x);  // lembah patahan
    return [q[0] - 34 * v, q[1] - 34 * v, q[2] - 34 * v, q[3] - .3 * v];
  },
  oberon: (x, y, z) => { const q = stone([92, 80, 74], [158, 142, 132], 5, .7, 21, 80)(x, y, z), d = step(.6, .7, fbm(x * 5 + 9, y * 5, z * 5, 3)); return [...mix(q, [56, 42, 36], .6 * d), q[3]]; },
  triton(x, y, z) {
    const n = fbm(x * 3, y * 3, z * 3 + 5, 5), c = ridge(x * 11, y * 11, z * 11, 2), cap = step(.06, -.12, y + .22 * (n - .5));
    let q = mix(mix([150, 156, 152], [196, 198, 190], n + .7 * (c - .5)), mix([214, 186, 172], [242, 226, 214], 1.2 * n), cap);
    const streak = cap * step(.63, .74, fbm(x * 5, y * 18, z * 5, 3));
    return [...mix(q, [96, 82, 80], .55 * streak), .5 + (1 - cap) * .4 * (c - .5) + .1 * (n - .5)];
  },
  charon(x, y, z) {
    const q = stone([112, 106, 102], [170, 164, 158], 6, .5, 17, 45)(x, y, z), n = fbm(x * 3, y * 3, z * 3, 3);
    const d = Math.abs(y - .06 + .12 * (n - .5)), v = Math.exp(-((d / .02) ** 2)) * step(-.2, .2, x);
    return [...mix([q[0] - 30 * v, q[1] - 30 * v, q[2] - 30 * v], [116, 72, 56], .75 * step(.74, .96, y + .15 * (n - .5))), q[3] - .3 * v];
  },
  phobos(x, y, z) {
    const q = stone([70, 60, 52], [132, 116, 102], 4, .75, 25, 15)(x, y, z), d = Math.hypot(x - .97, y - .05, z - .2) / .42;   // kawah Stickney
    const g = .5 + .5 * Math.sin(70 * (y * .9 + z * .35) + 6 * fbm(x * 3, y * 3, z * 3, 2)), a = d < 1.15 ? 0 : .09;
    return [q[0] - 14 * a * 9 * (1 - g), q[1] - 13 * a * 9 * (1 - g), q[2] - 12 * a * 9 * (1 - g), clamp(q[3] + (d < 1 ? -(1 - d * d) * .5 : .3 * Math.exp(-(((d - 1) / .12) ** 2))) + a * (g - .5))];
  },
  deimos: (x, y, z) => { const q = stone([112, 98, 82], [168, 150, 128], 4, .3, 31, 10)(x, y, z); return [q[0], q[1], q[2], .5 + .4 * (q[3] - .5)]; }
};

// ---------- Dunia rekaan generator tata surya ----------
// world = { kind, seed }. Benihnya menggeser noise, jadi tiap planet berbeda.
const WORLDS = {
  barren: (s, r) => stone([70 + 30 * r[0], 64 + 26 * r[0], 58 + 22 * r[1]], [160 + 40 * r[1], 150 + 36 * r[1], 138 + 34 * r[0]], 4 + 3 * r[2], .45 + .25 * r[3], s % 23, 40),
  ice(s, r) {
    const deep = mix([118, 138, 152], [150, 128, 112], r[0]), base = [226, 234, 238];
    return (x, y, z) => {
      const n = fbm(x * 2.4 + 3, y * 2.4, z * 2.4), crack = ridge(x * 3.2 + 2 * n, y * 3.2, z * 3.2, 5), c = rough(x, y, z, 6, .18 + .3 * r[1], s % 19), line = step(.8, .95, crack);
      const q = mix(mix(base, deep, .9 * step(.45, .75, n)), deep, .75 * line);
      return [q[0] + 24 * c[1], q[1] + 24 * c[1], q[2] + 24 * c[1], .5 + .2 * c[0] - .18 * line + .25 * (n - .5)];
    };
  },
  desert(s, r) {
    const S = [mix([88, 46, 30], [92, 76, 58], r[0]), mix([168, 96, 58], [170, 144, 108], r[0]), mix([214, 150, 100], [222, 204, 166], r[0]), [238, 220, 190]];
    return (x, y, z) => {
      const w = fbm(x * 1.6 + 5, y * 1.6, z * 1.6), n = fbm(x * 2.6 + 2 * w, y * 3.4, z * 2.6 + w, 6), g = ridge(x * 5, y * 5 + 3 * w, z * 5, 4), c = rough(x, y, z, 6, .12 + .2 * r[1], s % 17);
      const cap = step(.965, .985, Math.abs(y) + .08 * (n - .5)) * +(r[2] > .4);
      return [...mix(ramp(S, 1.5 * n - .3 + .25 * (g - .5) + .1 * c[0]), [236, 236, 232], cap), .3 + .5 * n + .2 * g * step(.5, .7, n) + .2 * c[0]];
    };
  },
  lava(s, r) {
    return (x, y, z) => {
      const w = fbm(x * 2 + 4, y * 2, z * 2), n = fbm(x * 4 + 3 * w, y * 4, z * 4, 5), crack = ridge(x * 2.6 + 2 * w, y * 2.6 + w, z * 2.6, 5), hot = step(.76 - .1 * r[0], .95, crack) + .8 * step(.62, .78, fbm(x * 1.7 + 9, y * 1.7, z * 1.7, 4));
      return [...mix(ramp([[26, 20, 20], [58, 44, 40], [88, 66, 56]], n), ramp([[150, 34, 10], [255, 106, 24], [255, 214, 120]], hot - .15), clamp(1.2 * hot)), clamp(.35 + .5 * n - .3 * clamp(hot))];
    };
  },
  ocean(s, r) {
    const sea = .5 + .1 * (r[0] - .4), green = mix([84, 104, 58], [128, 104, 62], r[1]);
    return (x, y, z) => {
      const w = fbm(x * 1.3 + 2, y * 1.3, z * 1.3, 4), n = fbm(x * 1.7 + 1.5 * w, y * 1.7 + w, z * 1.7, 7), up = n - sea, dry = step(.1, .35, Math.abs(Math.abs(y) - .38) < .2 ? .35 - Math.abs(Math.abs(y) - .38) : 0) * fbm(x * 3 + 8, y * 3, z * 3, 3);
      let q = up < 0 ? ramp([[8, 26, 58], [14, 44, 84], [34, 92, 122]], 1 + up * 9) : ramp([mix(green, [204, 176, 122], 1.5 * dry), mix([106, 96, 66], [188, 154, 108], 1.5 * dry), [132, 120, 104], [226, 226, 224]], up * 6.5);
      const m = fbm(x * 2.2 + 11 + 2.2 * fbm(x * 2 + 4, y * 5, z * 2, 3), y * 4.6, z * 2.2, 6), cloud = .9 * step(.52, .7, m);       // awan ikut dilukis
      q = mix(q, [244, 246, 248], cloud);     // es kutub digambar climate-view.js
      return [...q, up < 0 ? .4 : .42 + 1.6 * up];
    };
  }
};
// Planet gas: pita awan menurut lintang yang diaduk turbulensi, dengan beberapa badai.
function bands(S, r, count, wild, storms) {
  const spots = Array.from({ length: storms }, (_, i) => { const y = (.15 + .5 * r[i % 5]) * (i % 2 ? 1 : -1), a = 6.283 * r[(i + 2) % 5] + i * 2.1; return { y, a, w: .1 + .14 * r[(i + 3) % 5] }; });
  return (x, y, z) => {
    const a = Math.atan2(z, x), n = fbm(x * 3 + 6 + 9 * r[3], y * 9, z * 3), m = fbm(x * 7 + 5 * n, y * 26, z * 7, 5), k = fbm(1.5 + 40 * r[4], y * count + 30 * r[2], 7.7, 3), t = clamp(1.5 * k - .3 + wild * (m - .5) + .12 * (n - .5));
    let q = ramp(S, t);
    for (const s of spots) {
      let d = a - s.a; d -= 6.283185 * Math.round(d / 6.283185);
      const e = Math.hypot(d * Math.sqrt(1 - y * y) / s.w, (y - s.y) / (s.w * .5)); if (e > 1.7) continue;
      const curl = .5 + .5 * Math.sin(9 * e + 2 * Math.atan2(y - s.y, d) + 4 * m);
      q = mix(q, mix(S[S.length - 1], S[1], .25 + .3 * curl), step(1.4, .6, e) * .7);
    }
    return [...mix(q, S[0], .35 * step(.7, 1, Math.abs(y))), .5];
  };
}
const GASES = {
  hot: r => bands([mix([44, 34, 52], [30, 40, 66], r[0]), mix([104, 70, 82], [70, 84, 120], r[0]), mix([170, 116, 104], [126, 144, 176], r[0]), [214, 176, 160]], r, 5, .5, 1),
  jovian: r => bands([mix([112, 70, 48], [96, 82, 70], r[0]), [168, 122, 88], [214, 186, 150], [240, 226, 202]], r, 11 + 4 * r[1], .55, 4),
  saturnian: r => bands([[150, 124, 86], [194, 168, 120], [222, 200, 154], mix([238, 224, 188], [222, 226, 214], r[0])], r, 9 + 4 * r[1], .22, 2),
  neptunian: r => bands([mix([34, 62, 128], [70, 126, 142], r[0]), mix([62, 104, 176], [112, 172, 184], r[0]), mix([112, 158, 214], [164, 212, 214], r[0]), [206, 226, 240]], r, 5, .25, 2)
};
// Planet buatan pengguna: pola yang sama dengan texture kecilnya di index.html (kisi noise
// `lattice` dikirim dari sana), ditambah rincian halus.
function toned({ stops, shift, lattice }) {
  const at = (a, b, c) => lattice[(a & 15) << 8 | (b & 15) << 4 | (c & 15)];
  const soft = (x, y, z) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    let u = x - i, v = y - j, w = z - k;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
    const e = (b, c) => at(i, b, c) + (at(i + 1, b, c) - at(i, b, c)) * u, f = c => e(j, c) + (e(j + 1, c) - e(j, c)) * v;
    return f(k) + (f(k + 1) - f(k)) * w;
  };
  return (X, y, z) => {
    const x = -X, a = x * 2.5 + shift, b = y * 5, c = z * 2.5;
    const n = (soft(a, b, c) * 8 + soft(a * 2.1, b * 2.1, c * 2.1) * 4 + soft(a * 4.3, b * 4.3, c * 4.3) * 2 + soft(a * 8.9, b * 8.9, c * 8.9)) / 15;
    return [...ramp(stops, 2 * n - .5 + .22 * (fbm(x * 22 + shift, y * 44, z * 22, 5) - .5)), .5];
  };
}
function paintWorld(world) {
  const { kind, seed } = world;
  if (kind === 'toned') return toned(world);
  let s = seed;
  const next = () => (s = s * 48271 % 2147483647) / 2147483647;
  next(); next();
  const r = Array.from({ length: 5 }, next), t = Array.from({ length: 3 }, () => 40 * next()), shade = GASES[kind]?.(r) ?? (WORLDS[kind] ?? WORLDS.barren)(seed, r);
  if (GASES[kind]) return shade;
  // Putar bolanya secara acak di sekitar kutub: polanya berbeda, lintangnya tetap.
  const c = Math.cos(t[0]), q = Math.sin(t[0]);
  for (let i = 0; i < LAT.length; i++) LAT[i] = (s = s * 48271 % 2147483647) / 2147483647;
  return (x, y, z) => shade(x * c - z * q, y, x * q + z * c);
}
const LAT0 = LAT.slice();

// Rincian halus untuk 4K: butiran dan kerikil sekitar 2 sampai 10 piksel, hanya pada benda padat.
const SMOOTH = new Set(['venus', 'titan', 'toned', 'ocean', ...Object.keys(GASES)]);
const grain = (x, y, z) => .6 * (fbm(x * 90, y * 90, z * 90, 3) - .5) + .4 * (ridge(x * 210, y * 210, z * 210, 2) - .55);

onmessage = ({ data: { id, w, h, from = 0, to = h, world } }) => {
  const n = w * (to - from), Y = new Uint8ClampedArray(n), C = new Uint8ClampedArray(n / 2), height = new Uint8ClampedArray(n), shade = world ? paintWorld(world) : PAINT[id], solid = !SMOOTH.has(world?.kind ?? id);
  const cb = new Float32Array(w / 2), cr = new Float32Array(w / 2);      // jumlah tiap blok 2 x 2
  for (let j = from, k = 0; j < to; j++) {
    const a = Math.PI * (j + .5) / h, y = Math.cos(a), r = Math.sin(a);
    for (let i = 0; i < w; i++, k++) {
      const b = 2 * Math.PI * (i + .5) / w, x = -r * Math.cos(b), z = r * Math.sin(b), q = shade(x, y, z), g = solid ? grain(x, y, z) : 0, m = 1 + .3 * g;
      const R = clamp(q[0] * m, 0, 255), G = clamp(q[1] * m, 0, 255), B = clamp(q[2] * m, 0, 255), l = .299 * R + .587 * G + .114 * B;
      Y[k] = l; height[k] = 255 * clamp(q[3] + .09 * g);
      cb[i >> 1] += .564334 * (B - l); cr[i >> 1] += .713267 * (R - l);
    }
    if (j & 1) {
      const o = (j - from - 1) / 2 * w;
      for (let i = 0; i < w / 2; i++) { C[o + 2 * i] = 128 + cb[i] / 4; C[o + 2 * i + 1] = 128 + cr[i] / 4; }
      cb.fill(0); cr.fill(0);
    }
  }
  if (world) LAT.set(LAT0);              // noise semula untuk benda lain
  postMessage({ id, from, y: Y, c: C, height }, [Y.buffer, C.buffer, height.buffer]);
};
