// ============================================================
// TAMPILAN LASER (Fase 5): sinar tipis, titik kena, dan uap yang terlempar.
// Hanya menggambar; tidak pernah mengubah simulasi. Bekas di permukaan digambar
// oleh impact-view.js. disposeObject di index.html melepas geometry dan material.
// ============================================================
const PUFFS = 150;

export function createLaserView({ THREE, calm }) {
  const COLORS = { heat: 0xffd2a6, ablate: 0xfff0dc, push: 0xcfdcec }, size2 = new THREE.Vector2();
  const group = new THREE.Group(), color = { value: new THREE.Color() }, fade = { value: 0 }, screen = { value: new THREE.Vector2(1, 1) }, hit = { value: new THREE.Vector3() };
  // Pita dari tepi bawah layar ke titik kena, lebarnya dalam piksel.
  const beam = new THREE.Mesh(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0]), 3)).setIndex([0, 1, 2, 2, 1, 3]),
    new THREE.ShaderMaterial({ uniforms: { color, fade, screen, hit },
      vertexShader: `uniform vec3 hit; uniform vec2 screen; varying float side, along;
        void main(){ vec4 h = projectionMatrix * viewMatrix * vec4(hit, 1.); vec2 b = h.xy / h.w, a = vec2(.12, -1.08);
          vec2 d = normalize((b - a) * screen + 1e-5), n = vec2(-d.y, d.x);
          side = position.y; along = position.x;
          gl_Position = vec4(mix(a, b, along) + n * side * mix(7., 3., along) / screen, 0., 1.); }`,
      fragmentShader: `uniform vec3 color; uniform float fade; varying float side, along;
        void main(){ float x = abs(side); gl_FragColor = vec4(color, fade * (.85 * smoothstep(.5, .2, x) + .12 * (1. - x)) * mix(.35, 1., along)); }`,
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
  const spot = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)),
    new THREE.ShaderMaterial({ uniforms: { color, fade, px: { value: 12 } },
      vertexShader: 'uniform float px; void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = px; }',
      fragmentShader: 'uniform vec3 color; uniform float fade; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(color, fade * exp(-6. * r * r) * smoothstep(1., .8, r)); }',
      transparent: true, depthTest: false, depthWrite: false }));
  // Uap: butir berulang yang terlempar searah normal, dalam radius benda yang digambar.
  const v = new Float32Array(PUFFS * 3), born = new Float32Array(PUFFS);
  for (let i = 0; i < PUFFS; i++) {
    const a = i * 2.399963, r = .55 * Math.sqrt(Math.random());
    v.set([r * Math.cos(a), r * Math.sin(a), .5 + .7 * Math.random()], 3 * i);
    born[i] = Math.random();
  }
  const puffs = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(v, 3)).setAttribute('born', new THREE.BufferAttribute(born, 1)),
    new THREE.ShaderMaterial({ uniforms: { t: { value: 0 }, amount: { value: 0 }, px: { value: 3 } },
      vertexShader: `attribute float born; uniform float t, amount, px; varying float k;
        void main(){ k = fract(t * .8 + born); gl_Position = projectionMatrix * modelViewMatrix * vec4(position * k * .75, 1.);
          gl_PointSize = born > amount ? 0. : px * (1. + 1.6 * k); }`,
      fragmentShader: `uniform float amount; varying float k; void main(){ float r = length(gl_PointCoord - .5) * 2.;
        gl_FragColor = vec4(mix(vec3(1., .74, .45), vec3(.42, .39, .37), smoothstep(0., .45, k)), .75 * (1. - k) * min(1., amount * 3.) * exp(-3.5 * r * r) * smoothstep(1., .6, r)); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  const OUT = new THREE.Vector3(0, 0, 1);
  group.add(puffs, beam, spot);
  group.traverse(o => { o.frustumCulled = false; });
  beam.renderOrder = spot.renderOrder = 11; puffs.renderOrder = 9;
  let amount = 0;

  // shot = { point, normal, r, mode, vapor } atau null bila sinarnya padam.
  function draw(shot, seconds, renderer) {
    const ratio = renderer.getPixelRatio();
    fade.value = shot ? 1 : Math.max(0, fade.value - (calm ? 1 : seconds / .18));
    amount += ((shot?.vapor ? 1 : 0) - amount) * Math.min(1, seconds * 6);
    if (shot) {
      renderer.getSize(size2);
      screen.value.copy(size2);
      color.value.set(COLORS[shot.mode]).convertLinearToSRGB();
      hit.value.copy(shot.point);
      spot.position.copy(shot.point);
      spot.material.uniforms.px.value = 16 * ratio;
    }
    if (shot?.normal) {
      puffs.position.copy(shot.point);
      puffs.quaternion.setFromUnitVectors(OUT, shot.normal);
      puffs.scale.setScalar(shot.r);
    }
    spot.visible = beam.visible = fade.value > 0;
    if (shot && !shot.normal) spot.visible = false;
    puffs.visible = !calm && amount > .02;
    puffs.material.uniforms.amount.value = amount;
    puffs.material.uniforms.px.value = 3.4 * ratio;
    puffs.material.uniforms.t.value += seconds;
  }
  return { group, draw };
}
