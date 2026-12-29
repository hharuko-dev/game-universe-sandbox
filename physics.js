// ============================================================
// PHYSICS ENGINE. JavaScript murni: tidak mengenal Three.js, DOM, atau piksel.
// Satuan: AU, massa Matahari, tahun Julian (365,25 hari).
// Semua benda saling menarik. Planet dan satelitnya (benda dengan `host`) membentuk satu
// kelompok: gaya di dalam kelompok dihitung tanpa softening dengan langkah yang lebih
// halus, gaya antarkelompok dengan langkah biasa. Keduanya Velocity Verlet (r-RESPA),
// dan tiap pasangan dihitung sekali, jadi aksi selalu sama dengan reaksi.
// ============================================================
const Physics = (() => {
  const G = 4 * Math.PI ** 2;          // AU^3 / (Msun yr^2)
  const DAYS_PER_YEAR = 365.25;
  const STATE = ['pos', 'vel', 'acc', 'prev', 'from'];  // larik x,y,z per benda
  const TICKS = 16384;                 // langkah dt boleh dipecah sampai 1/16384
  // Puing, serta pasangan objek kompak, bisa saling mengitari sangat rapat. Hanya untuk
  // pasangan itu gaya jarak dekatnya dihaluskan, supaya langkahnya tidak mengecil tanpa batas.
  const ROUGH2 = .005 ** 2;
  // Benda utuh dengan puing yang baru lepas darinya: softening-nya mengikuti ukuran pasangan itu
  // (sekian kali jumlah radius), jadi tarikannya sudah hampir penuh begitu puing menjauh.
  const NEAR = 8;
  const LOOSE = 1e-9;                  // lebih ringan dari ini (2x Ceres) dianggap batuan lepas
  // Contoh serpihan kecil dari satu tabrakan: jumlah, radius terkecil dan terbesar (AU),
  // dan batas seluruh pecahan di simulasi supaya biayanya terjaga.
  const CHIPS = 16, CHIP_MIN = 40 / 1.496e11, CHIP_MAX = 1.5e5 / 1.496e11, FRAGMENTS_MAX = 120;
  const SAFE = 1 / 20;                 // sub-step <= 1/20 waktu jatuh bebas pasangan
  const PASCAL = 1.496e11 * (DAYS_PER_YEAR * 86400) ** 2 / 1.989e30;  // 1 Pa dalam Msun/(AU yr^2)
  const SPIN_AFTER = 0.8;              // putaran sisa setelah pecah, terhadap ambang
  const PER_TURN = 96;                 // langkah dalam kelompok, per putaran satelit terdalam
  const TUG_EPS2 = .05 ** 2;           // softening medan tarik/dorong dari pengguna, AU^2
  const PAIRS = [1, .55, .8, .4, .65, .3];  // massa relatif pasangan fragmen
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // Kecepatan sudut kritis (rad/tahun) bola berkerapatan seragam: di ekuator,
  // gaya sentrifugal sama dengan gravitasi permukaan ditambah kohesi sigma.
  //   w^2 = G M / R^3 + sigma / (rho R^2)
  const spinLimit = ({ mass, radius, cohesion }) =>
    Math.sqrt(G * mass / radius ** 3 + 4 * Math.PI / 3 * cohesion * PASCAL * radius / mass);
  const spinRate = b => Math.hypot(...b.spin);

  class NBody {
    constructor({ softening = 1e-5, dt = 0.001 } = {}) {
      this.eps2 = softening ** 2;
      this.dt = dt;                    // langkah tetap, tahun
      this.fission = true;             // benda pecah bila putarannya melewati ambang
      this.impacts = true;             // panas, kawah, puing, dan piringan saat tabrakan
      this.drag = true;                // benda kecil diperlambat dan dibakar atmosfer planet (atmosphere.js)
      this.maxBodies = 320;            // batas jumlah benda saat membuat fragmen
      this.gain = 1;                   // kuat gravitasi antarbenda terhadap nilai aslinya (1 = nyata)
      this.arrow = 1;                  // -1 = waktu mundur: `vel` dibalik, `spin` tetap putaran sebenarnya
      this.collisions = true;          // false = benda saling menembus, lihat overlap()
      this.tug = null;                 // medan luar dari alat Tarik/Dorong: { pos, mass }, mass < 0 = mendorong
      this.clear();
    }

    clear() {
      this.bodies = [];                // { id, name, mass, radius, spin, cohesion, host, air }
      this.rings = [];                 // cincin buatan (rings.js); partikel uji tanpa massa
      this.belt = null;                // batuan sabuk (belt.js); ditarik dan menarik balik benda
      this.group = new Int32Array(0);  // indeks planet pusat kelompok tiap benda, atau -1
      this.kindOf = new Uint8Array(64); this.wide = new Float64Array(64);   // larik kerja, dipakai ulang tiap langkah
      this.pacing = new Map();         // id planet -> waktu putar terpendek di kelompoknya (tahun)
      // spin = vektor kecepatan sudut (rad/tahun), cohesion dalam Pa. Larik spin
      // selalu diganti, tidak pernah diubah isinya, jadi aman dipakai bersama salinan.
      for (const k of STATE) this[k] = new Float64Array(0);
      // prev = posisi satu langkah dt sebelumnya, from = awal sub-step terakhir
      this.steps = 0;                  // jumlah langkah dt
      this.subSteps = 0;               // jumlah sub-step Verlet
    }

    get time() { return this.steps * this.dt; }

    // Salinan state yang berdiri sendiri: melangkahkannya tidak menyentuh
    // simulasi asal. `keep` menyaring benda yang ikut disalin.
    clone(keep = () => true) {
      const c = new NBody({ dt: this.dt });
      for (const k of ['eps2', 'steps', 'reach', 'skin', 'local', 'fission', 'impacts', 'drag', 'maxBodies', 'gain', 'arrow', 'collisions']) c[k] = this[k];
      const kept = this.bodies.map(b => keep(b));
      c.bodies = this.bodies.filter((_, i) => kept[i]).map(b => ({ ...b, near: b.near && new Set(b.near), craters: b.craters?.map(x => ({ ...x })) }));
      for (const k of STATE) c[k] = this[k].filter((_, n) => kept[Math.floor(n / 3)]);
      c.regroup();
      c.computeAcc();
      return c;
    }

    add({ id, name, mass, radius, pos, vel, spin = [0, 0, 0], cohesion = 0, fragment = false, host, air, compact, pinned, from }) {
      this.bodies.push({ id, name, mass, radius, spin, cohesion, fragment, host, air });
      if (pinned) this.bodies.at(-1).pinned = true;
      if (from) this.bodies.at(-1).from = from;             // induk pecahan
      if (compact) this.bodies.at(-1).compact = compact;   // lubang hitam atau pulsar (compact.js)
      this.pos = Float64Array.of(...this.pos, ...pos);
      this.vel = Float64Array.of(...this.vel, ...vel);
      this.prev = Float64Array.of(...this.prev, ...pos);
      this.from = Float64Array.of(...this.from, ...pos);
      this.acc = new Float64Array(this.pos.length);
      this.regroup();
      this.computeAcc();
    }

    remove(id) {
      const i = this.bodies.findIndex(b => b.id === id);
      if (i < 0) return;
      this.bodies.splice(i, 1);
      for (const k of STATE)
        this[k] = this[k].filter((_, n) => Math.floor(n / 3) !== i);
      this.regroup();
      this.computeAcc();
    }

    // Saat tabrakan dimatikan, dua benda yang saling menembus ditarik seperti di dalam bola
    // berkerapatan seragam: gayanya turun lurus menuju nol di pusat, jadi tidak ada singularitas.
    // Mengembalikan kuadrat jarak tempat gaya itu mulai berlaku.
    overlap(A, B) { return Math.max(A.radius + B.radius, A.compact || B.compact ? 1e-3 : 0) ** 2; }

    // a_i = G * sum_j m_j (r_j - r_i) / (|r_j - r_i|^2 + eps^2)^(3/2)
    // Tiap pasangan dihitung sekali, jadi gaya aksi = reaksi.
    computeAcc() {
      const { pos, acc, bodies, eps2, group, tug, gain } = this, n = bodies.length, g = G * gain, ghost = !this.collisions;
      const kind = this.kinds();
      acc.fill(0);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (group[i] >= 0 && group[i] === group[j]) continue;      // dihitung di cruise()
        const a = 3 * i, b = 3 * j;
        const dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
        const d2 = dx * dx + dy * dy + dz * dz + (kind[i] + kind[j] > 1 ? this.rough(bodies[i], bodies[j], kind[i] + kind[j]) : eps2);
        const R2 = ghost ? this.overlap(bodies[i], bodies[j]) : 0;
        const f = d2 < R2 ? g / (R2 * Math.sqrt(R2)) : g / (d2 * Math.sqrt(d2));
        const fi = f * bodies[j].mass, fj = f * bodies[i].mass;
        acc[a] += fi * dx; acc[a + 1] += fi * dy; acc[a + 2] += fi * dz;
        acc[b] -= fj * dx; acc[b + 1] -= fj * dy; acc[b + 2] -= fj * dz;
      }
      if (tug) for (let i = 0; i < n; i++) {
        const a = 3 * i, x = tug.pos[0] - pos[a], y = tug.pos[1] - pos[a + 1], z = tug.pos[2] - pos[a + 2];
        const f = G * tug.mass * (x * x + y * y + z * z + TUG_EPS2) ** -1.5;
        acc[a] += f * x; acc[a + 1] += f * y; acc[a + 2] += f * z;
      }
      bodies.forEach((b, i) => { if (b.pinned) acc.fill(0, 3 * i, 3 * i + 3); });   // ditahan pengguna
    }

    // ---------- Kelompok planet dan satelit ----------
    // Satelit butuh langkah jauh lebih halus daripada planet, jadi ia dihitung di kelompoknya
    // sendiri, dengan softening nol. Singularitas dicegah karena pasangan ini bertabrakan pada
    // radius asli R1 + R2. Mengembalikan true bila ada satelit yang lepas: planetnya hilang,
    // atau jaraknya melewati radius Hill. Setelah itu ia benda biasa.
    regroup() {
      const { bodies } = this, n = bodies.length, group = this.group = new Int32Array(n).fill(-1);
      let freed = false, top = -1;
      for (let j = 0; j < n; j++) {
        const b = bodies[j];
        if (!b.host) continue;
        const i = bodies.findIndex(x => x.id === b.host);
        if (top < 0) top = heaviest(this);
        const hill = i < 0 ? 0 : i === top ? Infinity : this.distance(i, top) * Math.cbrt(bodies[i].mass / (3 * bodies[top].mass));
        if (i < 0 || i === j || bodies[i].host || this.distance(i, j) > hill) { b.host = undefined; freed = true; this.loosen(j); this.onFree?.({ body: b, time: this.time }); continue; }
        group[i] = i; group[j] = i;
      }
      return freed;
    }
    // Benda yang gambarnya sudah bersentuhan saat lepas dianggap belum terpisah.
    loosen(j) {
      const me = this.bodies[j];
      this.bodies.forEach((b, i) => {
        if (b === me || this.distance(i, j) > 1.5 * this.range(b, me)) return;
        (me.near ??= new Set()).add(b.id); (b.near ??= new Set()).add(me.id);
      });
    }

    // Gaya Newton murni antaranggota satu kelompok (indeks `list`), ditulis ke `out`.
    pull(list, out) {
      const { pos, bodies } = this, g = G * this.gain, ghost = !this.collisions;
      out.fill(0);
      for (let m = 0; m < list.length; m++) for (let n = m + 1; n < list.length; n++) {
        const a = 3 * list[m], b = 3 * list[n], x = pos[b] - pos[a], y = pos[b + 1] - pos[a + 1], z = pos[b + 2] - pos[a + 2];
        const near2 = x * x + y * y + z * z, r2 = ghost ? Math.max(near2, this.overlap(bodies[list[m]], bodies[list[n]])) : near2, f = g / (r2 * Math.sqrt(r2)), fm = f * bodies[list[n]].mass, fn = f * bodies[list[m]].mass;
        out[3 * m] += fm * x; out[3 * m + 1] += fm * y; out[3 * m + 2] += fm * z;
        out[3 * n] -= fn * x; out[3 * n + 1] -= fn * y; out[3 * n + 2] -= fn * z;
      }
      list.forEach((i, m) => { if (bodies[i].pinned) out.fill(0, 3 * m, 3 * m + 3); });
    }
    // Waktu putar terpendek di kelompok: orbit melingkar di titik terdekat tiap pasangan,
    // paling dekat di jarak sentuhnya. Hanya diganti bila berubah lebih dari 25%, supaya
    // langkahnya tetap dan energinya tidak merambat.
    tempo(host, list) {
      const { pos, vel, bodies } = this, g = G * this.gain;
      let q = Infinity;
      for (let m = 0; m < list.length; m++) for (let n = m + 1; n < list.length; n++) {
        const i = list[m], j = list[n], a = 3 * i, b = 3 * j, mu = g * (bodies[i].mass + bodies[j].mass);
        const p = [0, 1, 2].map(k => pos[b + k] - pos[a + k]), v = [0, 1, 2].map(k => vel[b + k] - vel[a + k]);
        const r = Math.hypot(...p), v2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2, rv = p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
        let near = r;
        if (mu > 0 && m === 0 && (rv < 0 || v2 < 2 * mu / r)) { const h2 = Math.max(0, r * r * v2 - rv * rv); near = Math.min(r, h2 / (mu * (1 + Math.sqrt(Math.max(0, 1 + (v2 - 2 * mu / r) * h2 / (mu * mu)))))); }
        q = Math.min(q, 2 * Math.PI * Math.sqrt(Math.max(near, bodies[i].radius + bodies[j].radius) ** 3 / mu));
      }
      const was = this.pacing.get(host);
      if (was && Math.abs(q / was - 1) < .25) return was;
      this.pacing.set(host, q);
      return q;
    }
    // Geser satu kelompok sejauh dt dengan Velocity Verlet berlangkah halus.
    cruise(host, dt) {
      const at = this.bodies.findIndex(b => b.id === host);
      let list = [at, ...this.bodies.map((_, i) => i).filter(i => i !== at && this.group[i] === at)], left = dt;
      while (list.length > 1 && left > 0) {
        const { pos, vel, bodies } = this, n = Math.min(4000, Math.max(1, Math.ceil(left * PER_TURN / this.tempo(host, list)))), h = left / n, acc = new Float64Array(3 * list.length);
        let hit = null, k = 0;
        this.pull(list, acc);
        while (k < n && !hit) {
          list.forEach((i, m) => { for (let a = 0; a < 3; a++) { vel[3 * i + a] += acc[3 * m + a] * h / 2; pos[3 * i + a] += vel[3 * i + a] * h; } });
          this.pull(list, acc);
          list.forEach((i, m) => { for (let a = 0; a < 3; a++) vel[3 * i + a] += acc[3 * m + a] * h / 2; });
          k++;
          hit = this.contact(list);
        }
        if (!hit) return;
        left = k < n ? left - k * h : 0;
        const others = new Set(bodies.filter((_, i) => !list.includes(i)).map(b => b.id));
        for (const i of list) for (let a = 3 * i; a < 3 * i + 3; a++) this.from[a] = pos[a];
        const kept = this.join(...hit);  // bisa menghapus benda atau menambah puing dan fragmen
        const root = this.bodies.findIndex(b => b.id === (kept.host ?? kept.id)), rest = this.bodies.map((_, i) => i).filter(i => !others.has(this.bodies[i].id));
        host = this.bodies[root]?.id;
        list = root < 0 ? [] : [root, ...rest.filter(i => i !== root && this.group[i] === root)];
        for (const i of rest) if (!list.includes(i)) for (let a = 3 * i; a < 3 * i + 3; a++) this.pos[a] += this.vel[a] * left;
      }
      for (const i of list) for (let a = 3 * i; a < 3 * i + 3; a++) this.pos[a] += this.vel[a] * left;
    }
    contact(list) {
      if (!this.collisions) return null;
      const { pos, bodies } = this;
      for (let m = 0; m < list.length; m++) for (let n = m + 1; n < list.length; n++) {
        const i = list[m], j = list[n], A = bodies[i], B = bodies[j], d = [0, 1, 2].map(k => pos[3 * j + k] - pos[3 * i + k]), r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
        const R = Math.max(this.entering(A, B) || A.radius + B.radius, Compact.tearing(A, B));
        if (A.near?.has(B.id)) { if (r2 > R * R) { A.near.delete(B.id); B.near?.delete(A.id); } continue; }
        if (r2 <= R * R) return [i, j, d];
      }
      return null;
    }
    // Dua benda bersentuhan. Mengembalikan benda yang bertahan.
    join(i, j, touch) {
      const pair = [this.bodies[i], this.bodies[j]];
      if (this.entering(...pair)) this.enterAir(i, j, touch); else this.merge(i, j, touch);
      return pair.filter(b => this.bodies.includes(b)).reduce((a, b) => b.mass > a.mass ? b : a);
    }
    same(A, B) { return !!A.host && (A.host === B.id || A.host === B.host) || !!B.host && B.host === A.id; }
    // 4 = puing, 1 = objek kompak, 0 = lainnya; lihat rough().
    kinds() {
      const { bodies } = this, out = this.kindOf.length < bodies.length ? this.kindOf = new Uint8Array(bodies.length + 64) : this.kindOf;
      for (let i = 0; i < bodies.length; i++) out[i] = bodies[i].fragment ? 4 : bodies[i].compact ? 1 : 0;
      return out;
    }
    // Pasangan yang gaya jarak dekatnya dihaluskan: sesama puing, sesama objek kompak, dan
    // puing dengan induknya selama belum terpisah. Puing yang lewat di dekat planet lain
    // ditarik penuh. `sum` = jumlah kinds() keduanya.
    // Mengembalikan kuadrat softening-nya.
    rough(A, B, sum) { return sum === 4 ? A.near?.has(B.id) ? Math.max(this.eps2, Math.min(ROUGH2, (NEAR * (A.radius + B.radius)) ** 2)) : this.eps2 : sum > 1 ? ROUGH2 : this.eps2; }
    softening2(A, B) {
      const kind = b => b.fragment ? 4 : b.compact ? 1 : 0;
      return this.same(A, B) ? 0 : this.rough(A, B, kind(A) + kind(B));
    }
    // Puing dan batuan ringan tidak bisa melempar atau dilempar secara berarti dari dalam
    // gambar planet, jadi ia menabrak kulitnya: skin(), yang bisa lebih lebar dari reach().
    loose(b) { return !!b.fragment || b.mass < LOOSE; }
    shell(planet, small) { return planet.host ? planet.radius : small.host && this.loose(planet) ? this.local(planet, small) : this.loose(small) && !this.loose(planet) ? Math.max(this.skin(planet), this.reach(planet)) : this.touchRadius(planet); }
    range(A, B) { return this.shell(A, B) + this.shell(B, A); }
    // Satelit digambar lebih jauh dari planetnya, jadi batas tabrakannya selalu radius asli.
    touchRadius(b) { return b.host ? b.radius : this.reach(b); }

    // Velocity Verlet. Setengah tendangan kecepatan sebelum dan sesudah
    // setara aljabar dengan v += (a_lama + a_baru) / 2 * dt.
    verlet(dt) {
      const { pos, vel, acc, group, bodies } = this, h = dt / 2;
      for (let k = 0; k < pos.length; k++) {
        vel[k] += acc[k] * h;
        if (group[(k / 3) | 0] < 0) pos[k] += vel[k] * dt;         // r + v dt + a dt^2 / 2
      }
      const hosts = bodies.filter((_, i) => group[i] === i).map(b => b.id);
      for (const id of hosts) if (this.bodies.some((b, i) => b.id === id && this.group[i] === i)) this.cruise(id, dt);
      this.computeAcc();
      for (let k = 0; k < this.vel.length; k++) this.vel[k] += this.acc[k] * h;
      this.subSteps++;
    }

    // Satu langkah dt. Bila ada pasangan yang akan berdekatan, dt dipecah
    // menjadi sub-step yang lebih kecil; rumus Verlet-nya sama. Tabrakan
    // diperiksa pada setiap sub-step, setelah Verlet selesai.
    step() {
      this.prev.set(this.pos);
      this.belt?.begin(this, this.dt);
      this.bodies.forEach((b, i) => { if (b.pinned) this.vel.fill(0, 3 * i, 3 * i + 3); });
      if (this.bodies.some(b => b.host) && this.regroup()) this.computeAcc();
      for (let done = 0; done < TICKS;) {
        const n = this.safeTicks(done ? done & -done : TICKS);
        this.from.set(this.pos);
        this.verlet(this.dt * (n / TICKS));
        this.collide();
        done += n;
      }
      this.belt?.finish(this, this.dt);
      if (this.rings.length) this.rings = this.rings.filter(r => r.step(this));
      this.steps++;
      for (const b of this.bodies) if (b.heat || b.craters) Impacts.cool(b, this.dt);
      if (this.fission) this.cohere();
    }

    // Periksa batas kohesi. Fragmen tidak pecah lagi, supaya tidak berantai.
    cohere() {
      for (let i = 0, n = this.bodies.length; i < n; i++) {
        const b = this.bodies[i];
        if (!b.compact && !b.fragment && (b.spin[0] || b.spin[1] || b.spin[2]) && spinRate(b) > spinLimit(b)) this.break(i);
      }
    }

    // Pecah: inti di tengah dan pasangan fragmen berseberangan di bidang ekuator,
    // pada jarak d dari poros, terlempar dengan kecepatan w x r. Makin jauh
    // melampaui ambang, makin besar bagian massa f yang lepas (20% sampai 85%).
    // Semua sisa berputar 0,8 x ambang; d dipilih agar momentum sudut total tetap:
    //   2/5 M R^2 w = f M d^2 w + jumlah(2/5 m r^2) 0,8 w_ambang
    // Massa, pusat massa, dan momentum linear juga kekal; energi kinetik tidak naik.
    // Tidak ada bilangan acak, jadi salinan untuk prediksi pecah dengan cara sama.
    break(i) {
      if (this.bodies[i].disk) {       // piringan ikut buyar, momentum sudutnya kembali ke benda
        this.foldDisk(this.bodies[i]);
        if (spinRate(this.bodies[i]) <= spinLimit(this.bodies[i])) return;
      }
      const b = this.bodies[i], w = spinRate(b), limit = spinLimit(b), { mass: M, radius: R } = b;
      const parts = PAIRS.slice(0, Math.max(0, this.maxBodies - this.bodies.length) >> 1);
      if (!parts.length) return;
      const f = .2 + .65 * Math.min(1, w / limit - 1), sum = parts.reduce((a, x) => a + x);
      const share = parts.map(x => f * x / (2 * sum));
      const S = (1 - f) ** (5 / 3) + 2 * share.reduce((a, x) => a + x ** (5 / 3), 0);
      const d = R * Math.sqrt(.4 * (1 - SPIN_AFTER * S * limit / w) / f);
      const axis = b.spin.map(x => x / w), spin = axis.map(x => x * SPIN_AFTER * limit);
      const least = axis.map(Math.abs), k0 = least.indexOf(Math.min(...least));
      let u = cross(axis, [0, 1, 2].map(k => +(k === k0)));
      u = u.map(x => x / Math.hypot(...u));
      const v = cross(axis, u), at = key => [...this[key].subarray(3 * i, 3 * i + 3)];
      const pos = at('pos'), vel = at('vel'), prev = at('prev'), from = at('from'), ids = [b.id], step = this.steps;
      b.mass = M * (1 - f);
      b.radius = R * Math.cbrt(1 - f);
      b.spin = spin;
      share.forEach((q, n) => {
        const angle = step * 2.4 + Math.PI * (n + .3 * (n % 2)) / parts.length;
        const out = u.map((x, k) => x * Math.cos(angle) + v[k] * Math.sin(angle)), side = cross(axis, out);
        for (const sign of [1, -1]) {
          const id = `${b.id}~${step}-${ids.length}`;
          ids.push(id);
          this.add({ id, name: `Fragmen ${b.name} ${ids.length - 1}`, mass: M * q, radius: R * Math.cbrt(q),
            pos: pos.map((x, k) => x + sign * d * out[k]), vel: vel.map((x, k) => x + sign * w * d * side[k] * this.arrow),
            spin, cohesion: b.cohesion, fragment: true, from: b.id });
          this.prev.set(prev, this.prev.length - 3);   // tampak keluar dari induknya
          this.from.set(from, this.from.length - 3);
        }
      });
      // Pecahan bermula saling berhimpit: tabrakan antar mereka baru dihitung
      // setelah sempat terpisah sejauh jangkauan tabrakannya.
      for (const x of this.bodies) if (ids.includes(x.id)) x.near = new Set([...x.near ?? [], ...ids.filter(id => id !== x.id)]);
      this.onBreak?.({ body: b, fragments: ids.slice(1), ratio: w / limit, time: this.time });
    }

    // Sub-step terbesar (dalam 1/16384 dt) yang aman untuk semua pasangan:
    // h <= SAFE * sqrt((d^2 + eps^2)^(3/2) / (G (m_i + m_j))), dengan d jarak
    // terdekat pasangan itu selama h bila bergerak lurus.
    safeTicks(ticks) {
      const { pos, vel, bodies, dt, group, tug } = this, unit = dt / TICKS, kind = this.kinds(), g = G * this.gain, ghost = !this.collisions;
      if (tug) while (ticks > 1 && (ticks * unit) ** 2 > SAFE * SAFE * TUG_EPS2 ** 1.5 / (G * Math.abs(tug.mass))) ticks /= 2;
      for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
        if (group[i] >= 0 && group[i] === group[j]) continue;      // punya langkahnya sendiri
        const a = 3 * i, b = 3 * j, eps2 = kind[i] + kind[j] > 1 ? this.rough(bodies[i], bodies[j], kind[i] + kind[j]) : this.eps2;
        const x = pos[b] - pos[a], y = pos[b + 1] - pos[a + 1], z = pos[b + 2] - pos[a + 2];
        const u = vel[b] - vel[a], v = vel[b + 1] - vel[a + 1], w = vel[b + 2] - vel[a + 2];
        const rr = x * x + y * y + z * z, rv = x * u + y * v + z * w, vv = u * u + v * v + w * w;
        const k = SAFE * SAFE / (g * (bodies[i].mass + bodies[j].mass)), R2 = ghost ? this.overlap(bodies[i], bodies[j]) : 0;
        if ((ticks * unit) ** 2 <= k * eps2 * Math.sqrt(eps2)) continue;  // terlalu ringan untuk berpengaruh
        for (; ticks > 1; ticks /= 2) {
          const h = ticks * unit, t = rv < 0 ? Math.min(h, -rv / vv) : 0;
          const d2 = Math.max(R2, Math.max(0, rr + t * (2 * rv + t * vv)) + eps2);
          // yang menembus benda lain lewat sangat cepat: langkahnya 6 kali lebih rapat supaya energinya terjaga
          if (h * h <= (d2 < 900 * R2 ? k / 36 : k) * d2 * Math.sqrt(d2)) break;
        }
      }
      return ticks;
    }

    // Jangkauan tabrakan sebuah benda (AU). Bawaannya radius fisika; UI boleh
    // menggantinya, tanpa memengaruhi gravitasi, massa, atau radius gabungan.
    reach(body) { return body.radius; }
    // Batas yang dikenai puing dan batuan ringan. UI menyamakannya dengan ukuran gambar.
    skin(body) { return this.reach(body); }
    // Jari-jari puing saat bertemu satelit, yang jaraknya digambar dalam skala lain.
    local(small) { return small.radius; }

    // Tabrakan: jarak pusat <= R_i + R_j di titik mana pun sepanjang sub-step,
    // bukan hanya di akhirnya, jadi benda cepat tidak bisa melompati benda lain.
    // Yang bersentuhan lebih dulu digabung lebih dulu.
    collide() {
      if (!this.collisions) return;
      for (;;) {
        const { from, pos, bodies } = this;
        let first = Infinity, hit = null, touch = null;
        // Batas kasar per benda, supaya pasangan yang jauh cepat dilewati. Objek kompak
        // punya jangkauan sobek sendiri, jadi selalu diperiksa penuh.
        if (this.wide.length < bodies.length) this.wide = new Float64Array(bodies.length + 64);
        const { wide } = this;
        for (let i = 0; i < bodies.length; i++) { const b = bodies[i]; wide[i] = b.compact ? Infinity : 1.5 * Math.max(b.radius, this.reach(b), this.skin(b)) + Atmosphere.top(b); }
        for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
          if (this.group[i] >= 0 && this.group[i] === this.group[j]) continue;                       // sudah diperiksa cruise()
          const a = 3 * i, b = 3 * j;
          if (!bodies[i].near?.has(bodies[j].id)) {
            const x = pos[b] - pos[a], y = pos[b + 1] - pos[a + 1], z = pos[b + 2] - pos[a + 2], u = x - from[b] + from[a], v = y - from[b + 1] + from[a + 1], w = z - from[b + 2] + from[a + 2];
            if (Math.sqrt(x * x + y * y + z * z) - Math.sqrt(u * u + v * v + w * w) > wide[i] + wide[j]) continue;
          }
          const entry = this.entering(bodies[i], bodies[j]);
          const R = Math.max(entry || this.range(bodies[i], bodies[j]), Compact.tearing(bodies[i], bodies[j]));
          const x = from[b] - from[a], y = from[b + 1] - from[a + 1], z = from[b + 2] - from[a + 2];
          const dx = pos[b] - pos[a] - x, dy = pos[b + 1] - pos[a + 1] - y, dz = pos[b + 2] - pos[a + 2] - z;
          if (bodies[i].near?.has(bodies[j].id)) {   // pecahan yang belum terpisah
            if ((x + dx) ** 2 + (y + dy) ** 2 + (z + dz) ** 2 > R * R) {
              bodies[i].near.delete(bodies[j].id); bodies[j].near?.delete(bodies[i].id);
            }
            continue;
          }
          const c = x * x + y * y + z * z - R * R;
          let s = c <= 0 ? 0 : Infinity;  // sudah bersentuhan di awal
          if (c > 0) {                    // |r + s d|^2 = R^2, akar pertama
            const q = dx * dx + dy * dy + dz * dz, p = x * dx + y * dy + z * dz, D = p * p - q * c;
            if (p < 0 && D >= 0) s = c / (-p + Math.sqrt(D));
          }
          if (s <= 1 && s < first) { first = s; hit = [i, j]; touch = [x + s * dx, y + s * dy, z + s * dz]; }
        }
        if (!hit) return;
        this.join(...hit, touch);
      }
    }

    // Jarak batas atmosfer bila salah satunya objek kecil dan yang lain planet
    // beratmosfer; 0 untuk pasangan lain, yang tetap bertabrakan seperti biasa.
    entering(A, B) {
      if (!this.drag || A.compact || B.compact) return 0;
      if (Atmosphere.enters(A, B)) [A, B] = [B, A];
      else if (!Atmosphere.enters(B, A)) return 0;
      return (this.same(A, B) ? A.radius : this.shell(A, B)) * (1 + Atmosphere.top(A) / A.radius) + B.radius;
    }

    // Objek kecil melewati batas atmosfer. Perjalanannya jauh lebih singkat dari dt,
    // jadi diterapkan sekaligus. Yang habis, meledak, atau jatuh bergabung dengan
    // planet; yang lolos melanjutkan orbit dengan sisa massa dan lajunya. Massa dan
    // momentum linear total kekal; energi yang hilang menjadi panas di udara.
    enterAir(i, j, touch) {
      if (Atmosphere.enters(this.bodies[i], this.bodies[j])) { [i, j] = [j, i]; touch = touch.map(x => -x); }
      const A = this.bodies[i], B = this.bodies[j], a = 3 * i, b = 3 * j, { pos, vel, from } = this;
      const entry = Atmosphere.enter(A, B, touch, [0, 1, 2].map(k => vel[b + k] - vel[a + k]), this.softening2(A, B));
      if (entry.fate !== 'skip' || entry.scrape) return this.merge(i, j, touch, entry);
      const M = A.mass + B.mass, out = this.entering(A, B) * (1 + 1e-9);
      for (let k = 0; k < 3; k++) {
        const p = A.mass * vel[a + k] + B.mass * vel[b + k];
        vel[a + k] = (p - entry.mass * entry.leave[k]) / M;
        vel[b + k] = vel[a + k] + entry.leave[k];
        pos[b + k] = from[b + k] = pos[a + k] + entry.dir[k] * out;
        from[a + k] = pos[a + k];
      }
      A.mass = M - entry.mass;
      B.mass = entry.mass;
      B.radius = entry.radius;
      this.computeAcc();
      this.onSkip?.({ planet: A, body: B, entry, time: this.time });
    }

    // Tabrakan sisa benda dengan tanah: laju, arah, dan massanya sudah berubah.
    static landing(A, B, entry) {
      const impact = Impacts.assess(A, { ...B, mass: entry.mass, radius: entry.radius }, entry.dir.map(x => x * (A.radius + entry.radius)), entry.vel, 0);
      if (impact.crater < 1 / 1.496e8) { impact.pit = impact.crater; impact.crater = 0; }   // di bawah 1 km: dicatat, tidak digambar
      return impact;
    }

    // Penggabungan tak lenting: massa, pusat massa, dan momentum linear kekal;
    // R = (R1^3 + R2^3)^(1/3). Benda yang lebih berat mempertahankan identitasnya;
    // bila massanya setara (selisih < 1%), yang lebih dulu ada yang bertahan.
    // touch = r_j - r_i saat bersentuhan. Momentum sudut menjadi putaran benda baru:
    //   L = I1 w1 + I2 w2 + mu (r x v), I = 2/5 m R^2
    // dengan |r| paling jauh R1 + R2 fisika, juga bila batasnya "Ukuran gambar".
    // entry = hasil atmosphere.js bila benda ringannya sudah melewati atmosfer. Yang besar
    // (entry.big) hampir tidak kehilangan massa di udara, jadi tabrakannya dihitung penuh.
    merge(i, j, touch, entry = null) {
      if (this.bodies[i].compact || this.bodies[j].compact) return this.swallow(i, j, touch);
      const spin = this.mergedSpin(i, j, touch);
      this.handOver(i, j);
      if (this.bodies[j].mass > 1.01 * this.bodies[i].mass) { [i, j] = [j, i]; touch = touch.map(x => -x); }
      const A = this.bodies[i], B = this.bodies[j], m = A.mass + B.mass;
      const impact = !this.impacts || entry && !entry.big && entry.fate !== 'ground' ? null : entry && !entry.big ? NBody.landing(A, B, entry) : Impacts.assess(A, B, touch, [0, 1, 2].map(k => this.vel[3 * j + k] - this.vel[3 * i + k]), this.softening2(A, B));
      if (impact?.disk && this.arrow < 0) for (const k of ['L', 'axis']) impact.disk[k] = impact.disk[k].map(x => -x);
      if (A.heat || B.heat) A.heat = (A.mass * (A.heat ?? 0) + B.mass * (B.heat ?? 0)) / m;
      const speed = Math.hypot(...[0, 1, 2].map(k => this.vel[3 * i + k] - this.vel[3 * j + k]));
      for (const key of ['pos', 'vel', 'prev', 'from']) for (let k = 0; k < 3; k++)
        this[key][3 * i + k] = (A.mass * this[key][3 * i + k] + B.mass * this[key][3 * j + k]) / m;
      A.cohesion = (A.mass * A.cohesion + B.mass * B.cohesion) / m;
      if (B.pinned) A.pinned = true;
      A.mass = m;
      A.radius = Math.cbrt(A.radius ** 3 + B.radius ** 3);
      A.spin = spin;
      if (B.disk) this.turnBy(A, B.disk.L);   // piringan benda yang hilang jatuh ke benda gabungan
      A.fragment &&= B.fragment;
      if (B.near) for (const C of this.bodies) if (C !== A && B.near.has(C.id)) {
        (A.near ??= new Set()).add(C.id); (C.near ??= new Set()).add(A.id);
      }
      for (const C of this.bodies) if (C.host === B.id) C.host = C === A ? undefined : A.host ?? A.id;  // satelitnya ikut benda gabungan
      this.remove(B.id);               // sekaligus menghitung ulang percepatan
      if (impact) this.aftermath(A, B, impact);
      this.onMerge?.({ kept: A, lost: B, speed, time: this.time, impact, entry });
    }

    // Cincin buatan (rings.js) saat benda i dan j bergabung: cincin kedua benda melanjutkan orbitnya
    // mengelilingi hasil gabungannya, dihitung dari pusat massa dan kecepatan barunya.
    handOver(i, j) {
      for (const r of this.rings) for (const n of [i, j]) if (r.host === this.bodies[n].id) {
        const o = n === i ? j : i, part = this.bodies[o].mass / (this.bodies[i].mass + this.bodies[j].mass);
        r.shift([0, 1, 2].map(k => part * (this.pos[3 * n + k] - this.pos[3 * o + k])), [0, 1, 2].map(k => part * (this.vel[3 * n + k] - this.vel[3 * o + k])));
        r.pair = [this.bodies[i].id, this.bodies[j].id];
        break;
      }
    }
    // Kecepatan benda diubah mendadak (alat pengguna): partikel cincinnya tidak ikut terdorong.
    jolt(id, dv) { for (const r of this.rings) if (r.host === id) r.shift([0, 0, 0], dv.map(x => -x)); }

    // Balik arah waktu. Hukum geraknya simetris terhadap waktu, jadi cukup semua kecepatan dibalik;
    // gravitasi lalu membawa benda kembali menyusuri jalan yang sama. Tabrakan, pecahan, dan panas
    // tidak bisa diputar balik: benda yang sudah bergabung tetap bergabung.
    reverse() {
      const mode = this.belt?.mode;
      if (mode === 'visual') this.belt.setMode(this, 'physics');
      for (const v of [this.vel, this.belt?.vel, ...this.rings.map(r => r.vel)]) if (v) for (let k = 0; k < v.length; k++) v[k] = -v[k];
      this.arrow = -this.arrow;
      if (mode === 'visual') this.belt.setMode(this, mode);
    }

    // Ubah kuat gravitasi antarbenda. Gravitasi di dalam benda (batas pecah, udara, kawah) tetap nyata.
    setGain(x) {
      const mode = this.belt?.mode;
      if (mode === 'visual') this.belt.setMode(this, 'physics');
      this.gain = x;
      this.pacing.clear();
      this.computeAcc();
      this.belt?.accelerate(this);
      if (mode === 'visual') this.belt.setMode(this, mode);
    }

    // Hancurkan benda i seluruhnya: massanya terbagi ke pasangan pecahan yang berseberangan dan
    // terlempar dengan laju `push` x laju lepas di tempat yang jauh. Massa, pusat massa, momentum
    // linear, dan momentum sudut kekal; energinya datang dari luar (alat pengguna).
    // Mengembalikan { ids, joules }, atau null bila tidak ada tempat untuk pecahannya.
    shatter(i, push = .5) {
      const b = this.bodies[i];
      if (!b || b.compact) return null;
      if (b.disk) this.foldDisk(b);
      const pairs = Math.min(12, FRAGMENTS_MAX - this.bodies.filter(x => x.fragment).length >> 1, this.maxBodies - this.bodies.length + 1 >> 1);
      if (pairs < 2) return null;
      const { mass: M, radius: R, spin, cohesion } = b, at = key => [...this[key].subarray(3 * i, 3 * i + 3)];
      const pos = at('pos'), vel = at('vel'), prev = at('prev'), from = at('from'), step = this.steps, free = Math.sqrt(2 * G * this.gain * M / R) || Math.sqrt(2 * G * M / R);
      const weights = Array.from({ length: pairs }, (_, n) => (n + 1) ** -.7), sum = weights.reduce((a, x) => a + x), parts = [];
      weights.forEach((w, n) => {                        // arah merata di bola (spiral Fibonacci), berpasangan
        const z = 1 - (n + .5) / pairs, t = n * 2.399963 + step * .7, q = Math.sqrt(1 - z * z), dir = [q * Math.cos(t), q * Math.sin(t), z];
        const v = push * free * (.6 + .8 * ((n * 7 + 3) % pairs) / pairs);
        for (const sign of [1, -1]) parts.push({ m: M * w / (2 * sum), r: dir.map(x => sign * .8 * R * x), out: dir.map(x => sign * v * x) });
      });
      let L = spin.map(x => .4 * M * R * R * x), I = 0, work = .6 * G * this.gain * M * M / R;
      for (const p of parts) {
        const turn = cross(spin, p.r);                   // ikut putaran benda asalnya
        const l = cross(p.r, turn);
        for (let k = 0; k < 3; k++) L[k] -= p.m * l[k];
        p.vel = p.out.map((x, k) => x + this.arrow * turn[k]);
        p.radius = R * Math.cbrt(p.m / M);
        I += .4 * p.m * p.radius ** 2;
        work += p.m * (p.out[0] ** 2 + p.out[1] ** 2 + p.out[2] ** 2) / 2;
      }
      const rest = L.map(x => x / I), ids = parts.map((_, n) => `${b.id}*${step}-${n + 1}`);
      this.bodies.splice(i, 1);
      for (const k of STATE) this[k] = this[k].filter((_, n) => Math.floor(n / 3) !== i);
      parts.forEach((p, n) => {
        this.add({ id: ids[n], name: `Pecahan ${b.name} ${n + 1}`, mass: p.m, radius: p.radius, from: b.id, fragment: true, cohesion, spin: [...rest],
          pos: pos.map((x, k) => x + p.r[k]), vel: vel.map((x, k) => x + p.vel[k]) });
        this.prev.set(prev, this.prev.length - 3);
        this.from.set(from, this.from.length - 3);
      });
      for (const x of this.bodies) if (ids.includes(x.id)) x.near = new Set(ids.filter(id => id !== x.id));
      this.regroup();
      this.computeAcc();
      return { ids, joules: work * 1.98841e30 * (149597870700 / 31557600) ** 2 };
    }

    // Objek kompak menelan benda lain. Massa, pusat massa, dan momentum linear kekal
    // seperti merge(); radius dan putaran barunya dari compact.js.
    swallow(i, j, touch) {
      this.handOver(i, j);
      if (Compact.wins(this.bodies[j], this.bodies[i]) > 0) { [i, j] = [j, i]; touch = touch.map(x => -x); }
      const A = this.bodies[i], B = this.bodies[j], m = A.mass + B.mass, { vel } = this;
      const rel = [0, 1, 2].map(k => vel[3 * j + k] - vel[3 * i + k]);
      for (const key of ['pos', 'vel', 'prev', 'from']) for (let k = 0; k < 3; k++)
        this[key][3 * i + k] = (A.mass * this[key][3 * i + k] + B.mass * this[key][3 * j + k]) / m;
      if (B.pinned) A.pinned = true;
      A.mass = m;
      const collapsed = Compact.feed(A, B, cross(touch, rel).map(x => x * this.arrow));
      for (const C of this.bodies) if (C.host === B.id) C.host = C === A ? undefined : A.host ?? A.id;
      this.remove(B.id);
      this.onMerge?.({ kept: A, lost: B, speed: Math.hypot(...rel), time: this.time, impact: null, entry: null, swallowed: true, collapsed });
    }

    // Tambahkan momentum sudut L pada putaran benda.
    turnBy(b, L) { const I = .4 * b.mass * b.radius ** 2; b.spin = b.spin.map((x, k) => x + L[k] / I); }
    foldDisk(b) { this.turnBy(b, b.disk.L); b.disk = null; }

    // Akibat tabrakan pada benda gabungan A: panas, kawah, piringan, dan puing.
    // Bila putarannya melewati ambang kohesi, benda itu akan pecah (break) dan
    // pecahan itulah puingnya, jadi piringan dan puing tidak dibuat dua kali.
    aftermath(A, B, impact) {
      A.heat = (A.heat ?? 0) + impact.heat;
      impact.rise = Impacts.rise(A.heat, impact.type);
      impact.molten = impact.type === 'rock' && (impact.rise >= Impacts.MELT || impact.crater > 2 * A.radius);
      if (impact.molten) A.craters = null;         // seluruh permukaan meleleh, kawah lama hilang
      else if (impact.crater) {
        A.craters = [...A.craters ?? [], { dir: impact.dir, size: impact.crater, heat: impact.craterHeat }];
        if (A.craters.length > 12) A.craters.splice(A.craters.reduce((m, c, i, all) => c.size < all[m].size ? i : m, 0), 1);
      }
      if (this.fission && !A.fragment && spinRate(A) > spinLimit(A)) { impact.disk = null; return; }
      if (impact.disk) {               // massa piringan tetap terhitung di A.mass
        this.turnBy(A, impact.disk.L.map(x => -x));
        const { mass, L, births } = A.disk ?? { mass: 0, L: [0, 0, 0], births: [] };
        A.disk = { mass: mass + impact.disk.mass, L: L.map((x, k) => x + impact.disk.L[k]), births: [...births, impact.disk] };
      }
      if (impact.escape) impact.pieces = this.eject(A, B, impact);
    }

    // Puing yang melampaui laju lepas menjadi benda N-body biasa. Softening pasangan
    // induk-puing menghilangkan sebagian tarikan di dekat permukaan, jadi kecepatannya
    // dikurangi sebesar potensial yang hilang itu saja, dan laju jauhnya tetap benar:
    //   v^2 = v_lontar^2 - v_lepas^2 + 2GM / sqrt(R^2 + eps^2) Massa, momentum linear, dan
    // momentum sudut total kekal: A terdorong balik dan putarannya disesuaikan.
    eject(A, B, { dir, escape }) {
      const room = Math.min(this.maxBodies - this.bodies.length, FRAGMENTS_MAX - this.bodies.filter(b => b.fragment).length), count = Math.min(8, room);
      if (count < 1) return 0;
      const i = 3 * this.bodies.indexOf(A), at = key => [...this[key].subarray(i, i + 3)];
      const pos = at('pos'), vel = at('vel'), prev = at('prev'), from = at('from'), M = A.mass, R = A.radius;
      // Serpihan kecil: ukurannya merata secara logaritmik, massanya diambil dari puing besar.
      const chips = Math.max(0, Math.min(CHIPS, room - count)), dust = Array.from({ length: chips }, (_, n) => M * (CHIP_MIN * (CHIP_MAX / CHIP_MIN) ** ((n + .5) / chips) / R) ** 3);
      const thin = Math.min(1, .1 * escape.mass / Math.max(1e-300, dust.reduce((s, x) => s + x, 0)));
      for (let n = 0; n < chips; n++) dust[n] *= thin;
      const each = (escape.mass - dust.reduce((s, x) => s + x, 0)) / count, share = [...Array(count).fill(each), ...dust];
      const least = dir.map(Math.abs), k0 = least.indexOf(Math.min(...least));
      let u = cross(dir, [0, 1, 2].map(k => +(k === k0)));
      u = u.map(x => x / Math.hypot(...u));
      const w = cross(dir, u), left = M - escape.mass, ids = [A.id];
      const away = share.map((_, q) => {              // kerucut 45 derajat dari titik tabrakan
        const n = q < count ? q : (q - count + .5) * count / chips - .5;
        const launch = Math.min(escape.max, escape.speed * ((n + .5) / count) ** (-1 / 1.65)), a = q * 2.399963;
        const r0 = R * Math.cbrt(share[q] / M), soft2 = Math.max(this.eps2, Math.min(ROUGH2, (NEAR * (R + r0)) ** 2)), v = Math.sqrt(Math.max(0, launch ** 2 - escape.speed ** 2) + 2 * G * this.gain * M / Math.sqrt(R * R + soft2));
        return dir.map((x, k) => v * Math.SQRT1_2 * (x + u[k] * Math.cos(a) + w[k] * Math.sin(a)));
      });
      const sum = [0, 1, 2].map(k => away.reduce((s, v, n) => s + share[n] * v[k], 0)), r = dir.map(x => x * R);
      const back = sum.map(x => -x / left), shift = r.map(x => -x * escape.mass / left);
      // L awal (putaran A) = putaran baru + orbit A dan puing terhadap pusat massa
      const orbit = cross(r, sum).map((x, k) => (x + left * cross(shift, back)[k]) * this.arrow), I = .4 * M * R * R;
      A.mass = left;
      A.radius = R * Math.cbrt(left / M);
      const I2 = .4 * left * A.radius ** 2;
      A.spin = A.spin.map((x, k) => (I * x - orbit[k]) / I2);
      for (let k = 0; k < 3; k++) { this.pos[i + k] += shift[k]; this.vel[i + k] += back[k]; }
      away.forEach((v, n) => {
        const id = `${B.id}!${n + 1}`;
        ids.push(id);
        this.add({ id, name: n < count ? `Puing ${B.name} ${n + 1}` : `Serpihan ${B.name} ${n - count + 1}`, mass: share[n], radius: R * Math.cbrt(share[n] / M), from: A.id,
          pos: pos.map((x, k) => x + r[k]), vel: vel.map((x, k) => x + v[k]), cohesion: A.cohesion, fragment: true });
        this.prev.set(prev, this.prev.length - 3);
        this.from.set(from, this.from.length - 3);
      });
      for (const x of this.bodies) if (ids.includes(x.id)) x.near = new Set([...x.near ?? [], ...ids.filter(id => id !== x.id)]);
      return ids.slice(1);
    }

    mergedSpin(i, j, touch) {
      const A = this.bodies[i], B = this.bodies[j], m = A.mass + B.mass, R = A.radius + B.radius;
      const lever = A.mass * B.mass / m * Math.min(1, R / Math.hypot(...touch));
      const rv = cross(touch, [0, 1, 2].map(k => this.vel[3 * j + k] - this.vel[3 * i + k]));
      const Ia = .4 * A.mass * A.radius ** 2, Ib = .4 * B.mass * B.radius ** 2;
      const I = .4 * m * Math.cbrt(A.radius ** 3 + B.radius ** 3) ** 2;
      return rv.map((x, k) => (Ia * A.spin[k] + Ib * B.spin[k] + lever * x * this.arrow) / I);
    }

    // Maju dengan langkah tetap sampai mencakup waktu `target`.
    // beforeStep dipanggil sebelum setiap langkah; berhenti lebih awal bila
    // tired() bernilai benar.
    advanceTo(target, beforeStep, tired) {
      while (this.time < target && !tired?.()) { beforeStep?.(this); this.step(); }
    }

    // Posisi benda i pada waktu t di antara dua langkah terakhir. Satelit bisa berputar
    // lebih dari sekali dalam satu dt, jadi ia ditelusuri mundur pada orbit Kepler sesaatnya.
    positionAt(i, t, out) {
      const h = this.group[i];
      if (h >= 0 && h !== i && this.steps) {
        const rel = Satellites.back(this.bodies[i], [0, 1, 2].map(k => this.pos[3 * i + k] - this.pos[3 * h + k]), [0, 1, 2].map(k => this.vel[3 * i + k] - this.vel[3 * h + k]), G * this.gain * (this.bodies[h].mass + this.bodies[i].mass), t - this.time, this.steps);
        if (rel) { this.positionAt(h, t, out); for (let k = 0; k < 3; k++) out[k] += rel[k]; return out; }
      }
      const f = this.steps ? 1 - (this.time - t) / this.dt : 1;
      for (let k = 0; k < 3; k++) {
        const p = this.prev[3 * i + k];
        out[k] = p + (this.pos[3 * i + k] - p) * f;
      }
      return out;
    }

    // Percepatan total tiap benda, termasuk gaya di dalam kelompok (untuk panah gaya).
    totalAcc() {
      const out = this.acc.slice();
      this.group.forEach((g, i) => {
        if (g !== i) return;
        const list = [i, ...this.bodies.map((_, j) => j).filter(j => j !== i && this.group[j] === i)], acc = new Float64Array(3 * list.length);
        this.pull(list, acc);
        list.forEach((j, m) => { for (let k = 0; k < 3; k++) out[3 * j + k] += acc[3 * m + k]; });
      });
      return out;
    }

    // Potensialnya memakai softening yang sama dengan gayanya.
    energy() {
      const { pos, vel, bodies } = this;
      const g = G * this.gain, ghost = !this.collisions;
      let e = 0;
      for (let i = 0; i < bodies.length; i++) {
        const a = 3 * i;
        e += bodies[i].mass * (vel[a] ** 2 + vel[a + 1] ** 2 + vel[a + 2] ** 2) / 2;
        for (let j = i + 1; j < bodies.length; j++) {
          const b = 3 * j;
          const d2 = (pos[b] - pos[a]) ** 2 + (pos[b + 1] - pos[a + 1]) ** 2 + (pos[b + 2] - pos[a + 2]) ** 2;
          const s2 = d2 + this.softening2(bodies[i], bodies[j]), R2 = ghost ? this.overlap(bodies[i], bodies[j]) : 0;
          e -= g * bodies[i].mass * bodies[j].mass / (s2 < R2 ? 2 * Math.sqrt(R2) / (3 - s2 / R2) : Math.sqrt(s2));
        }
      }
      return e;
    }

    momentum() {
      const p = [0, 0, 0];
      this.bodies.forEach((b, i) => { for (let k = 0; k < 3; k++) p[k] += b.mass * this.vel[3 * i + k]; });
      return p;
    }

    // Momentum sudut total: orbit (terhadap titik asal) ditambah putaran.
    angularMomentum() {
      const L = [0, 0, 0];
      this.bodies.forEach((b, i) => {
        const l = cross(this.pos.subarray(3 * i, 3 * i + 3), this.vel.subarray(3 * i, 3 * i + 3));
        for (let k = 0; k < 3; k++) L[k] += b.mass * (l[k] * this.arrow + .4 * b.radius ** 2 * b.spin[k]);
      });
      return L;
    }

    distance(i, j) {
      return Math.hypot(...[0, 1, 2].map(k => this.pos[3 * j + k] - this.pos[3 * i + k]));
    }
  }

  // Kecepatan relatif untuk orbit melingkar dua benda.
  // Menjadi sqrt(G M / r) bila softening dan massa planet diabaikan.
  const circularSpeed = (totalMass, r, eps2 = 0) => Math.sqrt(G * totalMass * r * r / (r * r + eps2) ** 1.5);

  // Isi simulasi dari data (lihat planet-data.json). Keadaan awal tiap benda:
  //   positionAu + velocityAuPerYr   vektor [x, y, z], atau
  //   orbit { parent, distance }     orbit melingkar mengelilingi induknya.
  // Setelah itu semuanya digeser ke kerangka pusat massa (momentum total nol).
  // Engine memakai bidang XY sebagai bidang orbit. Bila data ditulis di bidang
  // XZ (momentum sudut dominan di sumbu y), tukar sumbunya untuk posisi DAN
  // kecepatan sekaligus. Jarak dan laju tidak berubah, jadi gravitasinya sama.
  function toXY(list) {
    const L = [0, 0, 0];
    for (const { mass: m, pos: p, vel: v } of list) for (let k = 0; k < 3; k++) {
      const a = (k + 1) % 3, b = (k + 2) % 3;
      L[k] += m * (p[a] * v[b] - p[b] * v[a]);
    }
    if (Math.abs(L[1]) <= Math.abs(L[2])) return;
    const s = Math.sign(L[1]);         // pilih tanda agar arah orbit prograde
    for (const { pos, vel } of list) for (const v of [pos, vel]) [v[1], v[2]] = [-s * v[2], v[1]];
  }

  // Periode orbit (tahun) benda i mengelilingi benda j dari keadaan saat ini.
  function period(sim, i, j) {
    const mu = G * sim.gain * (sim.bodies[i].mass + sim.bodies[j].mass);
    let v2 = 0;
    for (let k = 0; k < 3; k++) v2 += (sim.vel[3 * i + k] - sim.vel[3 * j + k]) ** 2;
    const a = 1 / (2 / sim.distance(i, j) - v2 / mu);
    return a > 0 ? 2 * Math.PI * Math.sqrt(a ** 3 / mu) : Infinity;
  }

  // Periode mengelilingi pusat massa semua benda berat lain (>= 5% dari yang
  // terberat): satu bintang, atau kedua bintang pada sistem ganda.
  function orbitPeriod(sim, i) {
    const big = sim.bodies[heaviest(sim)]?.mass * .05, c = [0, 0, 0, 0, 0, 0];
    let m = 0;
    sim.bodies.forEach((b, j) => {
      if (j === i || b.mass < big) return;
      m += b.mass;
      for (let k = 0; k < 3; k++) { c[k] += b.mass * sim.pos[3 * j + k]; c[k + 3] += b.mass * sim.vel[3 * j + k]; }
    });
    if (!m) return Infinity;
    let d2 = 0, v2 = 0;
    for (let k = 0; k < 3; k++) { d2 += (sim.pos[3 * i + k] - c[k] / m) ** 2; v2 += (sim.vel[3 * i + k] - c[k + 3] / m) ** 2; }
    const mu = G * sim.gain * (m + sim.bodies[i].mass), a = 1 / (2 / Math.sqrt(d2) - v2 / mu);
    return a > 0 ? 2 * Math.PI * Math.sqrt(a ** 3 / mu) : Infinity;
  }

  // Elemen orbit (AU, radian) menjadi posisi dan kecepatan terhadap pusatnya.
  function fromElements(mu, a, e, inc, node, peri, M) {
    let E = M;
    for (let k = 0; k < 30; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    const n = Math.sqrt(mu / a ** 3), b = Math.sqrt(1 - e * e), q = 1 - e * Math.cos(E);
    const turn = (x, y) => {
      const X = x * Math.cos(peri) - y * Math.sin(peri), Y = x * Math.sin(peri) + y * Math.cos(peri);
      return [X * Math.cos(node) - Y * Math.cos(inc) * Math.sin(node), X * Math.sin(node) + Y * Math.cos(inc) * Math.cos(node), Y * Math.sin(inc)];
    };
    return { positionAu: turn(a * (Math.cos(E) - e), a * b * Math.sin(E)), velocityAuPerYr: turn(-a * n * Math.sin(E) / q, a * n * b * Math.cos(E) / q) };
  }

  // Sabuk asteroid acak tetapi selalu sama untuk `seed` yang sama.
  function makeBelt({ count, aMin, aMax, eMax, incMaxDeg, massSolar, radiusAu, seed = 1 }, starMass = 1) {
    const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647, turn = 2 * Math.PI;
    return Array.from({ length: count }, (_, n) => ({
      id: 'belt-' + (n + 1), name: 'Asteroid sabuk ' + (n + 1), look: 'belt',
      massSolar: massSolar * (.3 + 1.4 * rnd()), radiusAu: radiusAu * (.7 + .6 * rnd()),
      ...fromElements(G * starMass, aMin + (aMax - aMin) * rnd(), eMax * rnd(), incMaxDeg * Math.PI / 180 * rnd(), turn * rnd(), turn * rnd(), turn * rnd())
    }));
  }

  // Indeks benda paling berat (bintang pusat).
  const heaviest = sim => sim.bodies.reduce((s, b, i) => b.mass > sim.bodies[s].mass ? i : s, 0);

  // Masukkan benda baru ke simulasi yang sedang berjalan. `pos` berlaku pada
  // waktu t, yang bisa sedikit sebelum langkah terakhir engine, jadi posisinya
  // dimajukan ke waktu engine dan posisi langkah sebelumnya ikut diisi.
  function launch(sim, body, t) {
    const lead = sim.time - t;
    sim.add({ ...body, pos: body.pos.map((p, k) => p + body.vel[k] * lead) });
    if (!sim.steps) return;
    const i = 3 * (sim.bodies.length - 1);
    for (let k = 0; k < 3; k++) sim.prev[i + k] = sim.pos[i + k] - body.vel[k] * sim.dt;
  }

  // Ubah massa, radius, atau kecepatan benda i saat simulasi berjalan.
  // Nilai di luar batas ditolak tanpa mengubah apa pun.
  const LIMITS = { mass: 100, radius: 1, speed: 100, cohesion: 1e12 };
  // Mengubah radius mempertahankan momentum sudut putaran (w R^2 tetap).
  function edit(sim, i, { mass, radius, vel, spin, cohesion }) {
    const ok = (x, max) => Number.isFinite(x) && x > 0 && x <= max;
    if (mass !== undefined && !ok(mass, LIMITS.mass)) throw new RangeError(`Massa harus di atas 0 sampai ${LIMITS.mass}`);
    if (radius !== undefined && !ok(radius, LIMITS.radius)) throw new RangeError(`Radius harus di atas 0 sampai ${LIMITS.radius}`);
    if (vel && !(Math.hypot(...vel) <= LIMITS.speed)) throw new RangeError(`Laju maksimum ${LIMITS.speed} AU/tahun`);
    if (spin && !spin.every(Number.isFinite)) throw new RangeError('Putaran tidak valid');
    if (cohesion !== undefined && !(cohesion >= 0 && cohesion <= LIMITS.cohesion)) throw new RangeError('Kohesi harus 0 sampai 1e12 Pa');
    const b = sim.bodies[i];
    if (Compact.isPulsar(b) && mass < Compact.LEAST) throw new RangeError(`Bintang neutron paling ringan ${String(Compact.LEAST).replace(".", ",")} massa Matahari`);
    if (mass !== undefined) b.mass = mass;
    if (b.compact) { Compact.refit(b); radius = undefined; }   // ukurannya mengikuti massa
    if (radius !== undefined) { const k = (b.radius / radius) ** 2; b.spin = b.spin.map(x => x * k); b.radius = radius; }
    if (spin) b.spin = [...spin];
    if (cohesion !== undefined) b.cohesion = cohesion;
    if (vel) { sim.jolt(b.id, vel.map((x, k) => x - sim.vel[3 * i + k])); sim.vel.set(vel, 3 * i); }
    sim.computeAcc();                  // percepatan lama memakai massa lama
  }

  const HEAVY = 1e-10;
  // Prediksi lintasan benda yang sudah ada. Yang dilangkahkan adalah salinan
  // state (clone), sedikit demi sedikit tiap frame, dengan engine dan dt yang sama.
  // Karena itu hasilnya sama dengan yang nanti ditempuh simulasi, dan prediksi
  // cukup diperpanjang seiring waktu; ia dibuat ulang hanya bila benda berubah.
  //   ids    benda yang digambar garisnya
  //   years  jauh prediksi, atau 0 untuk satu putaran tiap benda
  class Forecast {
    constructor(sim, { ids, years = 0, points = 1440 }) {
      const { dt, steps } = sim;
      this.dt = dt;
      this.events = [];                // tabrakan dan pecah yang akan terjadi
      this.tracks = new Map();
      this.span = 0;                   // langkah dt di depan simulasi
      sim.bodies.forEach((b, i) => {
        if (!ids.has(b.id)) return;
        const period = Math.min(15, orbitPeriod(sim, i)), span = Math.ceil((years || period) / dt);
        const every = Math.max(1, Math.min(Math.round(period / 180 / dt), Math.ceil(span / 360)));
        this.tracks.set(b.id, { every, show: Math.min(points, Math.ceil(span / every)), first: Math.floor(steps / every) + 1, count: 0, end: null });
        this.span = Math.max(this.span, span);
      });
      // Titik ke-k (waktu k * every * dt) disimpan melingkar di data[k % size].
      for (const t of this.tracks.values()) {
        t.size = Math.ceil(this.span / t.every) + 2;
        t.data = new Float32Array(3 * t.size);
      }
      // Asteroid sabuk diabaikan: tarikannya tak berarti dan jumlahnya banyak.
      const c = this.copy = sim.clone(b => b.mass >= HEAVY || ids.has(b.id));
      const note = (body, text) => this.events.push({ time: c.time, id: body.id, text, pos: [...c.pos.subarray(3 * c.bodies.indexOf(body), 3 * c.bodies.indexOf(body) + 3)] });
      c.onMerge = ({ kept, lost, entry }) => {
        const t = this.tracks.get(lost.id);
        if (!t && !this.tracks.has(kept.id)) return;   // sesama fragmen
        note(kept, `${lost.name} ${entry && !entry.big ? 'masuk atmosfer' : 'menabrak'} ${kept.name}`);
        if (t) t.end = this.events.at(-1).pos;
      };
      c.onSkip = ({ planet, body }) => { if (this.tracks.has(body.id)) note(body, `${body.name} menembus atmosfer ${planet.name}`); };
      c.onBreak = ({ body }) => note(body, `${body.name} pecah`);
    }

    // Buang titik yang sudah lewat, lalu perpanjang sampai `span` di depan waktu t.
    advance(t, tired) {
      const c = this.copy, goal = Math.ceil(t / this.dt - 1e-6) + this.span;
      for (const k of this.tracks.values())
        while (k.count && k.first * k.every * this.dt <= t) { k.first++; k.count--; }
      while (this.events.length && this.events[0].time <= t) this.events.shift();
      while (c.steps < goal && !tired?.()) {
        c.step();
        for (let i = 0; i < c.bodies.length; i++) {
          const k = this.tracks.get(c.bodies[i].id);
          if (!k || c.steps % k.every || c.steps * this.dt <= t) continue;
          if (!k.count) k.first = c.steps / k.every;
          const n = 3 * (c.steps / k.every % k.size);
          for (let a = 0; a < 3; a++) k.data[n + a] = c.pos[3 * i + a];
          k.count++;
        }
      }
      return c.steps >= goal;
    }
  }

  // Vektor kecepatan sudut dari periode rotasi (jam) dan kemiringan sumbu
  // terhadap bidang orbit (derajat; di atas 90 berarti berputar mundur).
  const HOURS = 24 * DAYS_PER_YEAR;    // jam per tahun
  function spinFrom(hours, tiltDeg = 0) {
    const w = 2 * Math.PI * HOURS / hours, a = tiltDeg * Math.PI / 180;
    return [w * Math.sin(a), 0, w * Math.cos(a)];
  }

  // Ramalkan lintasan benda yang belum diluncurkan dengan engine yang sama,
  // pada salinan simulasi. Mengisi `out` dengan x,y,z; mengembalikan jumlah titik
  // dan nama benda yang akan ditabrak, bila ada.
  function predict(sim, body, t, out, maxSubSteps) {
    const id = 'aim';
    // Benda di bawah 1e-10 massa Matahari (asteroid sabuk) tidak ikut dihitung:
    // tarikannya tak berarti, dan ramalan harus selesai dalam satu frame.
    const c = sim.clone(b => b.mass >= HEAVY);
    c.impacts = false;
    c.fission = false;                 // garis bidikan berakhir di tabrakan pertama
    let hit = null;
    c.onMerge = e => { if (e.lost.id === id) hit = e.kept; else if (e.kept.id === id) hit = e.lost; };
    launch(c, { ...body, id }, t);
    const index = () => c.bodies.findIndex(b => b.id === id);
    const points = out.length / 3, years = orbitPeriod(c, index());
    const steps = Math.min(maxSubSteps, Math.ceil(years / c.dt));
    const every = Math.max(1, Math.ceil(steps / (points - 1)));
    let n = 0;
    for (let s = 0; s <= steps && n < points && c.subSteps <= maxSubSteps; s++) {
      if (s % every === 0) { const i = 3 * index(); out.set(c.pos.subarray(i, i + 3), 3 * n); n++; }
      c.step();
      if (hit) {                       // akhiri garis di benda yang ditabrak
        const i = 3 * Math.max(index(), c.bodies.indexOf(hit));  // yang tersisa dari keduanya
        if (n < points) { out.set(c.pos.subarray(i, i + 3), 3 * n); n++; }
        break;
      }
    }
    return { count: n, hit: hit?.name };
  }

  // Jarak L1, L2 (dari benda ringan) dan L3 (dari benda berat) pada garis yang
  // menghubungkan dua benda berjarak r; mu = m2 / (m1 + m2). Dicari titik yang
  // gravitasinya (dengan softening) persis sama dengan percepatan sentripetal
  // kerangka yang ikut berputar. null = tidak ada: softening bisa membuat
  // tarikan benda yang sangat ringan kalah di semua jarak.
  function collinear(mu, r, eps2) {
    const w2 = (r * r + eps2) ** -1.5;
    const pull = d => d * (d * d + eps2) ** -1.5;             // tarikan massa satuan ke arahnya
    const x1 = -mu * r, x2 = (1 - mu) * r;                   // terhadap pusat massa
    const net = x => w2 * x - (1 - mu) * pull(x - x1) - mu * pull(x - x2);
    const find = (from, sign, max) => {                      // positif = tertarik ke `from`
      const g = d => -sign * net(from + sign * d);
      let a = 1e-5 * r, k = (max / a) ** (1 / 160);
      while (a < max && g(a) <= 0) a *= k;
      let b = a;
      while (b < max && g(b) > 0) { a = b; b *= k; }
      if (b >= max) return null;
      for (let n = 0; n < 50; n++) { const m = (a + b) / 2; if (g(m) > 0) a = m; else b = m; }
      return (a + b) / 2;
    };
    return { L1: find(x2, -1, r * .9999), L2: find(x2, 1, 2 * r), L3: find(x1, -1, 2 * r) };
  }

  const STABLE = (1 - Math.sqrt(23 / 27)) / 2;   // batas Routh, sekitar 0,0385
  const DISTURBED = .1;
  // Estimasi titik Lagrange benda i dan j pada waktu t, dari keadaan sesaatnya:
  // jarak dan bidang orbit saat ini. Untuk orbit lonjong dua benda, susunan ini
  // ikut memuai dan menyusut bersama jaraknya. Hanya membaca simulasi.
  // `reason` terisi bila titiknya tidak bermakna: 'unbound' (tidak saling
  // mengorbit) atau 'disturbed' (benda `by` menarik lebih dari 10% gaya pasangan).
  function lagrange(sim, i, j, t = sim.time) {
    if (sim.bodies[j].mass > sim.bodies[i].mass) [i, j] = [j, i];
    const G1 = G * sim.gain, { bodies, vel, pos, eps2 } = sim, m1 = bodies[i].mass, m2 = bodies[j].mass, M = m1 + m2, mu = m2 / M;
    const p1 = sim.positionAt(i, t, []), p2 = sim.positionAt(j, t, []);
    const v1 = vel.subarray(3 * i, 3 * i + 3), v2 = vel.subarray(3 * j, 3 * j + 3);
    const R = p2.map((x, k) => x - p1[k]), V = p2.map((_, k) => v2[k] - v1[k]), r = Math.hypot(...R);
    const h = cross(R, V), H = Math.hypot(...h), out = { heavy: i, light: j, mu, r, stable: mu < STABLE };
    if (!(H > 0) || Math.hypot(...V) ** 2 / 2 >= G1 * M / Math.sqrt(r * r + eps2)) return { ...out, reason: 'unbound' };
    const own = G1 * M * r * (r * r + eps2) ** -1.5;
    let worst = 0;
    bodies.forEach((b, n) => {
      if (n === i || n === j) return;
      const a = q => { const d = [0, 1, 2].map(k => pos[3 * n + k] - q[k]), f = G1 * b.mass * (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 + eps2) ** -1.5; return d.map(x => f * x); };
      const a1 = a(p1), x = Math.hypot(...a(p2).map((y, k) => y - a1[k])) / own;
      if (x > worst) { worst = x; out.by = n; }
    });
    if (worst > DISTURBED) return { ...out, reason: 'disturbed' };
    const n = h.map(x => x / H), side = cross(n, R), sideV = cross(n, V);
    // titik = pusat massa + a R + b (n x R); kecepatannya memakai a dan b yang sama
    const at = (a, b) => ({
      pos: R.map((x, k) => p1[k] + mu * x + a * x + b * side[k]),
      vel: V.map((x, k) => v1[k] + mu * x + a * x + b * sideV[k])
    });
    const dist = collinear(mu, r, eps2), up = Math.sqrt(3) / 2;
    out.dist = dist;
    out.points = {
      L1: dist.L1 && at(1 - mu - dist.L1 / r, 0), L2: dist.L2 && at(1 - mu + dist.L2 / r, 0),
      L3: dist.L3 && at(-mu - dist.L3 / r, 0), L4: at(.5 - mu, up), L5: at(.5 - mu, -up)
    };
    return out;
  }

  // Pasangan dominan: dua benda paling berat.
  function dominantPair(sim) {
    const [a, b] = sim.bodies.map((x, i) => i).sort((i, j) => sim.bodies[j].mass - sim.bodies[i].mass);
    return b === undefined ? null : [a, b];
  }

  // Pasang surut terkuat pada benda i dan regangannya bila benda itu cair dan
  // seragam (bilangan Love h2 = 5/2): dR/R = 5/2 (m/M) (R/d)^3 ke arah penarik,
  // dan setengahnya, memipih, ke samping. Batas Roche cair ada di sekitar 0,17.
  // Hanya untuk gambar: tidak mengubah gaya, putaran, atau radius fisika.
  function tide(sim, i) {
    const { bodies, pos } = sim, b = bodies[i];
    let by = -1, best = 0;
    for (let j = 0; j < bodies.length; j++) if (j !== i) {
      const d2 = (pos[3 * j] - pos[3 * i]) ** 2 + (pos[3 * j + 1] - pos[3 * i + 1]) ** 2 + (pos[3 * j + 2] - pos[3 * i + 2]) ** 2;
      const x = bodies[j].mass / (d2 + sim.softening2(b, bodies[j])) ** 1.5;
      if (x > best) { best = x; by = j; }
    }
    return { by, strain: 2.5 * best * b.radius ** 3 / b.mass };
  }

  const UNITS = { distance: 'AU', mass: 'solarMass', time: 'julianYear' };
  function loadSystem(sim, data) {
    if (data.units) for (const [k, u] of Object.entries(UNITS))
      if (data.units[k] !== u) throw new Error(`Satuan ${k} harus "${u}"`);
    const placed = new Map(), positive = x => Number.isFinite(x) && x > 0;
    for (const raw of data.bodies) {
      // massSolar dan radiusAu menyebut satuannya sendiri; mass dan radius
      // (format Fase 1) hanya diterima bila blok units ada.
      const b = { ...raw, mass: raw.massSolar ?? (data.units && raw.mass), radius: raw.compact ? Compact.radius(raw.compact.type, raw.massSolar) : raw.radiusAu ?? (data.units && raw.radius) };
      if (!positive(b.mass) || !positive(b.radius)) throw new Error(`Massa atau radius "${b.id}" tidak valid`);
      if (placed.has(b.id)) throw new Error(`Id "${b.id}" ganda`);
      const pos = [0, 0, 0], vel = [0, 0, 0];
      if (b.positionAu || b.velocityAuPerYr) {
        for (const [key, out] of [['positionAu', pos], ['velocityAuPerYr', vel]]) {
          if (b[key]?.length !== 3 || !b[key].every(Number.isFinite)) throw new Error(`${key} "${b.id}" harus berisi 3 angka`);
          for (let k = 0; k < 3; k++) out[k] = b[key][k];
        }
      } else if (b.orbit) {
        const parent = placed.get(b.orbit.parent), r = b.orbit.distance;
        if (!parent || !positive(r)) throw new Error(`Orbit "${b.id}" tidak valid`);
        for (let k = 0; k < 3; k++) { pos[k] = parent.pos[k]; vel[k] = parent.vel[k]; }
        pos[0] += r;
        vel[1] += circularSpeed(parent.mass + b.mass, r, sim.eps2);
      }
      const hours = b.rotationHours, cohesion = b.cohesionPa ?? 0;
      if (hours !== undefined && !positive(hours) || !(cohesion >= 0)) throw new Error(`Rotasi atau kohesi "${b.id}" tidak valid`);
      placed.set(b.id, { id: b.id, name: b.name, mass: b.mass, radius: b.radius, pos, vel, cohesion, host: b.satelliteOf, air: b.atmosphere, compact: b.compact && Compact.make(b.compact, b.mass), spin: !hours ? [0, 0, 0] : b.poleRaDec ? Satellites.poleVector(b.poleRaDec).map(x => x * 2 * Math.PI * HOURS / hours) : spinFrom(hours, b.axialTiltDeg) });
    }
    for (const s of data.satellites ?? []) Satellites.attach(placed, s, fromElements);
    const list = [...placed.values()], total = list.reduce((m, b) => m + b.mass, 0);
    for (const key of ['pos', 'vel']) for (let k = 0; k < 3; k++) {
      const mean = list.reduce((sum, b) => sum + b.mass * b[key][k], 0) / total;
      for (const b of list) b[key][k] -= mean;
    }
    toXY(list);
    sim.clear();
    sim.bodies = list.map(({ pos, vel, ...b }) => { if (!b.compact) delete b.compact; return { fragment: false, ...b }; });
    for (const [k, key] of [['pos', 'pos'], ['prev', 'pos'], ['from', 'pos'], ['vel', 'vel']]) sim[k] = Float64Array.from(list.flatMap(b => b[key]));
    sim.acc = new Float64Array(3 * list.length);
    sim.regroup();
    sim.computeAcc();
  }

  return { G, LIMITS, DAYS_PER_YEAR, NBody, circularSpeed, loadSystem, period, orbitPeriod, fromElements, makeBelt, heaviest, launch, edit, predict, Forecast, collinear, lagrange, dominantPair, tide, spinLimit, spinRate, spinFrom, HOURS };
})();
