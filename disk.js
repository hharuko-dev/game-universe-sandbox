// ============================================================
// PIRINGAN PROTOPLANET (Fase 7B). JavaScript murni, dimuat sesudah tree.js di Web Worker.
// Satuannya sama dengan engine utama: AU, massa Matahari, tahun Julian, G = 4 pi^2, jadi
// planet hasilnya bisa dipindahkan ke sana apa adanya.
//
//   partikel  gumpalan gas dan debu; saling menarik (Barnes-Hut) dan ditarik bintang
//             serta semua protoplanet
//   gas       pengereman menuju laju putar rata-rata di jarak yang sama, ditambah gerak
//             acak setara suhu gas (proses Ornstein-Uhlenbeck):
//               v -> u + (v - u) e^-k + c_s sqrt(1 - e^-2k) N(0,1),  k = dt Omega / BETA
//             c_s = tebal x laju Kepler. Ini pengganti sederhana hidrodinamika.
//   planet    benih yang ditaruh sejak awal, atau gumpalan yang lahir sendiri bila
//             kerapatannya melewati batas Roche dan gravitasinya mengalahkan geraknya.
//             Planet menelan partikel terikat di dalam sebagian jangkauan gravitasinya
//             (radius Hill). Massa dan momentum linear kekal saat menelan.
// Jangkauan telan itu jauh lebih besar dari planet aslinya, jadi pertumbuhan yang aslinya
// ratusan ribu tahun lebih selesai dalam ribuan tahun simulasi.
// ============================================================
const Disk = (() => {
  const G = 4 * Math.PI ** 2, EARTH = 3.0034896e-6;
  const R_IN = 5, R_OUT = 45, INNER = 3.6, OUTER = 150;      // AU; di dalam INNER partikel jatuh ke bintang
  const BETA = 5, FEED = .4, PLANETS = 12, BINS = 40, CLUMP = 20;

  function build({ seed = 'HL-01', count = 12000, disc = .03, seeds = 6, warm = .035 }) {
    const rnd = Dice.from('piringan ' + seed), c = new Cloud(count, { G, eps: .25, dt: .25, theta: .8 });
    const star = { mass: 1, pos: [0, 0, 0], vel: [0, 0, 0], acc: [0, 0, 0] };
    c.star = star; c.planets = []; c.disc = disc; c.born = 0; c.fallen = 0; c.home = new Float32Array(count); c.events = [];
    const within = r => (r - R_IN) / (R_OUT - R_IN);          // kerapatan permukaan ~ 1/r
    for (let i = 0; i < count; i++) {
      const r = R_IN + (R_OUT - R_IN) * rnd(), a = 2 * Math.PI * rnd(), v = Math.sqrt(G * (1 + disc * within(r)) / r), s = warm * v;
      c.mass[i] = disc / count; c.home[i] = r;
      c.pos.set([r * Math.cos(a), r * Math.sin(a), warm * r * rnd.normal()], 3 * i);
      c.vel.set([-v * Math.sin(a) + s * rnd.normal(), v * Math.cos(a) + s * rnd.normal(), s * rnd.normal()], 3 * i);
    }
    const spots = [];
    for (let k = 0; k < seeds; k++) {
      const r = 8 * (38 / 8) ** ((k + .5 + .5 * (rnd() - .5)) / seeds), a = 2 * Math.PI * rnd(), v = Math.sqrt(G * (1 + disc * within(r)) / r);
      spots.push(born(c, rnd.log(8, 25) * EARTH, [r * Math.cos(a), r * Math.sin(a), 0], [-v * Math.sin(a), v * Math.cos(a), 0]));
    }
    // Kerangka pusat massa.
    const all = [star, ...c.planets], M = disc + all.reduce((s, b) => s + b.mass, 0);
    for (const [arr, key] of [[c.pos, 'pos'], [c.vel, 'vel']]) for (let k = 0; k < 3; k++) {
      let s = all.reduce((t, b) => t + b.mass * b[key][k], 0);
      for (let i = 0; i < count; i++) s += c.mass[i] * arr[3 * i + k];
      s /= M;
      for (let i = 0; i < count; i++) arr[3 * i + k] -= s;
      for (const b of all) b[key][k] -= s;
    }
    c.years = 1;
    c.report = () => ({ star: star.mass, starPos: [...star.pos], starVel: [...star.vel], disc: left(c), planets: c.planets.map(p => ({ id: p.id, mass: p.mass, pos: [...p.pos], vel: [...p.vel], r: far(p, star), t0: p.t0 })), fallen: c.fallen, events: c.events.splice(0), Q: toomre(c, warm) });
    const kick = c.kick, drift = c.drift, pull = c.pull;
    c.kick = function (h) { kick.call(this, h); for (const b of [star, ...this.planets]) for (let k = 0; k < 3; k++) b.vel[k] += b.acc[k] * h; };
    c.drift = function (h) { drift.call(this, h); for (const b of [star, ...this.planets]) for (let k = 0; k < 3; k++) b.pos[k] += b.vel[k] * h; };
    c.addBodies = function () { bodies(this); };
    c.pull = function () { pull.call(this); this.addBodies(); };
    c.after = function () { gas(this, warm, rnd); feed(this, warm); if (this.steps % 8 === 0) collapse(this, warm); };
    c.step = async function () { const h = this.dt; this.kick(h / 2); this.drift(h); await this.pull(); this.kick(h / 2); this.steps++; this.after(); };
    return c;
  }
  const far = (b, star) => Math.hypot(b.pos[0] - star.pos[0], b.pos[1] - star.pos[1], b.pos[2] - star.pos[2]);
  const left = c => { let s = 0; for (let i = 0; i < c.count; i++) s += c.mass[c.ids[i]]; return s; };
  const hill = (c, p) => far(p, c.star) * Math.cbrt(p.mass / (3 * c.star.mass));
  function born(c, mass, pos, vel) { const p = { id: ++c.born, mass, pos: [...pos], vel: [...vel], acc: [0, 0, 0], t0: c.time }; c.planets.push(p); return p; }
  // Toomre Q = c_s Omega / (pi G Sigma) di tengah piringan; di bawah ~1 piringan runtuh sendiri.
  function toomre(c, warm) {
    let m = 0;
    for (let i = 0; i < c.count; i++) { const p = 3 * c.ids[i], r = Math.hypot(c.pos[p] - c.star.pos[0], c.pos[p + 1] - c.star.pos[1]); if (r > 20 && r < 30) m += c.mass[p / 3]; }
    const S = m / (Math.PI * (900 - 400)), W = Math.sqrt(G * c.star.mass / 25 ** 3);
    return m ? warm * 25 * W * W / (Math.PI * G * S) : Infinity;
  }

  // Bintang dan planet dihitung langsung ke setiap partikel, dengan aksi = reaksi.
  function bodies(c) {
    const { pos, acc, mass, ids, count, star, planets } = c, all = [star, ...planets], sqrt = Math.sqrt;
    for (const b of all) {
      const [X, Y, Z] = b.pos, m = G * b.mass, e = b === star ? .01 : (.25 * hill(c, b)) ** 2 + .003;
      let ax = 0, ay = 0, az = 0;
      b.soft = e;
      for (let i = 0; i < count; i++) {
        const p = 3 * ids[i], x = X - pos[p], y = Y - pos[p + 1], z = Z - pos[p + 2], r2 = x * x + y * y + z * z + e, f = 1 / (r2 * sqrt(r2)), g = m * f, w = G * mass[ids[i]] * f;
        acc[p] += g * x; acc[p + 1] += g * y; acc[p + 2] += g * z;
        ax -= w * x; ay -= w * y; az -= w * z;
      }
      b.acc[0] = ax; b.acc[1] = ay; b.acc[2] = az;
    }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const A = all[i], B = all[j], d = [0, 1, 2].map(k => B.pos[k] - A.pos[k]), r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 + (i ? .01 : 0), f = G / (r2 * sqrt(r2));
      for (let k = 0; k < 3; k++) { A.acc[k] += f * B.mass * d[k]; B.acc[k] -= f * A.mass * d[k]; }
    }
  }

  // Gas: laju putar rata-rata per cincin dihitung dari tarikan radial yang sebenarnya.
  function gas(c, warm, rnd) {
    const { pos, vel, acc, ids, count, star, dt } = c, sum = new Float64Array(BINS), num = new Float64Array(BINS), lo = Math.log(INNER), wide = Math.log(OUTER / INNER) / BINS;
    const bin = r => Math.min(BINS - 1, Math.max(0, Math.floor((Math.log(r) - lo) / wide)));
    for (let i = 0; i < count; i++) {
      const p = 3 * ids[i], x = pos[p] - star.pos[0], y = pos[p + 1] - star.pos[1], r = Math.sqrt(x * x + y * y), b = bin(r);
      sum[b] -= (acc[p] * x + acc[p + 1] * y) * r * r / r; num[b]++;       // v^2 r = -a_r r^2, hampir tetap di tiap cincin
    }
    const GM = i => num[i] > 20 ? Math.min(2, Math.max(.7, sum[i] / num[i] / (G * star.mass))) * G * star.mass : G * star.mass;
    const table = Array.from({ length: BINS }, (_, i) => GM(i));
    let a = 0, b = 0;                  // normal(): dua angka sekali hitung
    const two = () => { const q = Math.sqrt(-2 * Math.log(1 - rnd())), t = 2 * Math.PI * rnd(); a = q * Math.cos(t); b = q * Math.sin(t); };
    for (let i = 0; i < count; i++) {
      const p = 3 * ids[i], x = pos[p] - star.pos[0], y = pos[p + 1] - star.pos[1], r = Math.sqrt(x * x + y * y);
      const v = Math.sqrt(table[bin(r)] / r), k = Math.exp(-dt * v / (r * BETA)), s = warm * v * Math.sqrt(1 - k * k);
      const ux = star.vel[0] - v * y / r, uy = star.vel[1] + v * x / r, uz = star.vel[2];
      two();
      vel[p] = ux + (vel[p] - ux) * k + s * a; vel[p + 1] = uy + (vel[p + 1] - uy) * k + s * b;
      two();
      vel[p + 2] = uz + (vel[p + 2] - uz) * k + s * a;
    }
  }

  // Bintang dan planet menelan partikel yang masuk jangkauannya dan terikat. Gerak
  // termal (3 c_s^2) tidak ikut dihitung: gas yang jatuh mendingin sambil memancar.
  function swallow(b, m, x, v) {
    const M = b.mass + m;
    for (let k = 0; k < 3; k++) { b.pos[k] = (b.mass * b.pos[k] + m * x[k]) / M; b.vel[k] = (b.mass * b.vel[k] + m * v[k]) / M; }
    b.mass = M;
  }
  function feed(c, warm) {
    const { pos, vel, mass, ids, star } = c, eat = c.planets.map(p => ({ p, r2: Math.max(.06, FEED * hill(c, p)) ** 2, calm: 3 * warm * warm * G * star.mass / far(p, star) }));
    let n = 0;
    next: for (let i = 0; i < c.count; i++) {
      const q = ids[i], o = 3 * q, x = [pos[o], pos[o + 1], pos[o + 2]], v = [vel[o], vel[o + 1], vel[o + 2]], r2 = (x[0] - star.pos[0]) ** 2 + (x[1] - star.pos[1]) ** 2;
      if (r2 < INNER ** 2) { swallow(star, mass[q], x, v); c.fallen += mass[q]; hide(c, q); continue; }
      if (r2 > OUTER ** 2) { hide(c, q); continue; }
      for (const { p, r2, calm } of eat) {
        const a = x[0] - p.pos[0], b = x[1] - p.pos[1], d = x[2] - p.pos[2], dd = a * a + b * b + d * d;
        if (dd > r2) continue;
        const vv = (v[0] - p.vel[0]) ** 2 + (v[1] - p.vel[1]) ** 2 + (v[2] - p.vel[2]) ** 2;
        if (.5 * (vv - calm) > G * p.mass / Math.sqrt(dd + p.soft)) continue;
        swallow(p, mass[q], x, v); hide(c, q); continue next;
      }
      ids[n++] = q;
    }
    c.count = n;
    // Planet yang berpapasan sangat dekat bergabung; yang sampai ke tepi dalam jatuh ke bintang.
    for (let i = 0; i < c.planets.length; i++) for (let j = i + 1; j < c.planets.length; j++) {
      let A = c.planets[i], B = c.planets[j];
      const d = Math.hypot(...A.pos.map((x, k) => x - B.pos[k])), v2 = A.vel.reduce((s, x, k) => s + (x - B.vel[k]) ** 2, 0), R = .5 * Math.max(hill(c, A), hill(c, B));
      if (d > R || .5 * v2 > G * (A.mass + B.mass) / Math.max(d, .02)) continue;
      if (B.mass > A.mass) [A, B] = [B, A];
      swallow(A, B.mass, B.pos, B.vel);
      c.events.push({ kind: 'merge', id: A.id, lost: B.id, time: c.time });
      c.planets.splice(c.planets.indexOf(B), 1); i = -1; break;
    }
    for (const p of [...c.planets]) if (far(p, star) < INNER) { swallow(star, p.mass, p.pos, p.vel); c.events.push({ kind: 'fall', id: p.id, time: c.time }); c.planets.splice(c.planets.indexOf(p), 1); }
  }
  function hide(c, q) { c.pos[3 * q] = c.pos[3 * q + 1] = c.pos[3 * q + 2] = 1e9; c.vel[3 * q] = c.vel[3 * q + 1] = c.vel[3 * q + 2] = 0; }

  // Gumpalan yang runtuh: simpul pohon berisi sekurangnya CLUMP partikel, lebih rapat
  // dari batas Roche 3,5 M / r^3, dan energi totalnya negatif.
  function collapse(c, warm) {
    if (c.planets.length >= PLANETS) return;
    const { tree, star } = c, { node, from, to, order } = tree;
    let best = null;
    for (let k = 0; k < tree.nodes; k++) {
      const n = to[k] - from[k];
      if (n < CLUMP || n > 6 * CLUMP) continue;
      const o = 6 * k, m = node[o + 3], w = node[o + 4], x = [node[o], node[o + 1], node[o + 2]], r = Math.hypot(...x.map((q, j) => q - star.pos[j])), rho = m / w ** 3;
      if (r < 1.5 * INNER || rho < 3.5 * star.mass / r ** 3 * 2 || best && rho < best.rho) continue;
      if (c.planets.some(p => Math.hypot(...x.map((q, j) => q - p.pos[j])) < Math.max(1.5, 3 * hill(c, p)))) continue;
      const v = [0, 0, 0];
      for (let i = from[k]; i < to[k]; i++) for (let j = 0; j < 3; j++) v[j] += c.mass[order[i]] * c.vel[3 * order[i] + j] / m;
      let T = 0;
      for (let i = from[k]; i < to[k]; i++) for (let j = 0; j < 3; j++) T += .5 * c.mass[order[i]] * (c.vel[3 * order[i] + j] - v[j]) ** 2;
      if (T > .6 * G * m * m / w) continue;
      best = { k, rho, m, x, v };
    }
    if (!best) return;
    const gone = new Set(order.subarray(from[best.k], to[best.k]));
    let n = 0;
    for (let i = 0; i < c.count; i++) if (gone.has(c.ids[i])) hide(c, c.ids[i]); else c.ids[n++] = c.ids[i];
    c.count = n;
    const p = born(c, best.m, best.x, best.v);
    c.events.push({ kind: 'born', id: p.id, mass: p.mass, time: c.time });
  }
  return { build, G, EARTH, R_OUT };
})();
if (typeof module !== 'undefined') module.exports = { Disk };
