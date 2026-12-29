// ============================================================
// HDR BLOOM (Fase 7): cahaya bintang yang meluber di kamera. Hanya menggambar.
//
// Hanya bintang, lava, dan ledakan (lapisan 2) yang menjadi sumbernya, di atas ambang yang
// tinggi. Permukaan biasa, garis, bintang latar, dan UI tidak ikut berpendar. Urutannya:
//   1. sumber digambar ke texture HalfFloat setengah ukuran layar, dengan pancaran
//      linear tanpa batas atas; benda yang lewat di depannya digambar hitam;
//   2. texture itu diperkecil bertahap lalu diperbesar lagi (13 dan 9 sampel);
//   3. hasilnya dipetakan ke layar, 1 - exp(-x), dan ditambahkan dengan mode screen.
//      Di atas cakram bintangnya sendiri bloom diredam, supaya bintik dan butirnya tetap jelas.
// Scene utama tidak disentuh. Tanpa bintang di layar, semua langkah dilewati.
// ============================================================
const LEVELS = 6, SHADES = 24;
const vertexShader = 'varying vec2 at; void main(){ at = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';

export function createBloom({ THREE, renderer, scene, hdr }) {
  if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) return null;
  const size = new THREE.Vector2(), sun = new THREE.Vector3(), eye = new THREE.Vector3(), flat = new THREE.Camera(), old = new THREE.Color();
  const map = { value: null }, step = { value: new THREE.Vector2() }, power = { value: 1 }, lens = { value: new THREE.Vector2() }, ball = { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, wide = { value: .8 };
  const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const pass = (fragmentShader, extra) => new THREE.ShaderMaterial({ uniforms: { map, step, power, wide, lens, ball }, vertexShader, fragmentShader: 'varying vec2 at; uniform sampler2D map; uniform vec2 step, lens; uniform vec4 ball[4]; uniform float power, wide;' + fragmentShader, depthTest: false, depthWrite: false, ...extra });
  const add = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
  const down = pass(`vec3 s(float x, float y){ return texture2D(map, at + vec2(x, y) * step).rgb; } void main(){
    vec3 c = s(0., 0.) * .125 + (s(-2., 2.) + s(2., 2.) + s(-2., -2.) + s(2., -2.)) * .03125 + (s(0., 2.) + s(-2., 0.) + s(2., 0.) + s(0., -2.)) * .0625 + (s(-1., 1.) + s(1., 1.) + s(-1., -1.) + s(1., -1.)) * .125;
    gl_FragColor = vec4(c, 1.); }`);
  const up = pass(`vec3 s(float x, float y){ return texture2D(map, at + vec2(x, y) * step).rgb; } void main(){
    vec3 c = s(0., 0.) * 4. + (s(0., 1.) + s(-1., 0.) + s(1., 0.) + s(0., -1.)) * 2. + s(-1., 1.) + s(1., 1.) + s(-1., -1.) + s(1., -1.);
    gl_FragColor = vec4(c / 16. * wide, 1.); }`, add);
  const show = pass(`void main(){
    // Cakram bintang dihitung per piksel layar dari bolanya, jadi tepinya tajam tanpa garis.
    vec3 ray = normalize(vec3((at * 2. - 1.) * lens, -1.));
    float cover = 0.;
    for (int i = 0; i < 4; i++) { float m = length(cross(ball[i].xyz, ray)), e = max(fwidth(m), 1e-9); cover = max(cover, ball[i].w > 0. && ball[i].z < 0. ? clamp((ball[i].w - m) / e + .5, 0., 1.) : 0.); }
    vec3 c = 1. - exp(-texture2D(map, at).rgb * power * (1. - .82 * cover)); c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1. / 2.4)) - .055, step3(c));
    float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5, m = max(c.r, max(c.g, c.b));
    gl_FragColor = vec4(max(c + n / 255. * smoothstep(.002, .012, m), 0.), 1.); }`.replace('step3(c)', 'vec3(greaterThan(c, vec3(.0031308)))'), { ...add, blendDst: THREE.OneMinusSrcColorFactor });
  const quad = new THREE.Mesh(tri, down), stage = new THREE.Scene().add(quad);
  quad.frustumCulled = false;
  // Benda di depan bintang: bola hitam sederhana, satu draw call.
  const shade = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0 }), SHADES), front = new THREE.Scene().add(shade), pose = new THREE.Matrix4();
  shade.frustumCulled = false;
  const discs = [null, null, null, null];
  let source = null, chain = [];

  function fit() {
    renderer.getDrawingBufferSize(size);
    const w = Math.max(8, size.x >> 1), h = Math.max(8, size.y >> 1), options = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    if (!source) {
      source = new THREE.WebGLRenderTarget(w, h, options);
      chain = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, { ...options, depthBuffer: false }));
    }
    if (source.width === w && source.height === h && chain[0].width === Math.max(2, w >> 1)) return;
    source.setSize(w, h);
    chain.forEach((t, i) => t.setSize(Math.max(2, w >> i + 1), Math.max(2, h >> i + 1)));
  }
  function run(material, from, to) {
    quad.material = material; map.value = from.texture; step.value.set(1 / from.width, 1 / from.height);
    renderer.setRenderTarget(to);
    renderer.render(stage, flat);
  }

  // lights: [{ at, r, star }] sumber yang tampak; others: [{ at, r }] semua benda lain.
  function render(camera, lights, others, strength) {
    if (!lights.length || strength <= .002) return;
    fit();
    let n = 0;
    eye.setFromMatrixPosition(camera.matrixWorld);
    for (const o of others) {
      if (n >= SHADES) break;
      const far = o.at.distanceTo(eye);
      // sudut antara benda dan bintang lebih kecil dari jumlah jari-jari sudutnya
      if (lights.some(l => { const d = l.at.distanceTo(eye); return far - o.r < d && sun.copy(l.at).sub(eye).angleTo(shift.copy(o.at).sub(eye)) < 1.1 * (Math.asin(Math.min(1, 1.6 * l.r / d)) + Math.asin(Math.min(1, o.r / far))); }))
        shade.setMatrixAt(n++, pose.makeScale(o.r, o.r, o.r).setPosition(o.at));
    }
    shade.count = n;
    shade.instanceMatrix.needsUpdate = true;
    const alpha = renderer.getClearAlpha(), layers = camera.layers.mask, auto = renderer.autoClear;
    renderer.getClearColor(old);
    renderer.setClearColor(0, 0);
    renderer.autoClear = true;
    renderer.setRenderTarget(source);
    renderer.clear();
    renderer.autoClear = false;
    if (n) renderer.render(front, camera);
    camera.layers.set(2);
    hdr.value = 1;
    renderer.render(scene, camera);
    hdr.value = 0;
    camera.layers.mask = layers;
    run(down, source, chain[0]);
    for (let i = 1; i < LEVELS; i++) run(down, chain[i - 1], chain[i]);
    for (let i = LEVELS - 1; i > 0; i--) run(up, chain[i], chain[i - 1]);
    power.value = strength;
    // Empat bintang yang tampak paling besar diredam di atas cakramnya sendiri.
    for (const v of ball.value) v.set(0, 0, 0, 0);
    for (let i = 0; i < 4; i++) discs[i] = null;
    for (const l of lights) if (l.star) {
      l.wide = l.r / l.at.distanceTo(eye);
      let i = 4;
      while (i && (!discs[i - 1] || discs[i - 1].wide < l.wide)) { if (i < 4) discs[i] = discs[i - 1]; i--; }
      if (i < 4) discs[i] = l;
    }
    ball.value.forEach((v, i) => { const l = discs[i]; if (l) { sun.copy(l.at).applyMatrix4(camera.matrixWorldInverse); v.set(sun.x, sun.y, sun.z, l.r); } });
    lens.value.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5]);
    run(show, chain[0], null);
    renderer.autoClear = auto;
    renderer.setClearColor(old, alpha);
  }
  const shift = new THREE.Vector3();
  // Susun shader-nya di latar belakang sebelum dipakai.
  function warm() {
    const all = new THREE.Scene().add(...[down, up, show].map(m => new THREE.Mesh(tri, m))), solo = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    renderer.setRenderTarget(solo);
    const wait = [renderer.compileAsync(all, flat), renderer.compileAsync(front, flat)];
    renderer.setRenderTarget(null);
    wait.push(renderer.compileAsync(all, flat));
    solo.dispose();
    return Promise.all(wait);
  }
  function dispose() {
    source?.dispose(); for (const t of chain) t.dispose();
    source = null; chain = [];
    tri.dispose(); down.dispose(); up.dispose(); show.dispose();
    shade.geometry.dispose(); shade.material.dispose(); shade.dispose();
  }
  return { render, warm, dispose };
}
