// ============================================================
// GAMBAR CINCIN BUATAN. Gerak butirannya di rings.js; di sini hanya posisi di layar.
// Satu objek Points per cincin, jadi satu draw call. Jarak ke planet dimampatkan dengan
// aturan yang sama seperti satelit, dan butiran di balik planet ikut gelap.
// ============================================================
const STUFF = { ice: [0xdfe8ef, 1], rock: [0xa89a8a, .85], dust: [0xc79a6c, .6] };

export function createRingsView({ THREE, starAt, AU }) {
  const shows = new Map();             // Ring -> { points, spare }

  function build(ring) {
    const n = ring.count, geo = new THREE.BufferGeometry(), seed = new Float32Array(n), [hex, alpha] = STUFF[ring.info.stuff] ?? STUFF.ice;
    for (let i = 0; i < n; i++) seed[i] = Math.random();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * n), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tint: { value: new THREE.Color(hex) }, alpha: { value: alpha }, ball: { value: 1 }, sun: { value: new THREE.Vector3() }, scale: { value: 1 }, dpr: { value: 1 }, lit: { value: 1 } },
      vertexShader: `attribute float seed; uniform float ball, scale, dpr; uniform vec3 sun; varying float vShade, vSeed;
        void main() {
          vec4 at = modelViewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * at;
          gl_PointSize = clamp(ball * (.012 + .03 * seed * seed * seed) * scale / -at.z, 1.1 * dpr, 7. * dpr);
          float along = dot(position, sun), side = length(position - along * sun);       // bayangan planet: tabung di belakangnya
          vShade = along < 0. ? smoothstep(.96 * ball, 1.03 * ball, side) : 1.;
          vSeed = seed;
        }`,
      fragmentShader: `uniform vec3 tint; uniform float alpha, lit; varying float vShade, vSeed;
        void main() {
          vec2 p = gl_PointCoord * 2. - 1.; float r = dot(p, p);
          if (r > 1.) discard;
          vec3 c = tint * (.55 + .5 * fract(vSeed * 37.)) * mix(vec3(1.05, 1., .94), vec3(.94, 1., 1.05), fract(vSeed * 91.));
          gl_FragColor = vec4(c * (.05 + .95 * vShade * lit), alpha * (1. - .55 * r));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 1;
    points.userData.ring = true;
    return { points, spare: new Float64Array(3 * n), serial: ring.serial };
  }
  function drop(ring, scene) { const s = shows.get(ring); if (!s) return; s.points.removeFromParent(); s.points.geometry.dispose(); s.points.material.dispose(); shows.delete(ring); }

  // lookup(id) -> { at: posisi gambar, size: radius bola yang digambar, radius: radius fisika, shown: 0..1 }
  function draw({ sim, now, scene, lookup, camera, height, dpr, dark }) {
    for (const ring of [...shows.keys()]) if (!sim.rings.includes(ring)) drop(ring, scene);
    for (const ring of sim.rings) {
      const host = lookup(ring.host);
      let s = shows.get(ring);
      if (s && s.serial !== ring.serial) { drop(ring, scene); s = null; }
      if (!s) { s = build(ring); shows.set(ring, s); scene.add(s.points); }
      s.points.visible = !!host && host.shown > .01;
      if (!s.points.visible) continue;
      ring.positionsAt(sim, now, s.spare);
      const { array } = s.points.geometry.attributes.position, p = s.spare, { radius: R, size } = host;
      for (let i = 0; i < p.length; i += 3) {
        const d = Math.sqrt(p[i] ** 2 + p[i + 1] ** 2 + p[i + 2] ** 2), x = d / R;
        const k = Math.max(AU, size * (x < 2.5 ? x : 2.5 * (x / 2.5) ** .18) / d);
        array[i] = p[i] * k; array[i + 1] = p[i + 2] * k; array[i + 2] = -p[i + 1] * k;
      }
      s.points.geometry.attributes.position.needsUpdate = true;
      s.points.position.copy(host.at);
      const u = s.points.material.uniforms;
      u.ball.value = size;
      u.sun.value.copy(starAt.value).sub(host.at);
      if (u.sun.value.lengthSq() < 1e-8) u.ball.value = 1e-6; else u.sun.value.normalize();    // cincin bintang: tidak ada bayangan
      u.scale.value = height * dpr / (2 * Math.tan(camera.fov * Math.PI / 360)) * (size / Math.max(1e-9, u.ball.value));
      u.dpr.value = dpr; u.lit.value = dark ? .25 : 1;
    }
  }
  return { draw, clear(scene) { for (const r of [...shows.keys()]) drop(r, scene); }, get size() { return shows.size; } };
}
