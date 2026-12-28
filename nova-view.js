// ============================================================
// LEDAKAN DAN NEBULA (Fase 7). Hanya menggambar; fisikanya di stellar.js.
//   core, Ia   supernova: kilat, selubung gas berserat, dan pecahan yang melaju
//   planetary  nebula planeter: selubung raksasa merah yang lepas pelan
// Diperlambat ke detik nyata. Aslinya selubung supernova melewati Bumi dalam
// belasan jam dan nebula planeter memuai selama puluhan ribu tahun.
// ============================================================
const LOOK = {
  core: { life: 15, shards: 900, hot: [1, .93, .86], mid: [1, .48, .20], cold: [.50, .13, .12], thick: .55, flash: 1 },
  Ia: { life: 13, shards: 1200, hot: [.94, .96, 1], mid: [.92, .72, .50], cold: [.34, .26, .34], thick: .62, flash: 1.3 },
  planetary: { life: 22, shards: 0, hot: [.62, .92, .88], mid: [.30, .62, .60], cold: [.62, .22, .18], thick: .30, flash: 0 }
};
export function createNova({ THREE, kind, start, reach, calm, flash }) {
  const L = LOOK[kind], group = new THREE.Group(), vec = a => ({ value: new THREE.Vector3(...a) });
  const u = { k: { value: 0 }, on: { value: 0 }, hot: vec(L.hot), mid: vec(L.mid), cold: vec(L.cold), thick: { value: L.thick }, seed: { value: 10 * Math.random() }, two: { value: +(kind === 'planetary') } };
  // Selubung: cahaya dikumpulkan sepanjang sinar di dalam bola (14 sampel), jadi
  // tepinya terang dengan sendirinya dan tetap benar saat kamera berada di dalamnya.
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    vertexShader: 'varying vec3 p, o; void main(){ p = position; o = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 p, o; uniform float k, on, thick, seed, two; uniform vec3 hot, mid, cold;
      float h(vec3 q){ q = fract(q * .3183 + .1); q *= 17.; return fract(q.x * q.y * q.z * (q.x + q.y + q.z)); }
      float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
        return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y), mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main(){
        vec3 d = normalize(p - o); float b = dot(o, d), q = b * b - dot(o, o) + 1.; if (q <= 0.) discard;
        q = sqrt(q); float t0 = max(0., -b - q), t1 = -b + q, dt = (t1 - t0) / 14., j = .35 + .3 * h(vec3(gl_FragCoord.xy, seed)); vec3 sum = vec3(0.);
        for (int n = 0; n < 14; n++) {
          vec3 x = o + d * (t0 + (float(n) + j) * dt); float r = length(x); vec3 s = x / max(r, 1e-3);
          float a = noise(s * 3.1 + seed), w = noise(s * 7.5 + a * 2.5 + seed), ridge = pow(1. - abs(2. * w - 1.), mix(2., 5., k)), skin = noise(s * 19. + w * 3.);
          float edge = .86 + .13 * a, waist = mix(1., .64 + .36 * smoothstep(0., .8, abs(s.y)), two);   // nebula planeter berpinggang
          float in1 = r / (edge * waist), gas = smoothstep(1., .93, in1) * smoothstep(1. - thick - .25, .9, in1);
          float I = gas * (.07 + 1.5 * ridge * (.55 + .7 * skin));
          vec3 c = mix(mix(hot, mid, smoothstep(0., .3, k)), cold, smoothstep(.25, .85, k + .35 * (in1 - .8)));
          c = mix(c, mix(mid, cold, smoothstep(.72, .98, in1)), two);
          sum += c * I * dt;
        }
        gl_FragColor = vec4(1. - exp(-sum * on), 1.);
      }` }));
  group.add(shell);
  let dust = null;
  if (L.shards && !calm) {
    const dir = new Float32Array(L.shards * 3), v = new THREE.Vector3();
    for (let i = 0; i < L.shards; i++) v.randomDirection().multiplyScalar(.45 + .62 * Math.random() ** .6).toArray(dir, 3 * i);
    dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(dir, 3)), new THREE.ShaderMaterial({ uniforms: { ...u, px: { value: 2 } }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      vertexShader: 'varying float f; uniform float px; void main(){ f = fract(position.x * 917.3 + position.y * 311.7); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = px * (.6 + f); }',
      fragmentShader: 'varying float f; uniform float k, on; uniform vec3 hot, mid, cold; void main(){ float r = length(gl_PointCoord - .5); gl_FragColor = vec4(mix(mix(hot, mid, smoothstep(0., .25, k)), cold, smoothstep(.3, .9, k)), smoothstep(.5, .15, r) * min(1., on) * .3 * (.4 + .6 * f)); }' }));
    dust.frustumCulled = false;
    group.add(dust);
  }
  // Kilat: sumber HDR kecil di lapisan bloom, dan cahayanya menyinari planet.
  let spark = null, light = null;
  if (L.flash) {
    spark = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Vector3() }, hdr: flash }, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      vertexShader: 'varying float m; void main(){ vec4 q = modelViewMatrix * vec4(position, 1.); m = abs(dot(normalize(normalMatrix * normal), normalize(-q.xyz))); gl_Position = projectionMatrix * q; }',
      fragmentShader: 'varying float m; uniform vec3 c; uniform float hdr; void main(){ vec3 x = c * smoothstep(0., .75, m); gl_FragColor = vec4(hdr > .5 ? x : 1. - exp(-x), 1.); }' }));
    spark.layers.enable(2);
    light = new THREE.PointLight(0xfff2e4, 0, 0, 0);
    group.add(spark, light);
  }
  shell.renderOrder = 4;
  let age = 0;
  // unit = unit scene per piksel di tempat ledakan; dipakai supaya kilatnya terlihat dari jauh.
  function draw(dt, unit, ratio) {
    age += dt;
    const k = Math.min(1, age / L.life), R = start + (reach - start) * (kind === 'planetary' ? k ** .8 : 1 - (1 - k) ** 2.6);
    u.k.value = k;
    u.on.value = (calm ? .6 : kind === 'planetary' ? 1.5 : 2.7) * Math.min(1, age / (L.flash ? 1.2 : 3)) * (1 - k) ** 1.5;
    shell.scale.setScalar(R);
    if (dust) { dust.scale.setScalar(R * 1.02); dust.material.uniforms.px.value = 1.7 * ratio; }
    if (spark) {
      const rise = Math.min(1, age / .25), I = (calm ? 3 : 22) * L.flash * rise * Math.exp(-age / .8) + 1.1 * Math.exp(-age / 4);
      spark.material.uniforms.c.value.set(...L.hot).multiplyScalar(I);
      spark.scale.setScalar(Math.max(start * .9, unit * 12) * (.7 + .5 * rise) * Math.max(.25, Math.exp(-age / 5)));
      spark.visible = I > .02;
      light.intensity = 4.5 * rise * Math.exp(-age / 5);
    }
    return R;
  }
  return { group, draw, kind, get done() { return age >= L.life; }, get glow() { return spark?.visible ? spark.scale.x : 0; } };
}
