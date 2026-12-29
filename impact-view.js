// ============================================================
// TAMPILAN TABRAKAN (Fase 5): kawah dan pijar di permukaan, gelombang kejut,
// semburan puing, serta cincin dan bulan kecil. Hanya membaca Impacts dan benda
// di physics engine; tidak pernah mengubahnya.
// Semua objek ditempel pada grup benda atau grup kilatan milik index.html, jadi
// disposeObject di sana ikut melepas geometry, material, dan texture-nya.
// ============================================================
const MAX_CRATERS = 28;                // 12 kawah tabrakan + 16 bekas laser
const SHOWN_CRATER = .06;              // radius sudut terkecil yang digambar (rad); 0,022 bila diameternya < 100 km
const SHOWN_ORBITS = 1.2;              // putaran per detik di permukaan, paling cepat
const WAVE_MS = 2600;                  // gelombang kejut dari titik tabrakan ke sisi seberang
const BINS = 128;                      // kerapatan cincin menurut radius

import { hdr } from './star-view.js';

const NOISE = `
  float h3(vec3 q){ q = fract(q * .3183 + .1); q *= 17.; return fract(q.x * q.y * q.z * (q.x + q.y + q.z)); }
  float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
// Warna pijar menurut suhu: merah tua (~900 K), jingga, lalu putih kekuningan.
const FIRE = `vec3 fire(float T){ float x = clamp((T - 750.) / 2500., 0., 1.); return vec3(min(1.5, 3.2 * x), 1.5 * x * x + .25 * x, 1.1 * x * x * x) ; }`;

export function createImpactView({ THREE, toScene, calm, rocks: stones }) {
  const UP = new THREE.Vector3(0, 0, 1), a3 = new THREE.Vector3(), q4 = new THREE.Quaternion(), m4 = new THREE.Matrix4(), s3 = new THREE.Vector3(), tint = new THREE.Color();
  const DUST = new THREE.Color(0xa3988c), MOONDUST = new THREE.Color(0xd8d0c6), HOT = new THREE.Color(0xff7a2a);

  // ---------- Permukaan: kawah, lava, dan gelombang ----------
  function surface(mat) {
    const u = mat.userData.surface = {
      crater: { value: Array.from({ length: MAX_CRATERS }, () => new THREE.Vector4()) },   // arah, radius sudut
      craterT: { value: new Float32Array(MAX_CRATERS) }, craterD: { value: Array.from({ length: MAX_CRATERS }, () => new THREE.Vector3(1, 1, 1)) }, craters: { value: 0 },
      bodyT: { value: 255 }, wave: { value: new THREE.Vector4(0, 1, 0, 0) }, waveA: { value: 0 }, gShift: { value: new THREE.Vector3(1, 1, 1) }
    };
    mat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, u);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBall;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBall = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vBall; uniform mat3 normalMatrix;
          uniform vec4 crater[${MAX_CRATERS}]; uniform float craterT[${MAX_CRATERS}]; uniform vec3 craterD[${MAX_CRATERS}]; uniform int craters;
          uniform float bodyT; uniform vec4 wave; uniform float waveA; uniform vec3 gShift;
          vec3 tilt = vec3(0.), glow = vec3(0.); ${NOISE} ${FIRE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 S = normalize(vBall);
          if (bodyT > 700.) {
            float crust = n3(S * 7.) * .55 + n3(S * 17. + 4.) * .3 + n3(S * 41.) * .15;
            glow += fire(bodyT * (1.42 - 1.15 * crust)) * .7;
            diffuseColor.rgb *= mix(1., .22, smoothstep(700., 1300., bodyT));
          }
          for (int i = 0; i < ${MAX_CRATERS}; i++) {
            if (i >= craters) break;
            vec4 c = crater[i]; vec3 deep = craterD[i];          // gelapnya dasar, relief, garis lontaran
            float cosd = dot(S, c.xyz), x = acos(clamp(cosd, -1., 1.)) / c.w;
            if (x > 3.2) continue;
            vec3 seed = c.xyz * 31.;
            float r = x * (1. + .16 * (n3(S * 3. / c.w + seed) - .5));                    // tepi tidak rata
            float rim = exp(-pow((r - 1.) / .13, 2.)), bowl = 1. - smoothstep(.72, 1., r);
            vec3 out3 = normalize(S * cosd - c.xyz + 1e-5);
            vec3 e1 = normalize(cross(c.xyz, vec3(.31, .9, .17))), e2 = cross(c.xyz, e1);
            float turn = atan(dot(out3, e2), dot(out3, e1));
            float rays = smoothstep(.5, .85, n3(vec3(cos(turn), sin(turn), 0.) * 6. + seed)) * smoothstep(1., 1.15, r) * (1. - smoothstep(1.2, 3.1, r));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .38 + .02, bowl * .85 * deep.x);
            diffuseColor.rgb += (.22 * rim * deep.y + .16 * rays * deep.z) * vec3(1., .93, .84);
            tilt += out3 * deep.y * (bowl * r * .9 - rim * sign(r - 1.) * .7);
            glow += fire(craterT[i] * (1.12 - .35 * n3(S * 6. / c.w + seed)) * (1. - .5 * smoothstep(.35, 1.15, r))) * (1. - smoothstep(.9, 1.25, r));
          }
          if (waveA > 0.) {
            float far = acos(clamp(dot(S, wave.xyz), -1., 1.)) - wave.w;
            float front = exp(-pow(far / .07, 2.)), wake = far < 0. ? exp(far / .5) : 0.;
            glow += waveA * (front * vec3(1.5, 1.15, .75) + wake * vec3(.5, .16, .03));
          }`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal - normalize(normalMatrix * (tilt + 1e-6)) * min(.9, length(tilt)));')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glow;')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb *= gShift;');   // pergeseran merah gravitasi
    };
    return mat;
  }

  // Arah tetap di engine -> titik yang menempel pada bola yang digambar.
  const waiting = new WeakSet();       // kawah yang meteornya masih di udara; belum digambar
  const pinned = new WeakMap();
  function pin(dir, v) {
    toScene(dir, a3).normalize();
    if (v.shape) a3.applyQuaternion(q4.copy(v.shape.quaternion).invert());
    return a3.applyQuaternion(q4.copy(v.ball.quaternion).invert()).clone();
  }
  const local = (key, dir, v) => pinned.get(key) ?? (pinned.set(key, pin(dir, v)), pinned.get(key));

  // Salinan kawah (Undo) menempel di titik yang sama dengan aslinya.
  const carry = (from, to) => { if (pinned.has(from)) pinned.set(to, pinned.get(from)); return to; };

  function drawSurface(b, v, ms) {
    const u = v.ball?.material.userData.surface;
    if (!u) return;
    const list = (b.craters ?? []).filter(c => !waiting.has(c));
    u.craters.value = list.length;
    list.forEach((c, i) => {
      const p = local(c, c.dir, v), T = 255 + Impacts.rise(c.heat);
      u.crater.value[i].set(p.x, p.y, p.z, Math.max(c.size < 6.7e-7 ? .022 : SHOWN_CRATER, Math.asin(Math.min(1, c.size / (2 * b.radius)))));
      u.craterT.value[i] = T;
      u.craterD.value[i].set(1, 1, 1);
    });
    // Bekas laser (laser.js): `at` sudah menempel pada bola, jadi tidak perlu pin().
    const star = Impacts.kind(b.mass) === 'star', burns = star ? [] : (b.burns ?? []).slice(0, MAX_CRATERS - list.length);
    burns.forEach((x, k) => {
      const i = list.length + k, deep = Math.min(1, x.depth / x.size / .04);
      u.crater.value[i].set(...x.at, Math.max(.022, Math.asin(Math.min(1, x.size / (2 * b.radius)))));
      u.craterT.value[i] = .74 * Laser.heatOf(x.heat, Impacts.kind(b.mass));   // diredupkan supaya bentuknya tetap terlihat
      u.craterD.value[i].set(Math.max(deep, x.melted ? .45 : 0), deep, 0);
    });
    u.craters.value += burns.length;
    u.bodyT.value = 255 + (b.heat && Impacts.kind(b.mass) !== 'star' ? Impacts.rise(b.heat, Impacts.kind(b.mass)) : 0);
    const k = v.wave ? (ms - v.wave.t0) / WAVE_MS : 1;
    if (k >= 1) v.wave = null;
    u.waveA.value = v.wave && !calm ? v.wave.power * (1 - k) ** 1.2 : 0;
    if (v.wave) { const p = local(v.wave, v.wave.dir, v); u.wave.value.set(p.x, p.y, p.z, Math.PI * (1 - (1 - k) ** 1.6)); }
  }

  // ---------- Kilatan: cangkang gelombang kejut dan semburan ----------
  // Hanya gambar: kejut sungguhan melintasi planet dalam belasan menit, jadi
  // di sini diperlambat ke waktu nyata.
  const JETS = 1100;
  // Dibuat sekali per wadah kilatan dan dipakai ulang; aim() mengarahkannya ke tabrakan baru.
  function burst(group) {
    const dir = new THREE.Vector3(1, 0, 0);
    const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({
      uniforms: { d: { value: dir }, a: { value: 1 } },
      vertexShader: `varying vec3 n, e, p; void main(){ p = position; vec4 m = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; e = -m.xyz; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec3 n, e, p; uniform vec3 d; uniform float a; ${NOISE} void main(){
        vec3 u = normalize(p); float w = n3(u * 5. + a * 2.) * .55 + n3(u * 13. - a * 3.) * .3 + n3(u * 31.) * .15;   // selubung bergolak, bukan bola polos
        float f = 1. - abs(dot(normalize(n), normalize(e))), side = .35 + .65 * smoothstep(-.7, .9, dot(normalize(p), d));
        gl_FragColor = vec4(mix(vec3(1., .5, .2), vec3(.75, .88, 1.), pow(f, 6.)), a * side * (.10 * w + pow(f, 5.) * (.35 + 1.3 * w))); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    // Semburan balistik: p = n + v t - g t^2 / 2 ke arah permukaan, dalam radius benda.
    const p = new THREE.BufferAttribute(new Float32Array(JETS * 3), 3), side = new THREE.Vector3(), v = new THREE.Vector3();
    const jets = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', p), new THREE.ShaderMaterial({
      uniforms: { d: { value: dir }, t: { value: 0 }, px: { value: 3 }, hdr },
      vertexShader: `uniform vec3 d; uniform float t, px; varying float k; void main(){
        vec3 q = d + position * t - d * .8 * t * t; k = length(q) < .98 ? 0. : 1. - t / 2.6;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); gl_PointSize = px * (.3 + .7 * k) * (.35 + 1.1 * fract(position.x * 91.7 + position.z * 37.1)); }`,
      fragmentShader: `varying float k; uniform float hdr; void main(){ if (k <= 0.) discard;
        float r = length(gl_PointCoord - .5) * 2., a = exp(-4. * r * r) * smoothstep(1., .6, r) * min(1., 1.6 * k);       // bulatan lembut, bukan kotak atau cakram keras
        vec3 c = mix(vec3(.75, .2, .05), vec3(1., .85, .5), k) * a; gl_FragColor = vec4(hdr > .5 ? .35 * max(c - .55, 0.) : c, 1.); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    jets.layers.enable(2);
    group.add(shell, jets);
    let sun = false;
    function aim(impact) {
      toScene(impact.dir, dir).normalize();
      sun = impact.type === 'star';
      for (let i = 0; i < JETS; i++) {
        side.randomDirection().addScaledVector(dir, -side.dot(dir)).normalize();
        v.copy(dir).multiplyScalar(.75 + .5 * Math.random()).addScaledVector(side, .5 + .6 * Math.random());
        v.multiplyScalar(.7 + 2.4 * Math.random() ** 2.2).toArray(p.array, 3 * i);
      }
      p.needsUpdate = true;
      shell.visible = jets.visible = !calm;
    }
    const hide = () => { shell.visible = jets.visible = false; };
    // r = radius benda di layar dalam unit scene, least = ukuran minimum agar terlihat dari jauh
    return { dir, jets, aim, hide, draw(k, r, least, ratio) {
      const grow = 1 - (1 - k) ** 2;
      shell.scale.setScalar(r + (Math.max(least, r * (sun ? 1.2 : 3))) * grow);
      shell.material.uniforms.a.value = .85 * (1 - k) ** 1.4;
      jets.scale.setScalar(Math.max(r, least * .35));
      jets.material.uniforms.t.value = 2.6 * k;
      jets.material.uniforms.px.value = 8.5 * ratio;
    } };
  }
  const wave = (v, impact, ms) => { if (v.ball) v.wave = { t0: ms, dir: impact.dir, power: impact.molten ? 1 : Math.min(1, .35 + impact.crater / 4e-5) }; };

  // ---------- Cincin dan bulan kecil ----------
  // Digambar sebanding dengan bola: jarak = r / R x radius bola yang digambar.
  function makeDisk(b, v) {
    const disk = new Impacts.Disk(b), group = new THREE.Group();
    const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), 3 * Impacts.PARTICLES);
    const heat = { value: 1 };
    rocks.material.onBeforeCompile = s => {
      s.uniforms.heat = heat;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float heat;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * heat;');
    };
    stones.wear(rocks.material);
    stones.tiles(rocks, 3 * Impacts.PARTICLES);
    rocks.setColorAt(0, DUST);
    rocks.frustumCulled = false;
    const data = new Uint8Array(BINS * 4), density = new THREE.DataTexture(data, BINS, 1);
    density.magFilter = density.minFilter = THREE.LinearFilter;
    const mat = new THREE.ShaderMaterial({
      uniforms: { density: { value: density }, edge: { value: new THREE.Vector2(1, 3) }, fade: { value: 0 }, light: { value: new THREE.Vector3(1, 0, 0) }, base: { value: 1 } },
      vertexShader: `varying vec3 p; uniform vec2 edge; uniform float base; void main(){ p = position * mix(edge.x, edge.y, uv.y) ; gl_Position = projectionMatrix * modelViewMatrix * vec4(p * base, 1.); }`,
      // Bayangan planet di cincin: titik di belakang planet, dalam silinder radius 1.
      fragmentShader: `varying vec3 p; uniform sampler2D density; uniform vec2 edge; uniform float fade; uniform vec3 light; ${NOISE} void main(){
        float r = length(p), d = texture2D(density, vec2((r - edge.x) / (edge.y - edge.x), .5)).r;
        float s = dot(p, light), shade = s < 0. ? smoothstep(.94, 1.04, length(p - s * light)) : 1.;
        d *= .82 + .36 * n3(vec3(r * 46., 0., 0.));
        gl_FragColor = vec4(vec3(.78, .72, .64) * (.12 + .88 * shade), min(.85, d) * fade); }`,
      transparent: true, side: THREE.DoubleSide, depthWrite: false });
    mat.density = density;             // supaya disposeObject ikut melepas texture ini
    const flat = new THREE.RingGeometry(1, 2, 128, 1), pos = flat.attributes.position, uv = flat.attributes.uv;
    for (let i = 0; i < pos.count; i++) {        // arah satuan; uv.y = 0 di tepi dalam
      const r = Math.hypot(pos.getX(i), pos.getY(i));
      pos.setXYZ(i, pos.getX(i) / r, pos.getY(i) / r, 0); uv.setXY(i, 0, r > 1.5 ? 1 : 0);
    }
    const band = new THREE.Mesh(flat, mat);
    band.frustumCulled = false;
    group.add(rocks, band);
    v.group.add(group);
    return v.disk = { disk, group, rocks, band, heat, density, data, next: 0 };
  }

  function fillBand(D, R) {            // histogram massa menurut radius melingkar akhir, dihaluskan
    const { disk: d, data } = D, sum = new Float32Array(BINS), edge = D.band.material.uniforms.edge.value.set(1.08, d.roche / R);
    for (let i = 0; i < d.mass.length; i++) {
      const p = d.pos.slice(3 * i, 3 * i + 3), w = d.vel.slice(3 * i, 3 * i + 3);
      if (Math.hypot(...p) > d.roche) continue;
      const h2 = (p[1] * w[2] - p[2] * w[1]) ** 2 + (p[2] * w[0] - p[0] * w[2]) ** 2 + (p[0] * w[1] - p[1] * w[0]) ** 2;
      const x = (h2 / d.gm / R - edge.x) / (edge.y - edge.x) * BINS;
      for (let j = Math.max(0, Math.floor(x - 9)); j < Math.min(BINS, x + 9); j++) sum[j] += d.mass[i] * Math.exp(-(((j + .5 - x) / 3) ** 2));
    }
    const top = Math.max(...sum);
    for (let j = 0; j < BINS; j++) data[4 * j] = 255 * (top ? sum[j] / top : 0) ** .7;
    D.density.needsUpdate = true;
  }

  function drawDisk(b, v, ms, years, seconds, star) {
    const births = b.disk?.births;
    if (v.disk && v.disk.disk.births[0] !== births?.[0]) { v.dropDisk(v.disk.group); v.disk = null; }
    if (!births) return;
    const D = v.disk ?? makeDisk(b, v), d = D.disk, R = b.radius;
    d.track(b);
    while (d.births.length < births.length && d.mass.length <= 2 * Impacts.PARTICLES) d.add(births[d.births.length]);
    if (years > 0 && seconds > 0) {
      const s = Math.min(seconds, .1), turns = years / seconds / d.surface;
      d.advance(s * turns / (1 + turns / (calm ? .15 : SHOWN_ORBITS)) * d.surface);
    }
    const scale = v.base / R, rho = Impacts.density(b) / d.rho, warm = Math.exp(-d.turns / 14);
    D.heat.value = 1.6 * warm;
    D.rocks.count = d.mass.length;
    for (let i = 0; i < d.mass.length; i++) {
      const moon = d.mass[i] >= Impacts.MOON * d.total, r = Math.cbrt(d.mass[i] / b.mass * rho);
      toScene(d.pos.slice(3 * i, 3 * i + 3), a3).multiplyScalar(scale / 20);
      s3.setScalar(v.base * Math.max(moon ? .07 : .012, Math.min(.35, r)));
      D.rocks.setMatrixAt(i, m4.compose(a3, q4.set(Math.sin(i), Math.cos(i), .3, .5).normalize(), s3));
      D.rocks.setColorAt(i, tint.copy(moon ? MOONDUST : DUST).lerp(HOT, warm));
    }
    D.rocks.instanceMatrix.needsUpdate = D.rocks.instanceColor.needsUpdate = true;
    if (ms > D.next) { D.next = ms + 400; fillBand(D, R); }
    const u = D.band.material.uniforms;
    toScene(d.axis, a3).normalize();
    D.band.quaternion.setFromUnitVectors(UP, a3);
    u.base.value = v.base;
    u.fade.value = Math.min(1, Math.max(0, (d.turns - 6) / 22)) * .9;
    u.light.value.copy(star).sub(v.group.position).normalize().applyQuaternion(q4.copy(D.band.quaternion).invert());
  }

  return { waiting, carry, surface, drawSurface, burst, wave, drawDisk };
}
