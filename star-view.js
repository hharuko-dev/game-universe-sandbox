// ============================================================
// TAMPILAN BINTANG (Fase 7): permukaan, bintik, suar (flare), dan lengkung plasma.
// Hanya menggambar. disposeObject di index.html melepas geometry dan material.
//
// Permukaannya menulis dua keluaran dari satu shader:
//   hdr = 0   warna layar, digambar seperti benda lain
//   hdr = 1   pancaran linear tanpa batas atas, untuk bloom-view.js (lapisan 2)
// Suhu menentukan warna. Bintang yang lebih dingin dari ~7000 K punya selubung
// konveksi, jadi berbutir, berbintik, dan bersuar; yang lebih panas permukaannya halus.
// Sel konveksi membesar dengan ukuran bintang: jutaan di Matahari, beberapa di maharaksasa.
// ============================================================
const FLARES = 4, ARCS = 13, GLOW_LAYER = 2;
export const hdr = { value: 0 };       // dinyalakan bloom-view.js saat menggambar sumber cahaya

const COLORS = [[2400, 0xff6a2e], [3400, 0xff9450], [4600, 0xffb163], [5772, 0xffc873], [7200, 0xffecd2], [10000, 0xdde7ff], [20000, 0xbccfff], [45000, 0xa6c0ff]];
export function starColor(THREE, T, out = new THREE.Color()) {
  const n = COLORS.findIndex(([t]) => T < t);
  if (n < 1) return out.setHex(COLORS[n < 0 ? COLORS.length - 1 : 0][1]);
  const [a, p] = COLORS[n - 1], [b, q] = COLORS[n];
  return out.setHex(p).lerp(new THREE.Color(q), Math.log(T / a) / Math.log(b / a));
}
const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const vertexShader = `varying vec3 p, n, e;
  void main(){ p = position; vec4 m = modelViewMatrix * vec4(position, 1.);
    n = normalMatrix * normal; e = -m.xyz; gl_Position = projectionMatrix * m; }`;
const fragmentShader = `varying vec3 p, n, e; uniform float t, hdr, cells, spots, calm, gain; uniform vec3 tint, deep, shift; uniform vec4 flares[${FLARES}];
  float h(vec3 q){ q = fract(q * .3183 + .1); q *= 17.; return fract(q.x * q.y * q.z * (q.x + q.y + q.z)); }
  float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
  // Bintik di dua pita lintang. Daerahnya tumbuh dan hilang: dua pola bergantian,
  // masing-masing terseret rotasi diferensial (ekuator lebih cepat) selama hidupnya.
  vec2 spotted(vec3 s){
    float band = smoothstep(.62, .3, abs(s.y)) * smoothstep(.06, .16, abs(s.y)), m = 0.;
    for (int k = 0; k < 2; k++) {
      float f = t / 160. + .5 * float(k), life = fract(f), turn = (life - .5) * .9 * (.5 - s.y * s.y), c = cos(turn), d = sin(turn);
      vec3 q = vec3(c * s.x + d * s.z, s.y, c * s.z - d * s.x) + 7.3 * floor(f) + 31. * float(k);
      m = max(m, (noise(q * 5.5 + 3.) * .7 + noise(q * 13.) * .3) * (.8 + .2 * smoothstep(0., .22, life) * smoothstep(1., .78, life)));
    }
    float x = m * (.72 + .28 * band) + .05 * (spots - 1.) + .02 * (noise(s * 38.) - .5);
    return vec2(smoothstep(.715, .76, x), smoothstep(.765, .80, x)) * step(.01, spots);
  }
  void main(){
    vec3 s = normalize(p); float mu = clamp(dot(normalize(n), normalize(e)), 0., 1.);
    float px = length(fwidth(s));                                  // detail lebih halus dari piksel diredam
    vec3 q = s * mix(5., 2.2, smoothstep(30., 8., cells)) + 20. + t * .03;
    float big = noise(q) * .55 + noise(q * 2.3) * .3 + noise(q * 5.1) * .15;
    float cell = .7, fine = smoothstep(.3, 1., px * cells);
    if (hdr < .5 && calm < 1. && fine < 1.) {                       // granulasi: sel terang dengan tepi gelap, dua lapis
      cell = 0.;
      for (int k = 0; k < 2; k++) {
        vec3 g = s * cells + noise(s * cells * .3 + float(k) * 9.) * 1.6 + float(k) * 31., i = floor(g), f = fract(g); float a = 9., b = 9.;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
          vec3 o = vec3(x, y, z), c = o + .5 + .38 * sin(t * .5 + 6.283 * vec3(h(i + o), h(i + o + 7.), h(i + o + 13.))) - f;
          float d = dot(c, c); if (d < a) { b = a; a = d; } else if (d < b) b = d;
        }
        cell += .5 * smoothstep(.02, .34, sqrt(b) - sqrt(a));
      }
      cell = mix(cell, .7, max(fine, calm));
    }
    vec2 dark = spotted(s); float spot = dark.x, core = dark.y;
    float fac = smoothstep(.6, .72, noise(s * 9. + 40.)) * (1. - mu) * .5 * (1. - calm);   // fakula, tampak di tepi
    vec3 warm = tint * deep, hot = mix(tint, vec3(1.), .45);
    vec3 c = mix(warm, hot, clamp(mix(.12 + .62 * cell + .5 * (big - .4), .62 + .2 * (big - .5), calm) + fac, 0., 1.));
    c = mix(c, tint * vec3(.52, .24, .07), spot * .85); c = mix(c, vec3(.09, .035, .01), core * .9);
    float limb = 1. - .62 * (1. - mu) - .18 * (1. - mu) * (1. - mu);          // penggelapan tepi
    c *= mix(vec3(limb, limb * mix(.82, 1., mu), limb * mix(.62, 1., mu)), vec3(mix(.72, 1., mu)), calm);
    // Suar: dua pita terang di kaki lengkungan magnet, saling menjauh sambil meredup.
    float burn = 0.;
    for (int k = 0; k < ${FLARES}; k++) if (flares[k].w > .001) {
      vec3 a = flares[k].xyz, u = normalize(cross(a, vec3(.2, 1., .1))), w = cross(a, u), r = s - a;
      float x = dot(r, u), y = dot(r, w) + .03 * (noise(s * 22. + float(k)) - .5), near = exp(-dot(r, r) * 90.), I = flares[k].w;
      float gap = .028 + .03 * (1. - min(1., I));
      burn += I * near * (.22 + 1.5 * exp(-pow((abs(y) - gap) / .011, 2.)) * smoothstep(.17, .1, abs(x)) * (.6 + .8 * noise(s * 60. + t)));
    }
    if (hdr > .5) {
      vec3 light = pow(max(c, 0.), vec3(2.2)) * gain + mix(tint, vec3(1.), .5) * burn * 7.;
      gl_FragColor = vec4(light, 1.);
    } else gl_FragColor = vec4(1. - (1. - min(c, 1.)) * exp(-1.6 * burn * vec3(1., .93, .84)), 1.);
    gl_FragColor.rgb *= shift;                                     // pergeseran merah gravitasi, atau cahaya yang dipadamkan
  }`;

export function createStar({ THREE, size, color, halo, rim, calm, globes }) {
  const u = { t: { value: 0 }, hdr, cells: { value: 46 }, spots: { value: 1 }, calm: { value: 0 }, gain: { value: 1 }, tint: { value: new THREE.Color(color).convertLinearToSRGB() }, deep: { value: new THREE.Vector3(1, .66, .27) }, shift: { value: new THREE.Vector3(1, 1, 1) },
    flares: { value: Array.from({ length: FLARES }, () => new THREE.Vector4()) } };
  const ball = globes(new THREE.Mesh(undefined, new THREE.ShaderMaterial({ uniforms: u, vertexShader, fragmentShader })), size, 160, 100);
  ball.layers.enable(GLOW_LAYER);

  // Lengkung plasma: tiga belas untai setengah lingkaran, satu geometry untuk semuanya.
  const at = [], along = [], index = [], v = new THREE.Vector3(), turn = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
  for (let a = 0; a < ARCS; a++) {
    const k = a / (ARCS - 1) - .5, tube = new THREE.TorusGeometry(1 - .5 * Math.abs(k) - .28 * ((a * .618) % 1), .008 + .006 * (a % 3), 5, 36, Math.PI), base = at.length / 3, P = tube.attributes.position, U = tube.attributes.uv;
    turn.setFromAxisAngle(X, k * .7 + .22 * Math.sin(a * 2.4));
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyQuaternion(turn); at.push(v.x, v.y, v.z + k * 1.3); along.push(U.getX(i), a); }
    for (const i of tube.index.array) index.push(base + i);
    tube.dispose();
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('strand', new THREE.Float32BufferAttribute(along, 2));
  geo.setIndex(index);
  const loops = Array.from({ length: FLARES }, () => {
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { hdr, t: u.t, on: { value: 0 }, grow: { value: 0 }, c: { value: new THREE.Color() } },
      vertexShader: 'attribute vec2 strand; varying vec2 k; void main(){ k = strand; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 k; uniform float t, on, grow, hdr; uniform vec3 c; void main(){
        float foot = min(k.x, 1. - k.x), clump = .45 + .3 * sin(foot * 19. - t * (1.2 + .1 * k.y) + k.y * 2.4) + .25 * sin(foot * 7. + t * .6 + k.y * 1.7);
        float a = on * clump * smoothstep(grow, grow - .12, foot) * mix(1., .35, foot * 2.) * (.35 + .65 * fract(k.y * .618));
        gl_FragColor = vec4(c * (hdr > .5 ? 1.8 : 1.), a); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
    m.visible = false; m.layers.enable(GLOW_LAYER);
    ball.add(m);
    return m;
  });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .8 }));
  const first = u.tint.value.clone(), tone = first.clone();      // sRGB
  let giant0 = 0, activity = .35, wait = 2, last = null, rimOn = true;
  const events = Array(FLARES).fill(null), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(), out = new THREE.Vector3();

  // Penampilan menurut suhu (K), radius (Matahari), dan tahapnya.
  function set({ T, R, stage, own }) {
    if (own) tone.copy(first); else tone.copy(starColor(THREE, T)).convertLinearToSRGB();
    u.tint.value.copy(tone);
    const smooth = stage === 'dwarf' ? 1 : ramp(6800, 8600, T), giant = Math.min(1, Math.max(0, Math.log10(Math.max(1, R)) / 2.8));
    u.calm.value = smooth; giant0 = giant;
    u.cells.value = 46 * (6 / 46) ** giant;
    u.deep.value.set(1, .66, .27).lerp(out.set(.62, .76, 1), ramp(6500, 11000, T));
    u.spots.value = smooth > .98 ? 0 : (1 - smooth) * (stage === 'ms' && T < 4200 ? 1.9 : 1 - .35 * giant);
    u.gain.value = 1.1 + .9 * smooth;
    activity = calm || smooth > .5 ? 0 : stage === 'ms' && T < 4200 ? 1 : .35 * (1 - giant) + .08;
    glow.material.color.setRGB(1, 1, 1);
    if (!own) glow.material.color.set(tone.r / first.r, tone.g / first.g, tone.b / first.b).convertSRGBToLinear();   // gambar halonya sudah berwarna
    glow.material.opacity = stage === 'dwarf' ? .35 : .8;
    rimOn = smooth < .5;
    if (rim) rim.visible = rimOn;
  }
  // Suar meletus dalam detik nyata, jauh lebih cepat dari aslinya (menit sampai jam).
  function fire(strength = .5 + .9 * Math.random() ** 2) {
    const n = events.findIndex(x => !x);
    if (n < 0) return;
    const lat = (Math.random() < .5 ? -1 : 1) * (.14 + .34 * Math.random()), lon = 2 * Math.PI * Math.random(), c = Math.sqrt(1 - lat * lat), dir = new THREE.Vector3(c * Math.cos(lon), lat, c * Math.sin(lon));
    events[n] = { dir, strength, age: 0, life: 5 + 5 * strength, tall: (.075 + .07 * strength * Math.random()) * (1 - .45 * giant0) };
    const m = loops[n];
    side.crossVectors(dir, up.set(.2, 1, .1)).normalize();
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(out.crossVectors(dir, side), dir, side.clone()));   // kaki lengkung menyeberangi dua pita
    m.position.copy(dir).multiplyScalar(size * .995);
  }
  function animate(t) {
    const dt = last === null ? 0 : Math.min(.1, Math.max(0, t - last));
    last = t;
    u.t.value = calm ? 0 : t;
    if (activity && (wait -= dt) < 0) { fire(); wait = (1.5 + 5 * Math.random()) / activity; }
    events.forEach((x, n) => {
      const m = loops[n], f = u.flares.value[n];
      if (x && (x.age += dt) > x.life) events[n] = x = null;
      m.visible = !!x;
      if (!x) return f.set(0, 0, 0, 0);
      const k = x.age / x.life, I = x.strength * Math.min(1, x.age / .35) * Math.exp(-3.2 * k) * (1 - k);
      f.set(x.dir.x, x.dir.y, x.dir.z, I);
      m.material.uniforms.on.value = Math.min(1, x.age / .8) * (1 - k) ** 1.2 * .55;
      m.material.uniforms.grow.value = .62 * Math.min(1, .1 + x.age / 1.6);
      m.material.uniforms.c.value.copy(tone).multiply(out4.setRGB(1, .8, .62)).lerp(out4.setRGB(1, 1, 1), .3 * Math.min(1, I * 1.5));
      m.scale.set(size * x.tall * .8, size * x.tall * (.8 + .5 * k), size * x.tall * .9);
    });
    glow.scale.setScalar(size * (calm ? 5 : 5 + .12 * Math.sin(t * .9)));  // denyut halus
    glow.material.rotation = calm ? 0 : t * .015;
  }
  const out4 = new THREE.Color();
  return { ball, glow, shift: u.shift.value, set, fire, animate, tone, get activity() { return activity; } };
}
