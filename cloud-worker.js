// ============================================================
// WEB WORKER untuk galaksi dan piringan protoplanet. Halaman tidak pernah menghitung
// gaya partikel, jadi gambar tetap mulus walau satu langkah butuh puluhan milidetik.
//
// Pesan masuk
//   { type: 'help', port }                     jadi pembantu: hitung sebagian pohon
//   { type: 'start', kind, options, ports }    jadi pemimpin: buat keadaan awal
//   { type: 'give', stride, buffer }           minta satu keadaan, `stride` langkah lagi
// Pesan keluar
//   { type: 'ready', ... , frame }             sifat tetap tiap partikel dan keadaan awal
//   { type: 'frame', t, buffer, ...laporan }   posisi lalu kecepatan (Float32), t dalam satuan modul
//   { type: 'error', text }
// Pemimpin hanya menghitung bila diminta, jadi berhenti sendiri saat Pause.
// ============================================================
importScripts('tree.js', 'galaxy.js', 'disk.js');

let cloud = null, helpers = [], busy = false, e0 = 0;
const wanted = [];

// ---------- Pembantu ----------
function help(port) {
  let tree = null;
  port.onmessage = ({ data: { pos, mass, soft, ids, count, theta, part, parts } }) => {
    if (!tree || tree.order.length < mass.length) tree = new Tree(mass.length);
    tree.build(pos, mass, soft, ids, count);
    const got = tree.walk(theta, part, parts);
    port.postMessage({ first: got.first, out: got.out, pos }, [got.out.buffer, pos.buffer]);
  };
}

// ---------- Pemimpin ----------
// Tiap worker membangun pohon yang sama lalu menghitung bagiannya; hasilnya persis sama
// dengan satu worker.
function share(c) {
  const parts = helpers.length + 1;
  c.pull = async function () {
    const jobs = helpers.map((h, i) => new Promise(done => {
      h.port.onmessage = e => { h.spare = e.data.pos; done(e.data); };
      const pos = h.spare ?? new Float64Array(this.pos.length);
      pos.set(this.pos);
      h.port.postMessage({ pos, mass: this.mass, soft: this.soft, ids: this.ids, count: this.count, theta: this.theta, part: i + 1, parts }, [pos.buffer]);
    }));
    this.tree.build(this.pos, this.mass, this.soft, this.ids, this.count);
    this.take(this.tree.walk(this.theta, 0, parts));
    for (const got of await Promise.all(jobs)) this.take(got);
    this.addBodies?.();
  };
}
function state(buffer) {
  const n = 3 * cloud.n, out = buffer ? new Float32Array(buffer) : new Float32Array(2 * n);
  out.set(cloud.pos); out.set(cloud.vel, n);
  const r = cloud.report();
  if (r.energy !== undefined) r.error = Math.abs(r.energy / (e0 ||= r.energy) - 1);
  return { t: cloud.time, buffer: out.buffer, ...r };
}
async function work() {
  if (busy || !cloud) return;
  busy = true;
  while (wanted.length) {
    const { stride, buffer } = wanted.shift(), t0 = performance.now();
    for (let k = 0; k < stride; k++) await cloud.step();
    const frame = state(buffer);
    postMessage({ type: 'frame', ms: (performance.now() - t0) / stride, ...frame }, [frame.buffer]);
  }
  busy = false;
}
const guard = f => async e => { try { await f(e); } catch (x) { postMessage({ type: 'error', text: String(x?.message ?? x) }); } };
onmessage = guard(async ({ data }) => {
  if (data.type === 'help') return help(data.port);
  if (data.type === 'give') { wanted.push(data); return work(); }
  helpers = data.ports.map(port => ({ port }));
  cloud = (data.kind === 'galaxy' ? Galaxy : Disk).build(data.options);
  if (helpers.length) share(cloud);
  await cloud.pull();
  const frame = state(), { n, dt, years, part, owner, home, info } = cloud;
  postMessage({ type: 'ready', n, dt, years, part, owner, home, info, helpers: helpers.length, frame }, [frame.buffer]);
});
