// ============================================================
// TAMPILAN PULSAR (Fase 5): bintang neutron dan dua kerucut sinar pada sumbu magnet.
// Kerucutnya menempel pada bola, jadi ikut berputar bersama putaran yang digambar.
// Hanya menggambar. disposeObject di index.html melepas geometry dan material.
// ============================================================
const LENGTH = 20, SHOWN = [4, 25];    // panjang sinar x radius bola; sudut yang digambar, derajat

export function createPulsar({ THREE, size, halo }) {
  const pulse = { value: 0 }, pole = { value: new THREE.Vector3(0, 1, 0) };
  const ball = new THREE.Mesh(new THREE.SphereGeometry(size, 48, 32), new THREE.ShaderMaterial({
    uniforms: { pulse, pole },
    vertexShader: 'varying vec3 s, n, e; void main(){ s = normalize(position); vec4 m = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; e = -m.xyz; gl_Position = projectionMatrix * m; }',
    fragmentShader: `varying vec3 s, n, e; uniform vec3 pole; uniform float pulse; void main(){
      float mu = clamp(dot(normalize(n), normalize(e)), 0., 1.), cap = smoothstep(.86, .97, abs(dot(normalize(s), pole)));
      vec3 c = mix(vec3(.50, .58, .68), vec3(.80, .86, .92), mu); gl_FragColor = vec4(mix(c, vec3(1.), max(cap, .6 * pulse)), 1.); }` }));
  const beams = new THREE.Group(), fade = { value: .5 };
  for (const sign of [1, -1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 48, 12, true).rotateX(Math.PI).translate(0, .5, 0), new THREE.ShaderMaterial({
      uniforms: { fade },
      vertexShader: 'varying float k; varying vec3 n, e; void main(){ k = position.y; vec4 m = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; e = -m.xyz; gl_Position = projectionMatrix * m; }',
      fragmentShader: `varying float k; varying vec3 n, e; uniform float fade; void main(){
        float f = abs(dot(normalize(n), normalize(e))); gl_FragColor = vec4(.80, .87, .95, fade * pow(1. - k, 1.7) * smoothstep(0., .7, f)); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    cone.rotation.x = sign > 0 ? 0 : Math.PI;
    beams.add(cone);
  }
  ball.add(beams);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: .2 }));
  glow.scale.setScalar(size * 5);
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), eye = new THREE.Vector3();

  // tilt = sudut sumbu magnet terhadap sumbu putar, half = setengah sudut kerucut (derajat)
  function draw({ tilt, half, camera, at }) {
    const a = tilt * Math.PI / 180, w = Math.min(SHOWN[1], Math.max(SHOWN[0], half)) * Math.PI / 180, L = LENGTH * size;
    pole.value.set(Math.sin(a), Math.cos(a), 0);
    beams.quaternion.setFromUnitVectors(up, pole.value);
    for (const c of beams.children) c.scale.set(L * Math.tan(w), L, L * Math.tan(w));
    // Denyut: terang saat salah satu kerucut menyapu kamera.
    ball.getWorldQuaternion(beams.userData.q ??= new THREE.Quaternion());
    dir.copy(pole.value).applyQuaternion(beams.userData.q);
    const off = Math.acos(Math.min(1, Math.abs(dir.dot(eye.copy(camera.position).sub(at).normalize()))));
    pulse.value = Math.max(0, 1 - (off / w) ** 2);
    fade.value = .5 * (1 - .8 * pulse.value);          // kamera di dalam kerucut: jangan memutihkan layar
    glow.material.opacity = .18 + .45 * pulse.value;
  }
  return { ball, glow, draw };
}
