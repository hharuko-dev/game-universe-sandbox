// ============================================================
// TAMPILAN PARTIKEL (Fase 7B): galaksi dan piringan protoplanet. Hanya menggambar.
//
// Dua keadaan terakhir dari worker ada di GPU (posisi dan kecepatan). Posisi di antaranya
// dihitung di vertex shader dengan interpolasi Hermite, jadi gerak tetap mulus pada 60 FPS
// berapa pun lamanya satu langkah fisika. Yang diunggah per langkah hanya keadaan baru.
//
// Satu partikel simulasi mewakili jutaan bintang, jadi digambar sebagai beberapa titik di
// sekitar posisinya. Semua cahaya dijumlahkan di texture HalfFloat tanpa batas atas, lalu
// dipetakan ke layar, supaya inti galaksi tidak menjadi bercak putih.
// ============================================================
const vertexShader = `
  attribute vec3 p0, v0, p1, v1; attribute vec4 tint; attribute float width;
  uniform float s, span, scale, pixels, least, light; uniform vec4 look;
  varying vec3 color; varying float soft;
  void main() {
    if (p0.x > 1e8 || p1.x > 1e8 || tint.a <= 0.) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; return; }
    float a = s * s, b = a * s;
    vec3 p = (2. * b - 3. * a + 1.) * p0 + (b - 2. * a + s) * span * v0 + (3. * a - 2. * b) * p1 + (b - a) * span * v1;
    // Tiap partikel memutar susunan titiknya sendiri, supaya polanya tidak berulang.
    float h = float(gl_InstanceID), A = 2.39996 * h, B = 6.2832 * fract(h * .618034);
    vec3 q = position; q.xy = mat2(cos(A), sin(A), -sin(A), cos(A)) * q.xy; q.yz = mat2(cos(B), sin(B), -sin(B), cos(B)) * q.yz;
    p += q * width;
    vec4 e = modelViewMatrix * vec4(p.x * scale, p.z * scale, -p.y * scale, 1.);
    gl_Position = projectionMatrix * e;
    // Sebagian titik besar dan redup (cahaya menyebar), sisanya kecil dan tajam.
    float haze = step(.999, uv.x), size = width * scale * mix(look.x, look.y, haze) * pixels / max(1e-4, -e.z), drawn = clamp(size, least, 180.);
    gl_PointSize = drawn; soft = haze;
    float r = size / drawn;
    color = tint.rgb * tint.a * light * mix(look.z, look.w, haze) * min(1., r * r);
  }`;
const fragmentShader = `
  varying vec3 color; varying float soft;
  void main() { vec2 q = gl_PointCoord * 2. - 1.; float d = dot(q, q); if (d > 1.) discard; float f = (1. - d); gl_FragColor = vec4(color * mix(f, f * f, soft), 1.); }`;

// n partikel; tint = RGBA linear per partikel, width = ukuran tiap partikel (satuan modul).
export function createCloud({ THREE, renderer, n, copies = 9, scale, tint, width, look }) {
  const geo = new THREE.InstancedBufferGeometry(), base = new Float32Array(3 * copies), kind = new Float32Array(2 * copies);
  for (let i = 1; i < copies; i++) {     // titik pertama tepat di partikelnya; susunannya tetap
    const z = 1 - 2 * (i - .5) / (copies - 1), a = 2.39996 * i, r = .3 + 2.4 * ((i * .618) % 1) ** 2;
    base.set([r * Math.sqrt(1 - z * z) * Math.cos(a), r * Math.sqrt(1 - z * z) * Math.sin(a), r * z], 3 * i);
  }
  kind[0] = 1;
  geo.setAttribute('position', new THREE.BufferAttribute(base, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(kind, 2));
  const slot = () => { const b = new THREE.InstancedInterleavedBuffer(new Float32Array(3 * n), 3); b.setUsage(THREE.DynamicDrawUsage); return b; };
  const sets = [0, 1].map(() => { const p = slot(), v = slot(); return { p, v, P: new THREE.InterleavedBufferAttribute(p, 3, 0), V: new THREE.InterleavedBufferAttribute(v, 3, 0) }; });
  const colors = new THREE.InstancedBufferAttribute(tint, 4);
  geo.setAttribute('tint', colors);
  geo.setAttribute('width', new THREE.InstancedBufferAttribute(width, 1));
  geo.instanceCount = n;
  const uniforms = { s: { value: 0 }, span: { value: 1 }, scale: { value: scale }, pixels: { value: 1 }, least: { value: 1 }, light: { value: 1 }, look: { value: new THREE.Vector4(...look) } };
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }));
  points.frustumCulled = false;
  const scene = new THREE.Scene().add(points);

  // Texture HDR dan pemetaannya ke layar. Tanpa dukungan HalfFloat, titik langsung ke layar.
  const deep = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
  const size = new THREE.Vector2(), old = new THREE.Color(), flat = new THREE.Camera(), map = { value: null };
  const tri = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const show = new THREE.ShaderMaterial({ uniforms: { map }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor,
    vertexShader: 'varying vec2 at; void main(){ at = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }',
    // Terang dipetakan menurut luminansinya, jadi warna inti tidak memudar menjadi putih rata.
    fragmentShader: `varying vec2 at; uniform sampler2D map; void main(){
      vec3 c = texture2D(map, at).rgb; float m = max(c.r, max(c.g, c.b)), k = 1. - exp(-m); c = m > 0. ? mix(c / m * k, 1. - exp(-c), .45) : c;
      c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-6)), vec3(1. / 2.4)) - .055, vec3(greaterThan(c, vec3(.0031308))));
      float d = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
      gl_FragColor = vec4(max(c + d / 255. * smoothstep(0., .01, m), 0.), 1.); }` });
  const quad = new THREE.Mesh(tri, show), stage = new THREE.Scene().add(quad);
  quad.frustumCulled = false;
  let target = null, turn = 0;

  function render(camera) {
    renderer.getDrawingBufferSize(size);
    uniforms.pixels.value = size.y / (2 * Math.tan(camera.fov * Math.PI / 360));
    uniforms.least.value = 1.15 * renderer.getPixelRatio();
    const auto = renderer.autoClear;
    if (!deep) { renderer.autoClear = false; renderer.render(scene, camera); renderer.autoClear = auto; return; }
    target ??= new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(old); renderer.setClearColor(0, 0);
    renderer.setRenderTarget(target); renderer.autoClear = false; renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    map.value = target.texture;
    renderer.render(stage, flat);
    renderer.autoClear = auto; renderer.setClearColor(old, alpha);
  }
  // Keadaan baru menggantikan yang paling lama. `data` = posisi lalu kecepatan.
  function push(data, both) {
    for (const k of both ? [0, 1] : [turn]) {
      sets[k].p.array.set(data.subarray(0, 3 * n)); sets[k].v.array.set(data.subarray(3 * n, 6 * n));
      sets[k].p.needsUpdate = sets[k].v.needsUpdate = true;
    }
    if (!both) turn ^= 1;
    const [a, b] = [sets[turn], sets[turn ^ 1]];
    geo.setAttribute('p0', a.P); geo.setAttribute('v0', a.V); geo.setAttribute('p1', b.P); geo.setAttribute('v1', b.V);
  }
  function dispose() {
    geo.dispose(); points.material.dispose(); target?.dispose(); tri.dispose(); show.dispose();
    target = null;
  }
  return { render, push, dispose, colors, uniforms, at(s, span) { uniforms.s.value = s; uniforms.span.value = span; } };
}
