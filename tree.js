// ============================================================
// GRAVITASI BARNES-HUT (Fase 7B). JavaScript murni: tidak mengenal Three.js, DOM,
// atau satuan. Dimuat di Web Worker oleh cloud-worker.js; engine utama tidak memakainya.
//
// Menghitung gaya antar semua pasangan butuh N^2 langkah. Di sini partikel dibagi ke
// kubus bertingkat (octree). Kubus yang jauh dianggap satu titik di pusat massanya bila
//   lebar kubus < theta x jarak
// sehingga biayanya sekitar N log N. Tarikannya tetap Newton dengan softening Plummer:
//   a = G sum m d / (d^2 + e_i^2 + e_j^2)^(3/2), e = softening tiap partikel
// Partikel yang berdekatan (kelompok) memakai satu daftar tarikan bersama.
// ============================================================
class Tree {
  constructor(n) {
    this.order = new Uint32Array(n); this.swap = new Uint32Array(n); this.oct = new Uint8Array(n);
    this.P = new Float64Array(5 * n);    // x, y, z, massa, e^2 menurut urutan pohon
    this.list = new Float64Array(4096);
    this.grow(2 * n + 64);
  }
  grow(size) {
    const old = this.node, next = this.next, from = this.from, to = this.to;
    this.node = new Float64Array(6 * size); this.next = new Int32Array(size); this.from = new Int32Array(size); this.to = new Int32Array(size);   // node: pusat massa, massa, lebar, e^2 rata-rata
    if (old) { this.node.set(old); this.next.set(next); this.from.set(from); this.to.set(to); }
    this.size = size;
  }

  // ids = partikel yang masih ada, count = jumlahnya.
  build(pos, mass, soft, ids, count) {
    const { order, P } = this, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++) {
      const p = order[i] = ids[i];
      for (let k = 0; k < 3; k++) { const x = pos[3 * p + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
    }
    this.count = count; this.nodes = 0; this.groups = []; this.pos = pos; this.mass = mass; this.soft = soft;
    if (count) this.split(0, count, (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 * 1.0001 + 1e-9, 0, false);
    for (let i = 0; i < count; i++) { const p = order[i], o = 5 * i; P[o] = pos[3 * p]; P[o + 1] = pos[3 * p + 1]; P[o + 2] = pos[3 * p + 2]; P[o + 3] = mass[p]; P[o + 4] = soft[p]; }
  }
  split(a, b, x, y, z, h, depth, inGroup) {
    if (this.nodes >= this.size) this.grow(this.size * 2);
    const me = this.nodes++, n = b - a, { pos, mass, soft, order } = this;
    this.from[me] = a; this.to[me] = b;
    if (!inGroup && (n <= Tree.GROUP || depth > 40)) { this.groups.push(a, b); inGroup = true; }
    let X = 0, Y = 0, Z = 0, M = 0, E = 0;
    if (n <= Tree.LEAF || depth > 40) {
      for (let i = a; i < b; i++) { const p = order[i], m = mass[p]; X += m * pos[3 * p]; Y += m * pos[3 * p + 1]; Z += m * pos[3 * p + 2]; M += m; E += m * soft[p]; }
      this.next[me] = -this.nodes;       // negatif: daun
    } else {
      const { swap, oct } = this, c = new Int32Array(9);
      for (let i = a; i < b; i++) { const p = 3 * order[i], o = +(pos[p] > x) | (pos[p + 1] > y) << 1 | (pos[p + 2] > z) << 2; oct[i] = o; c[o + 1]++; }
      for (let o = 0; o < 8; o++) c[o + 1] += c[o];
      const at = c.slice();
      for (let i = a; i < b; i++) swap[a + at[oct[i]]++] = order[i];
      for (let i = a; i < b; i++) order[i] = swap[i];
      const q = h / 2;
      for (let o = 0; o < 8; o++) if (c[o + 1] > c[o]) {
        const k = 6 * this.split(a + c[o], a + c[o + 1], x + (o & 1 ? q : -q), y + (o & 2 ? q : -q), z + (o & 4 ? q : -q), q, depth + 1, inGroup), N = this.node, m = N[k + 3];
        X += m * N[k]; Y += m * N[k + 1]; Z += m * N[k + 2]; M += m; E += m * N[k + 5];
      }
      this.next[me] = this.nodes;
    }
    const N = this.node, k = 6 * me;
    N[k] = M ? X / M : x; N[k + 1] = M ? Y / M : y; N[k + 2] = M ? Z / M : z; N[k + 3] = M; N[k + 4] = 2 * h; N[k + 5] = M ? E / M : 0;
    return me;
  }

  // Bagi pekerjaan: kelompok ke-[mulai, akhir) untuk bagian `part` dari `parts`.
  // Pohonnya sama di setiap worker, jadi hasilnya tidak bergantung pada jumlah worker.
  range(part, parts) {
    const g = this.groups, n = g.length / 2, cut = q => { let i = 0; while (i < n && g[2 * i] < this.count * q) i++; return i; };
    return [cut(part / parts), part + 1 === parts ? n : cut((part + 1) / parts)];
  }
  // Percepatan dan potensial (per G), menurut urutan pohon: out = [ax, ay, az, phi] x partikel.
  walk(theta, part = 0, parts = 1) {
    const { P, node, next, from, to, groups } = this, [g0, g1] = this.range(part, parts), t2 = theta * theta, sqrt = Math.sqrt;
    const first = g1 > g0 ? groups[2 * g0] : 0, last = g1 > g0 ? groups[2 * g1 - 1] : 0, out = new Float64Array(4 * (last - first));
    let list = this.list;
    for (let g = g0; g < g1; g++) {
      const a = groups[2 * g], b = groups[2 * g + 1];
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (let i = 5 * a; i < 5 * b; i += 5) {
        const x = P[i], y = P[i + 1], z = P[i + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      let n = 0;
      for (let k = 0; k < this.nodes;) {
        const o = 6 * k, x = node[o], y = node[o + 1], z = node[o + 2], w = node[o + 4], after = next[k];
        const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0, dy = y < y0 ? y0 - y : y > y1 ? y - y1 : 0, dz = z < z0 ? z0 - z : z > z1 ? z - z1 : 0;
        if (n + 5 * Tree.LEAF + 512 > list.length) { const more = new Float64Array(2 * list.length); more.set(list); this.list = list = more; }
        if (w * w < t2 * (dx * dx + dy * dy + dz * dz)) { list[n++] = x; list[n++] = y; list[n++] = z; list[n++] = node[o + 3]; list[n++] = node[o + 5]; k = after < 0 ? -after : after; }
        else if (after < 0) {
          const end = 5 * to[k];
          if (n + end - 5 * from[k] + 512 > list.length) { const more = new Float64Array(2 * (n + end)); more.set(list); this.list = list = more; }
          for (let i = 5 * from[k]; i < end; i++) list[n++] = P[i];
          k = -after;
        } else k++;
      }
      for (let i = a; i < b; i++) {
        const x = P[5 * i], y = P[5 * i + 1], z = P[5 * i + 2], e = P[5 * i + 4];
        let ax = 0, ay = 0, az = 0, phi = 0;
        for (let j = 0; j < n; j += 5) {
          const dx = list[j] - x, dy = list[j + 1] - y, dz = list[j + 2] - z, r2 = 1 / (dx * dx + dy * dy + dz * dz + e + list[j + 4]), q = list[j + 3] * sqrt(r2), f = q * r2;
          ax += f * dx; ay += f * dy; az += f * dz; phi -= q;
        }
        const o = 4 * (i - first);
        out[o] = ax; out[o + 1] = ay; out[o + 2] = az; out[o + 3] = phi + P[5 * i + 3] / sqrt(2 * e);   // tanpa dirinya sendiri
      }
    }
    return { first, out };
  }
}
Tree.LEAF = 8; Tree.GROUP = 32;

// Kumpulan partikel yang dilangkahkan dengan leapfrog kick-drift-kick (setara aljabar
// dengan Velocity Verlet). Gaya pohonnya dihitung fungsi `pull`, yang boleh asinkron.
class Cloud {
  constructor(n, { G, dt, eps, theta = .8 }) {
    this.n = n; this.G = G; this.dt = dt; this.theta = theta;
    this.pos = new Float64Array(3 * n); this.vel = new Float64Array(3 * n); this.acc = new Float64Array(3 * n); this.phi = new Float64Array(n);
    this.mass = new Float64Array(n); this.soft = new Float64Array(n).fill(eps * eps);
    this.ids = Uint32Array.from({ length: n }, (_, i) => i); this.count = n;
    this.tree = new Tree(n); this.steps = 0;
  }
  get time() { return this.steps * this.dt; }
  // Terapkan bagian hasil walk() ke partikelnya.
  take({ first, out }) {
    const { order } = this.tree, { acc, phi, G } = this;
    for (let i = 0; i < out.length; i += 4) { const p = order[first + i / 4]; acc[3 * p] = G * out[i]; acc[3 * p + 1] = G * out[i + 1]; acc[3 * p + 2] = G * out[i + 2]; phi[p] = G * out[i + 3]; }
  }
  pull() { this.tree.build(this.pos, this.mass, this.soft, this.ids, this.count); this.take(this.tree.walk(this.theta)); }
  async settle() { await this.pull(); }
  kick(h) { const { vel, acc, ids, count } = this; for (let i = 0; i < count; i++) { const p = 3 * ids[i]; vel[p] += acc[p] * h; vel[p + 1] += acc[p + 1] * h; vel[p + 2] += acc[p + 2] * h; } }
  drift(h) { const { pos, vel, ids, count } = this; for (let i = 0; i < count; i++) { const p = 3 * ids[i]; pos[p] += vel[p] * h; pos[p + 1] += vel[p + 1] * h; pos[p + 2] += vel[p + 2] * h; } }
  async step() { const h = this.dt; this.kick(h / 2); this.drift(h); await this.pull(); this.kick(h / 2); this.steps++; }
  energy() {
    let T = 0, U = 0;
    for (let i = 0; i < this.count; i++) { const p = this.ids[i], v = this.vel, m = this.mass[p]; T += .5 * m * (v[3 * p] ** 2 + v[3 * p + 1] ** 2 + v[3 * p + 2] ** 2); U += .5 * m * this.phi[p]; }
    return T + U;
  }
  momentum() { const s = [0, 0, 0]; for (let i = 0; i < this.count; i++) { const p = this.ids[i]; for (let k = 0; k < 3; k++) s[k] += this.mass[p] * this.vel[3 * p + k]; } return s; }
}

// Bilangan acak berbasis kode: kode yang sama selalu memberi hasil yang sama.
const Dice = {
  hash(text) { let h = 2166136261; for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; },
  from(text) {                           // mulberry32
    let s = Dice.hash(text);
    const next = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    next.range = (a, b) => a + (b - a) * next();
    next.log = (a, b) => a * (b / a) ** next();
    next.normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
    next.rayleigh = s => s * Math.sqrt(-2 * Math.log(1 - next()));
    next.pick = list => list[Math.floor(next() * list.length)];
    return next;
  }
};
if (typeof module !== 'undefined') module.exports = { Tree, Cloud, Dice };
