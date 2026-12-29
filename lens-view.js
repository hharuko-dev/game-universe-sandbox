// ============================================================
// LENSA GRAVITASI (Fase 5): efek layar untuk lubang hitam. Hanya menggambar.
//
// Berapa pun jumlah lubangnya, scene hanya digambar dua kali:
//   1. semua di belakang lubang terdekat, ke texture (warna + kedalaman);
//   2. satu shader layar membelokkan sinar tiap piksel melewati semua lubang
//      berurutan, lalu mencari apa yang dikenainya;
//   3. yang ada di depan lubang terdekat, seperti biasa, tanpa dibelokkan.
//
// Dekat lubang, cahaya mengikuti geodesik Schwarzschild. Bentuknya sama untuk semua
// lubang bila jarak dihitung dalam r_s, jadi cukup diintegralkan sekali di CPU
// (RK4) dan disimpan sebagai tabel:
//   u'' = -u + (3/2) u^2,  u = r_s / r,  terhadap sudut orbit
// Shader hanya membaca tabel itu: ongkosnya tetap untuk tiap lubang, di mana pun
// kameranya, dan lebih teliti daripada menelusuri langkah demi langkah per piksel;
// sehingga bayangan (b < 2,6 r_s), cincin foton, dan piringan akresi yang tampak
// melengkung muncul sendiri. Jauh dari lubang dipakai rumus pembelokan deretnya.
// Garis bantu (orbit, jejak, vektor) tidak dibelokkan: itu penanda, bukan cahaya.
// Tanpa lubang hitam di layar, scene digambar langsung persis seperti sebelumnya.
// ============================================================
const HOLES = 64, FAR = 14000, SKY = 1024, TILE = 16;

const vertexShader = 'varying vec2 at; void main(){ at = position.xy; gl_Position = vec4(position.xy, 0., 1.); }';
const fragmentShader = `
  varying vec2 at;
  uniform highp sampler2D orbits, turns; uniform sampler2D color, depth, busy; uniform samplerCube stars; uniform mat3 toWorld;
  uniform vec4 holes[HOLES], gas4[HOLES]; uniform int count; uniform vec2 slope, clip, size; uniform float turn;   // holes: letak, r_s; gas4: sumbu, terang piringan
  const float PI = 3.14159265, BC = 2.59807621;

  float far(float d){ return d >= .9999999 ? 1e9 : clip.x * clip.y / (clip.y - (clip.y - clip.x) * d); }
  vec2 seen(vec3 p){ return p.xy / (-p.z * slope) * .5 + .5; }
  float inside(vec2 u){ vec2 e = min(u, 1. - u); return smoothstep(0., .015, min(e.x, e.y)); }
  vec3 skyAt(vec3 v){ vec3 c = textureCube(stars, toWorld * v).rgb; return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }

  float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p, float wrap){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    vec2 a = vec2(i.x, mod(i.y, wrap)), b = vec2(i.x, mod(i.y + 1., wrap));
    return mix(mix(h1(a), h1(a + vec2(1., 0.)), f.x), mix(h1(b), h1(b + vec2(1., 0.)), f.x), f.y); }

  // Piringan akresi di bidang ekuator, 3 r_s (orbit stabil terdalam) sampai 9 r_s.
  vec4 gas(vec3 q, vec3 v, vec3 axis){
    float r = length(q);
    if (r < 3. || r > 9.) return vec4(0.);
    vec3 u = normalize(cross(axis, abs(axis.x) < .8 ? vec3(1., 0., 0.) : vec3(0., 1., 0.))), w = cross(axis, u);
    float a = atan(dot(q, w), dot(q, u)) / (2. * PI), speed = .16 * pow(3. / r, 1.5), s = 0.;
    for (int k = 0; k < 2; k++) {        // dua fase bergantian, supaya guratan tidak tergulung habis
      float t = fract(turn + .5 * float(k)), b = (a - speed * 14. * t) + float(k) * .37;
      s += (1. - abs(2. * t - 1.)) * (.6 * n2(vec2(r * 7., b * 9.), 9.) + .4 * n2(vec2(r * 19., b * 21.), 21.));
    }
    float heat = (1. - sqrt(2.9 / r)) * pow(3. / r, 3.) / .0567;            // fluks Novikov-Thorne yang disederhanakan, puncak 1
    float beta = sqrt(.5 / (r - 1.)), g = sqrt((1. - 1. / r) * (1. - beta * beta)) / (1. - beta * dot(normalize(cross(axis, q)), -normalize(v)));
    float I = sqrt(clamp(heat, 0., 1.)) * pow(g, 2.) * (.62 + .7 * s);      // beaming Doppler: sisi yang mendekat lebih terang
    vec3 c = mix(vec3(.50, .20, .07), vec3(1., .78, .52), smoothstep(.12, .75, I)); c = mix(c, vec3(1., .96, .9), smoothstep(.7, 1.5, I));
    c *= pow(vec3(clamp(g, .3, 1.6)), vec3(.15, .7, 1.3));                   // redshift di sisi menjauh dan dekat horizon, blueshift di sisi mendekat
    return vec4(c * min(1., I * 1.25), smoothstep(3., 3.25, r) * smoothstep(9., 6., r) * clamp(.35 + s, 0., .95));
  }

  // Baris tabel untuk parameter dampak B: rapat di sekitar B kritis, tempat sinar berputar.
  float row(float B){ return log(1. + abs(B - BC) / BC / TIGHT) / log(1. + WIDE / TIGHT) * float(ROWS - 1) + (B < BC ? 0. : float(ROWS)); }
  // Sudut total yang ditempuh sinar dari jauh ke jauh (hanya bila B > kritis).
  float sweep(float B){ float y = min(row(B), float(2 * ROWS - 1) - .001); int i = int(y); return mix(texelFetch(turns, ivec2(i, 0), 0).r, texelFetch(turns, ivec2(i + 1, 0), 0).r, y - float(i)); }
  // u = r_s / r pada sudut a sejak datang dari jauh.
  float orbit(float y, float a){
    float x = clamp(a / SPAN, 0., .9999) * float(COLS - 1); y = min(y, float(y < float(ROWS) ? ROWS : 2 * ROWS) - 1.001);
    ivec2 i = ivec2(x, y); vec2 f = vec2(x, y) - vec2(i);
    return mix(mix(texelFetch(orbits, i, 0).r, texelFetch(orbits, i + ivec2(1, 0), 0).r, f.x), mix(texelFetch(orbits, i + ivec2(0, 1), 0).r, texelFetch(orbits, i + ivec2(1, 1), 0).r, f.x), f.y);
  }

  // Ikuti sinar p + v t dari kedalaman z0 sampai z1 dan cari benda yang dikenainya.
  // Jumlah langkah mengikuti panjang jalurnya di layar: 1 di tempat yang nyaris lurus.
  bool march(vec3 p, vec3 v, float z0, float z1, inout vec3 found){
    vec2 a = seen(p + v * ((z0 + p.z) / -v.z)), e = seen(p + v * ((z1 + p.z) / -v.z));
    float len = length((e - a) * size), blocks = clamp(ceil(len / float(TILE)), 1., 32.), fine = clamp(ceil(len / blocks / 3.), 1., 8.);
    // Seluruh jalur kosong? Cukup satu pembacaan dari tingkat peta yang petaknya sepanjang jalur itu.
    float level = ceil(log2(max(1., len / float(TILE))));
    if (level <= 3. && textureLod(busy, (a + e) * .5, level).r == 0.) return false;
    bool near = false;                 // langkah sebelumnya ada di depan sebuah benda
    for (float m = 0.; m < blocks; m++) {
      // Petak kosong dilewati sekaligus; busy sudah memuat petak tetangganya.
      vec2 middle = mix(a, e, (m + .5) / blocks);
      if (len / blocks <= float(TILE) + 1. && textureLod(busy, middle, 0.).r < .5) { near = false; continue; }
      float before = .995 / mix(1. / z0, 1. / z1, m / blocks);
      for (float n = 1.; n <= fine; n++) {
        float z = 1. / mix(1. / z0, 1. / z1, (m + n / fine) / blocks);
        vec2 u = seen(p + v * ((z + p.z) / -v.z));
        if (u.x >= 0. && u.y >= 0. && u.x <= 1. && u.y <= 1.) {
          float c = far(textureLod(depth, u, 0.).r);
          // Dari halo ke bola bintangnya, kedalaman meloncat ke depan: tetap dihitung kena.
          if (c < 1e8 && c >= before * (near ? .93 : 1.) && c <= z) {
            vec2 at = seen(p + v * ((c + p.z) / -v.z));
            if (far(textureLod(depth, at, 0.).r) < 1e8) u = at;
            found = textureLod(color, u, 0.).rgb; return true;
          }
          near = c < 1e8;
        } else near = false;
        before = z * .995;
      }
    }
    return false;
  }

  void main(){
    vec2 uv = at * .5 + .5;
    vec4 own = texture2D(color, uv); float mine = texture2D(depth, uv).r, mineZ = far(mine), cover = mine;
    vec3 p = vec3(0.), v = normalize(vec3(at * slope, -1.)), light = vec3(0.), back = own.rgb;
    float left = 1., dark = 0., from = clip.x, pixel = 2. * slope.y / size.y; bool bent = false, hit = false;

    // Satu sinar melewati semua lubang hitam berurutan, dari yang terdekat.
    for (int i = 0; i < count; i++) {
      float rs = holes[i].w, disk = gas4[i].w; vec3 axis = gas4[i].xyz, d = v, C = (holes[i].xyz - p) / rs;      // jarak dalam r_s
      float plane = -holes[i].z, t0 = dot(C, d), b = length(C - t0 * d), edge = disk > 0. ? 14. : 8.;
      // pembelokan total oleh lintasan dari p sampai jauh
      float bb = b * b, tt = t0 * t0, ll = bb + tt, k1 = 1. / b;
      float bend = (2. + (2.945 + 5.333 * k1) * k1) * k1 * .5 * (1. + t0 * (1.5 * bb + tt) / (ll * sqrt(ll)));
      if (b > edge && bend < .3 * pixel) continue;                         // kurang dari sepertiga piksel
      if (!bent && mineZ < plane) { hit = true; break; }                   // benda di depan lubang ini
      // Belokan kecil digabung ke pencarian berikutnya; belokan besar dicari dulu bendanya.
      bool strong = b < edge || bend > 12. * pixel;
      if (strong) {
        if (bent && v.z < -.01 && march(p, v, from, plane, back)) { hit = true; break; }
        from = max(from, plane);
      }
      vec3 inward = (C - t0 * d) / max(b, 1e-4), q = d * max(t0, 0.);
      v = bend < .02 ? normalize(d + inward * bend) : normalize(d * cos(bend) + inward * sin(bend));
      if (b < edge) {
        float L = length(C), cut = 1. / (b * b) - 1. / (L * L * L);
        float B = cut > 0. ? inversesqrt(cut) : 1e3, soft = max(pixel * L, 1e-4), side = t0 > 0. ? 1. : -1.;
        if (t0 > 0.) dark = 1. - smoothstep(-soft, soft, B - BC);
        // Bidang orbit sinar: er dari lubang ke kamera, et searah putarannya.
        vec3 er = -C / L, et = normalize(d - er * dot(d, er) + 1e-7);
        float y = row(B), start = asin(min(1., B / L));                   // sudut kamera pada orbit itu, diperbaiki dengan Newton
        for (int n = 0; n < 3; n++) { float a = orbit(y, start), k = 1. / (B * B) - a * a + a * a * a; start += clamp((1. / L - a) / sqrt(max(k, 1e-4)), -.3, .3); }
        start = max(start, 0.);
        float total = B > BC ? sweep(B) : 0., end = side > 0. ? (B > BC ? total - start : SPAN) : start;
        if (disk > 0.) {                 // sinar memotong bidang piringan setiap setengah putaran
          float turnAt = atan(-dot(axis, er), dot(axis, et)); if (turnAt <= 0.) turnAt += PI;
          for (int n = 0; n < 3; n++, turnAt += PI) {
            if (turnAt >= end) break;
            float u = orbit(y, start + side * turnAt);
            if (u > .9) break;
            if (u < 1. / 9. || u > 1. / 3.) continue;
            vec3 e = cos(turnAt) * er + sin(turnAt) * et, across = cos(turnAt) * et - sin(turnAt) * er;
            float rate = sqrt(max(0., 1. / (B * B) - u * u + u * u * u)) * (side < 0. || B > BC && start + turnAt > .5 * total ? -1. : 1.);
            vec4 c = gas(e / u, across / u - e * rate / (u * u), axis);
            c.a *= disk; light += left * c.a * c.rgb; left *= 1. - c.a;
          }
        }
        if (dark < 1. && (B > BC || side < 0.)) {
          float k = smoothstep(.8 * edge, edge, b);
          vec3 u = cos(end) * er + sin(end) * et, off = sin(end) * er - cos(end) * et;
          v = normalize(mix(u, v, k));
          q = mix(C + off * B, q, k);
        }
      }
      p += q * rs;
      bent = true;
      if (dark > .5 || left < .5) cover = min(cover, clip.y * (plane - clip.x) / (plane * (clip.y - clip.x)));   // menutupi garis di belakangnya
      if (dark >= 1.) { hit = true; break; }
      left *= 1. - dark; dark = 0.;
    }
    if (bent && !hit) {
      hit = v.z < -.01 && march(p, v, from, 1e8, back);
      if (!hit) {                      // langit: dari layar bila terlihat di sana, selain itu dari peta langit
        vec2 last = v.z < -.01 ? seen(v) : vec2(-1.);
        float here = inside(last);
        if (here > 0. && textureLod(depth, last, 0.).r < .9999999) here = 0.;
        back = here > 0. ? textureLod(color, last, 0.).rgb : vec3(0.);
        if (here < 1.) back = mix(skyAt(v), back, here);
      }
    }
    gl_FragColor = vec4(light + left * back * (1. - dark), 1.);
    gl_FragDepth = cover;
  }`;

export function createLens({ THREE, renderer, scene, sky }) {
  const slab = new THREE.PerspectiveCamera(), size = new THREE.Vector2();
  slab.matrixAutoUpdate = slab.matrixWorldAutoUpdate = false;
  const target = () => {
    const t = new THREE.WebGLRenderTarget(size.x, size.y, { samples: renderer.getPixelRatio() > 1.4 ? 2 : 4, depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType), colorSpace: THREE.SRGBColorSpace });
    t.texture.internalFormat = 'RGBA8';
    t.isXRRenderTarget = true;         // simpan warna layar apa adanya, seperti kanvas: beberapa shader di sini menulis sRGB langsung
    return t;
  };
  let screen = null, stars = null;
  // Tabel orbit cahaya, dalam r_s. Separuh pertama B < kritis (tertelan), sisanya lolos.
  const ROWS = 192, COLS = 512, SPAN = 11, TIGHT = 1e-4, WIDE = 6, BC = 3 * Math.sqrt(3) / 2;
  function tables() {
    const orbit = new Float32Array(2 * ROWS * COLS), total = new Float32Array(2 * ROWS), sub = 4, h = SPAN / (COLS - 1) / sub, acc = u => u * (1.5 * u - 1);
    for (let j = 0; j < 2 * ROWS; j++) {
      const w = TIGHT * ((1 + WIDE / TIGHT) ** ((j % ROWS) / (ROWS - 1)) - 1), B = j < ROWS ? Math.max(1e-3, BC * (1 - w)) : BC * (1 + Math.max(w, 1e-9));
      let u = 0, s = 1 / B, a = 0;
      for (let i = 0; i < COLS; i++) {
        orbit[j * COLS + i] = u;
        for (let n = 0; n < sub; n++) {
          if (u >= 1.2) { u = 1.2; s = 0; continue; }                      // sudah di dalam horizon
          const k1 = acc(u), k2 = acc(u + h / 2 * s), k3 = acc(u + h / 2 * s + h * h / 4 * k1), k4 = acc(u + h * s + h * h / 2 * k2), v = u;
          u += h * s + h * h / 6 * (k1 + k2 + k3); s += h / 6 * (k1 + 2 * k2 + 2 * k3 + k4);
          a += h;
          if (v > 0 && u <= 0 && !total[j]) total[j] = a - h + h * v / (v - u);
          u = Math.max(u, -1);
        }
      }
      if (j >= ROWS && !total[j]) total[j] = SPAN;
    }
    const wrap = (data, w, h) => { const t = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    return { orbits: wrap(orbit, COLS, 2 * ROWS), turns: wrap(total, 2 * ROWS, 1) };
  }
  let table = null;
  // Peta petak 16 x 16 piksel: 1 bila di petak itu atau tetangganya ada benda.
  const busyAt = { value: null }, spread = { value: 0 };
  const mask = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)),
    new THREE.ShaderMaterial({ uniforms: { depth: busyAt, spread }, vertexShader, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D depth; uniform float spread; void main(){
        ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(depth, 0) - 1; float found = 0.;
        if (spread > 0.) { for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) found = max(found, texelFetch(depth, clamp(at + ivec2(x, y), ivec2(0), last), 0).r); }
        else for (int y = 0; y < ${TILE}; y++) for (int x = 0; x < ${TILE}; x++) if (texelFetch(depth, min(at * ${TILE} + ivec2(x, y), last), 0).r < .9999999) { found = 1.; break; }
        gl_FragColor = vec4(found); }` }));
  mask.frustumCulled = false;
  const maskStage = new THREE.Scene().add(mask);
  let tiles = [];
  const u = Object.fromEntries(['orbits', 'turns', 'busy', 'color', 'depth', 'stars', 'count', 'turn'].map(k => [k, { value: null }]));
  Object.assign(u, { toWorld: { value: new THREE.Matrix3() }, holes: { value: Array.from({ length: HOLES }, () => new THREE.Vector4()) }, gas4: { value: Array.from({ length: HOLES }, () => new THREE.Vector4()) }, slope: { value: new THREE.Vector2() }, clip: { value: new THREE.Vector2() }, size: { value: size } });
  const quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)),
    new THREE.ShaderMaterial({ uniforms: u, defines: { HOLES, TILE, ROWS, COLS, SPAN: SPAN.toFixed(1), TIGHT, WIDE: WIDE.toFixed(1) }, vertexShader, fragmentShader, depthFunc: THREE.AlwaysDepth }));
  quad.frustumCulled = false;
  const stage = new THREE.Scene().add(quad), flat = new THREE.Camera(), center = new THREE.Vector3();

  // Seluruh langit sekali saja, untuk cahaya bintang yang datang dari luar layar.
  function shootSky() {
    const room = new THREE.Scene(), eye = new THREE.CubeCamera(1, FAR, stars = new THREE.WebGLCubeRenderTarget(SKY, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })), at = sky.position.clone();
    const big = sky.children.map(p => p.material.size);
    room.add(sky);
    sky.position.set(0, 0, 0);
    for (const p of sky.children) p.material.size = p.userData.size;
    eye.update(renderer, room);
    sky.children.forEach((p, i) => { p.material.size = big[i]; });
    sky.position.copy(at);
    scene.add(sky);
  }
  function view(camera, near, far, layers) {
    Object.assign(slab, { fov: camera.fov, aspect: camera.aspect, near, far });
    slab.updateProjectionMatrix();
    slab.matrixWorld.copy(camera.matrixWorld);
    slab.matrixWorldInverse.copy(camera.matrixWorldInverse);
    slab.layers.disableAll();
    for (const l of layers) slab.layers.enable(l);
    return slab;
  }
  // Garis bantu dipindah ke lapisan 1. Cahaya lembut di sekitar bintang ikut
  // menulis kedalaman, supaya dibelokkan bersama bintangnya.
  const halos = new Set();
  function sort() {
    scene.traverse(o => {
      if (o.isLine || o.userData.mark) o.layers.set(1);
      if (o.isSprite && o.material.depthTest && !o.userData.mark) { halos.add(o.material); o.material.alphaTest = .02; }
    });
  }
  const solid = on => { for (const m of halos) m.depthWrite = on; };

  // holes: [{ at, rs, axis, disk }] dalam koordinat scene. Mengembalikan false bila
  // tidak ada yang tampak; pemanggil lalu menggambar scene seperti biasa.
  function render(camera, holes, turn) {
    const list = [];
    for (const h of holes) {
      const z = -center.copy(h.at).applyMatrix4(camera.matrixWorldInverse).z;
      if (z <= camera.near * 1.5 || z > FAR * .9) continue;
      center.applyMatrix4(camera.projectionMatrix);
      if (Math.max(Math.abs(center.x), Math.abs(center.y)) < 3) list.push({ ...h, z });
    }
    if (!list.length) return false;
    list.sort((a, b) => b.rs / b.z - a.rs / a.z).splice(HOLES);
    list.sort((a, b) => a.z - b.z);
    if (!stars) shootSky();
    renderer.getDrawingBufferSize(size);
    screen ??= target();
    if (screen.width !== size.x || screen.height !== size.y) screen.setSize(size.x, size.y);
    const w = Math.ceil(size.x / TILE), h = Math.ceil(size.y / TILE);
    if (!tiles.length) tiles = [0, 1].map(() => new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapNearestFilter, magFilter: THREE.NearestFilter }));
    for (const t of tiles) if (t.width !== w || t.height !== h) t.setSize(w, h);
    table ??= tables();
    u.orbits.value = table.orbits; u.turns.value = table.turns; u.busy.value = tiles[1].texture;
    sort();
    const tan = Math.tan(camera.fov * Math.PI / 360), near = list[0].z;
    u.slope.value.set(tan * camera.aspect, tan);
    u.stars.value = stars.texture;
    u.toWorld.value.setFromMatrix4(camera.matrixWorld);
    u.turn.value = turn;
    u.count.value = list.length;
    list.forEach((h, i) => {
      center.copy(h.at).applyMatrix4(camera.matrixWorldInverse);
      u.holes.value[i].set(center.x, center.y, center.z, h.rs);
      center.copy(h.axis).transformDirection(camera.matrixWorldInverse);
      u.gas4.value[i].set(center.x, center.y, center.z, h.disk);
    });
    u.clip.value.set(near, FAR);
    u.color.value = screen.texture;
    u.depth.value = screen.depthTexture;
    renderer.setRenderTarget(screen);
    solid(true);
    renderer.render(scene, view(camera, near, FAR, [0]));
    solid(false);
    // petak yang berisi benda, lalu diperlebar satu petak
    [screen.depthTexture, tiles[0].texture].forEach((from, i) => {
      busyAt.value = from; spread.value = i;
      renderer.setRenderTarget(tiles[i]);
      renderer.render(maskStage, flat);
    });
    renderer.setRenderTarget(null);
    renderer.render(stage, flat);
    renderer.autoClear = false;
    renderer.render(scene, view(camera, near, FAR, [1]));
    renderer.clearDepth();
    renderer.render(scene, view(camera, camera.near, near, [0, 1]));
    renderer.autoClear = true;
    return true;
  }
  const warm = camera => Promise.all([renderer.compileAsync(stage, camera), renderer.compileAsync(maskStage, camera)]);      // susun shader-nya di latar belakang
  function dispose(keep = false) {       // keep = kode shader-nya dibiarkan terdaftar
    if (screen) { screen.depthTexture.dispose(); screen.dispose(); screen = null; }
    for (const t of tiles) t.dispose();
    tiles = [];
    if (table) { table.orbits.dispose(); table.turns.dispose(); table = null; }
    mask.geometry.dispose(); quad.geometry.dispose();
    if (!keep) { mask.material.dispose(); quad.material.dispose(); }
    for (const m of halos) m.alphaTest = 0;
    halos.clear();
    stars?.dispose(); stars = null;
  }
  return { render, warm, dispose };
}
