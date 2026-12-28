// ============================================================
// TAMPILAN RUANG-WAKTU: lembar garis yang melengkung di dekat massa. Hanya menggambar.
// Kelengkungan asli Matahari cuma beberapa kilometer, jadi dalamnya diperbesar dan
// sebanding akar pangkat tiga massa. disposeObject di index.html melepas memorinya.
// ============================================================
const LINES = 30, STEPS = 120, WELLS = 12;

export function createSpacetime({ THREE }) {
  const p = [];
  for (let i = -LINES; i <= LINES; i++) for (let s = 0; s < STEPS; s++) for (const k of [s, s + 1]) {
    const x = (2 * k / STEPS - 1) * LINES;
    p.push(x, 0, i);
  }
  for (let n = 0, all = p.length; n < all; n += 3) p.push(p[n + 2], 0, p[n]);
  const wells = Array.from({ length: WELLS }, () => new THREE.Vector3());
  const u = { wells: { value: wells }, count: { value: 0 }, fade: { value: 1 }, floorY: { value: 0 } };
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)), new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: `uniform vec3 wells[${WELLS}]; uniform int count; varying float far, deep; void main(){
      vec3 q = position; deep = 0.;
      for (int i = 0; i < ${WELLS}; i++) { if (i >= count) break; vec2 d = q.xz - wells[i].xy; deep += wells[i].z / sqrt(dot(d, d) + .1); }
      deep = 7. * (1. - exp(-deep / 7.)); q.y -= deep; far = length(position.xz) / ${LINES}.;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); }`,
    fragmentShader: `uniform float fade; varying float far, deep; void main(){
      gl_FragColor = vec4(vec3(.62, .62, .68), fade * (.12 + .07 * min(deep, 4.)) * smoothstep(1., .35, far)); }` }));
  lines.frustumCulled = false;
  lines.userData.mark = true;          // garis bantu: tidak dibelokkan lensa
  lines.layers.set(1);

  // masses: [{ x, z, mass }] di scene; step = lebar satu petak di scene.
  function draw(masses, center, step, fade) {
    const list = masses.map(m => ({ ...m, k: 1.5 * Math.cbrt(m.mass) })).sort((a, b) => b.k - a.k).slice(0, WELLS);
    lines.position.set(Math.round(center.x / step) * step, 0, Math.round(center.z / step) * step);
    lines.scale.setScalar(step);
    list.forEach((m, i) => wells[i].set((m.x - lines.position.x) / step, (m.z - lines.position.z) / step, m.k));
    u.count.value = list.length;
    u.fade.value = fade;
    lines.visible = fade > 0;
  }
  return { lines, draw };
}
