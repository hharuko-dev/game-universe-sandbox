// ============================================================
// TAMPILAN FIREBALL (Fase 5). Memutar ulang lintasan yang sudah dihitung
// atmosphere.js; tidak pernah mengubah simulasi.
// Setiap fireball adalah satu grup yang menempel pada grup planet: jejak (pita yang
// menghadap kamera), kepala plasma, pecahan, dan kilatan akhir. disposeObject di
// index.html melepas geometry dan material-nya; tidak ada texture.
// Terang mengikuti daya yang dilepas pada saat itu. Supaya terlihat pada skala
// planet, lebar dan ketinggian diperbesar, dan lintasan pendek dipanjangkan ke
// belakang (paling banyak 8x). Titik akhir, arah, laju, dan waktunya tidak diubah.
// ============================================================
import { hdr } from './star-view.js';

const POINTS = 140, PLAY = 4.2, FADE = 2.6;   // titik jejak; detik nyata: memutar, lalu memudar
const ARC = .3, STRETCH = 8;                  // busur terpendek yang digambar (rad), pembesaran terbesar
const PIECES = 22, FAINT = 2e-3;              // pecahan; daya terkecil yang digambar, terhadap puncak

const NOISE = `
  float h2(vec2 q){ q = fract(q * vec2(123.34, 456.21)); q += dot(q, q + 45.32); return fract(q.x * q.y); }
  float n2(vec2 x){ vec2 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  // Pijar: merah tua, jingga, kuning pucat, putih.
  vec3 fire(float x){ return mix(mix(vec3(.42, .07, .015), vec3(1., .42, .1), smoothstep(0., .4, x)), vec3(1., .93, .8), smoothstep(.35, 1., x)); }`;

export function createFireballView({ THREE, toScene, calm }) {
  const p3 = new THREE.Vector3(), q3 = new THREE.Vector3(), clip = new THREE.Vector4(), size2 = new THREE.Vector2(), UP = new THREE.Vector3(0, 0, 1);
  // Warna sudah dikalikan alfa: pijar menambah cahaya (alfa 0), asap menutupi.
  const blend = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide };

  // Bagian lintasan yang berpendar, disampel ulang merata terhadap waktu.
  function resample({ path, top }, thick) {
    const peak = Math.max(...path.map(p => p[6])), lit = p => p[6] >= FAINT * peak;
    const a = path.findIndex(lit), b = path.findLastIndex(lit), t0 = path[a][0], span = Math.max(1e-3, path[b][0] - t0), out = [];
    for (let i = 0, j = a; i < POINTS; i++) {
      const t = t0 + span * i / (POINTS - 1);
      while (j < b - 1 && path[j + 1][0] < t) j++;
      const p = path[j], q = path[Math.min(b, j + 1)], f = q === p ? 0 : Math.min(1, Math.max(0, (t - p[0]) / (q[0] - p[0]))), x = p.map((y, k) => y + (q[k] - y) * f);
      out.push({ pos: toScene([x[1], x[2], x[3]], new THREE.Vector3()).normalize().multiplyScalar(1 + thick * Math.max(.04, x[4] / top)), alt: x[4], speed: x[5], power: (x[6] / peak) ** .24, wide: x[7] });
    }
    // Panjangkan busur ke belakang dari titik akhirnya.
    const end = out.at(-1).pos.clone().normalize(), arc = end.angleTo(out[0].pos), more = Math.min(STRETCH, Math.max(1, ARC / Math.max(arc, 1e-6)));
    const back = out[0].pos.clone().normalize().addScaledVector(end, -end.dot(out[0].pos.clone().normalize())).normalize();
    if (more > 1 && arc > 1e-5) for (const x of out) {
      const r = x.pos.length(), t = end.angleTo(x.pos) * more;
      x.pos.copy(end).multiplyScalar(Math.cos(t)).addScaledVector(back, Math.sin(t)).multiplyScalar(r);
    }
    return { list: out, seconds: span };
  }

  // v = tampilan planet, entry = hasil Atmosphere.enter()
  function create(v, entry) {
    const thick = Math.min(.05, Math.max(.022, (v.look?.air?.[2] ?? 1.03) - 1)), { list, seconds } = resample(entry, thick), group = new THREE.Group();
    const view = { value: new THREE.Vector2(1, 1) }, width = { value: 10 }, clock = { value: 0 }, fade = { value: 1 }, seed = { value: Math.random() * 50 };
    group.scale.setScalar(v.base);

    // ---- Jejak ----
    const pos = new Float32Array(POINTS * 6), ahead = new Float32Array(POINTS * 6), data = new Float32Array(POINTS * 8), index = [];
    list.forEach((x, i) => {
      const step = q3.copy(list[Math.min(POINTS - 1, i + 1)].pos).sub(list[Math.max(0, i - 1)].pos);
      for (const s of [0, 1]) {
        x.pos.toArray(pos, 6 * i + 3 * s); step.toArray(ahead, 6 * i + 3 * s);
        data.set([i / (POINTS - 1), 2 * s - 1, x.power, Math.min(1.5, 1 + .12 * (x.wide - 1))], 8 * i + 4 * s);
      }
      if (i) index.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
    });
    const geo = new THREE.BufferGeometry().setIndex(index);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('ahead', new THREE.BufferAttribute(ahead, 3)); geo.setAttribute('data', new THREE.BufferAttribute(data, 4));
    const PROJECT = `uniform vec2 view; uniform float width;
      vec2 heading(vec3 p, vec3 d){ vec4 a = projectionMatrix * modelViewMatrix * vec4(p, 1.), b = projectionMatrix * modelViewMatrix * vec4(p + d, 1.);
        vec2 s = (b.xy / b.w - a.xy / a.w) * view; return length(s) > 1e-6 ? normalize(s) : vec2(1., 0.); }
      // Posisi di layar tetap, kedalamannya ditarik ke arah kamera, supaya gambar
      // datar yang diperbesar tidak terpotong lengkung planet.
      vec4 place(vec3 p){ vec4 m = modelViewMatrix * vec4(p, 1.), c = projectionMatrix * m; float R = length(modelViewMatrix[0].xyz);
        vec4 f = projectionMatrix * vec4(m.xyz * (1. - .12 * R / length(m.xyz)), 1.); c.z = f.z / f.w * c.w; return c; }`;
    const tail = new THREE.Mesh(geo, new THREE.ShaderMaterial({ ...blend, uniforms: { view, width, clock, fade, seed },
      vertexShader: `attribute vec3 ahead; attribute vec4 data; varying vec4 k; uniform float clock; ${PROJECT}
        void main(){ k = data; vec2 d = heading(position, ahead); float age = max(0., clock - data.x);
          gl_Position = place(position);
          float w = width * data.w * (.35 + .65 * data.z) * (.55 + min(1.2, 2.4 * age));   // asap mengembang
          gl_Position.xy += vec2(-d.y, d.x) * data.y * w / view * 2. * gl_Position.w; }`,
      fragmentShader: `varying vec4 k; uniform float clock, fade, seed; ${NOISE} void main(){
        float age = clock - k.x; if (age < 0.) discard;
        float n = n2(vec2(k.x * 46. + seed, k.y * 2.2 + seed)) * .6 + n2(vec2(k.x * 130. + seed, k.y * 5. - age * 3.)) * .4;
        float edge = abs(k.y) + (n - .5) * .5 * min(1., .25 + age * 4.);
        float core = exp(-pow(k.y / .28, 2.)), heat = k.z * exp(-age * 4.5) * (1. - .7 * smoothstep(.96, 1., k.x)) * pow(fade, 9.);
        float hot = heat * (core + .45 * (1. - smoothstep(.15, .95, edge)) * n * 1.6);
        float smoke = smoothstep(0., .1, age) * smoothstep(0., .55, k.z) * (1. - smoothstep(.95, 1., k.x)) * (1. - smoothstep(.25, 1., edge)) * (.35 + .5 * n) * fade * smoothstep(0., .04, k.x);
        gl_FragColor = vec4(fire(min(1., heat * 1.25)) * hot * smoothstep(0., .03, k.x) + vec3(.55, .52, .5) * smoke * .7, smoke * .7); }` }));

    // ---- Kepala: gelombang kejut melengkung di depan, plasma tertarik ke belakang ----
    const at = { value: new THREE.Vector3() }, going = { value: new THREE.Vector3(1, 0, 0) }, glow = { value: 0 };
    const quad = () => new THREE.PlaneGeometry(2, 2);
    const head = new THREE.Mesh(quad(), new THREE.ShaderMaterial({ ...blend, uniforms: { view, width, at, going, glow, clock, seed, hdr },
      vertexShader: `uniform vec3 at, going; varying vec2 q; ${PROJECT} void main(){ vec2 d = heading(at, going); q = position.xy * vec2(4.2, 2.6) - vec2(1.8, 0.);
        gl_Position = place(at);
        gl_Position.xy += (d * q.x + vec2(-d.y, d.x) * q.y) * width / view * 2. * gl_Position.w; }`,
      fragmentShader: `varying vec2 q; uniform float glow, clock, seed, hdr; ${NOISE} void main(){
        float r = length(q), back = max(0., -q.x), wide = .34 + .13 * back;                       // makin lebar ke belakang
        float n = n2(vec2(q.x * 2.4 + clock * 90. + seed, q.y * 4.)) * .65 + n2(vec2(q.x * 6. + clock * 170., q.y * 9.)) * .35;
        float body = exp(-pow(q.y / wide, 2.)) * exp(-back * .85) * (q.x > 0. ? exp(-pow(q.x / .3, 2.)) : 1.) * mix(1., .45 + n, min(1., back));
        float bow = exp(-pow((length(vec2(q.x + .35, q.y * .8)) - .85) / .1, 2.)) * smoothstep(-.35, .7, q.x);
        float halo = .16 * exp(-r * r * .9), lamp = glow * (body + halo);
        gl_FragColor = vec4(fire(min(1., glow * (.35 + body))) * lamp + vec3(.75, .8, .95) * bow * .4 * glow, 0.); if (hdr > .5) gl_FragColor = max(gl_FragColor - .5, 0.); }` }));

    // ---- Pecahan ----
    const rnd = i => { const x = Math.sin(i * 127.1 + seed.value) * 43758.5453; return x - Math.floor(x); };
    const bits = Array.from({ length: PIECES }, (_, i) => ({ lag: .01 + .2 * rnd(i) ** 1.3, a: 6.283 * rnd(i + 40), far: Math.sqrt(rnd(i + 80)), size: .3 + .7 * rnd(i + 120) ** 2 }));
    const bitPos = new THREE.BufferAttribute(new Float32Array(3 * PIECES), 3).setUsage(THREE.DynamicDrawUsage), bitGlow = new THREE.BufferAttribute(new Float32Array(2 * PIECES), 2).setUsage(THREE.DynamicDrawUsage);
    const pieces = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', bitPos).setAttribute('lamp', bitGlow), new THREE.ShaderMaterial({ ...blend, uniforms: { width },
      vertexShader: `attribute vec2 lamp; varying float k; ${PROJECT} void main(){ k = lamp.x; gl_Position = place(position); gl_PointSize = max(2., width * lamp.y); }`,
      fragmentShader: `varying float k; ${NOISE} void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = k * (1. - smoothstep(.2, 1., d)); if (a < .01) discard; gl_FragColor = vec4(fire(k * (1.15 - d * .5)) * a, 0.); }` }));

    // ---- Akhir: kilatan pendek dan cincin tekanan yang melebar sejajar permukaan ----
    const last = list.at(-1).pos, bang = { value: 0 }, loud = entry.fate === 'burst' || entry.fate === 'ground';
    const flash = new THREE.Mesh(quad(), new THREE.ShaderMaterial({ ...blend, uniforms: { view, width, at: { value: last }, bang, hdr },
      vertexShader: `uniform vec3 at; varying vec2 q; ${PROJECT} void main(){ q = position.xy; gl_Position = place(at); gl_Position.xy += q * width * 6. / view * 2. * gl_Position.w; }`,
      fragmentShader: `varying vec2 q; uniform float bang, hdr; ${NOISE} void main(){ float r = length(q), a = (1. - bang) * (1. - bang);
        float ball = exp(-pow(r / (.12 + .22 * bang), 2.)), soft = .3 * exp(-r * r * 9.) * (1. - smoothstep(.7, 1., r));
        gl_FragColor = vec4(fire(.25 + a) * (ball + soft) * a, 0.); if (hdr > .5) gl_FragColor = max(gl_FragColor - .5, 0.); }` }));
    const ring = new THREE.Mesh(quad(), new THREE.ShaderMaterial({ ...blend, uniforms: { bang },
      vertexShader: `varying vec2 q; void main(){ q = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec2 q; uniform float bang; void main(){ float r = length(q); gl_FragColor = vec4(vec3(.8, .84, .9) * exp(-pow((r - .92 * bang) / .035, 2.)) * .38 * (1. - bang) * (1. - smoothstep(.95, 1., r)), 0.); }` }));
    ring.position.copy(last).multiplyScalar(1.004);
    ring.quaternion.setFromUnitVectors(UP, p3.copy(last).normalize());
    flash.visible = ring.visible = pieces.visible = false;

    group.add(tail, pieces, head, ring, flash);
    group.traverse(o => { o.renderOrder = 6; o.frustumCulled = false; });
    head.layers.enable(2); flash.layers.enable(2);        // sumber bloom
    v.group.add(group);

    // Lebar menurut energi: butiran debu sampai asteroid 1 km.
    const kt = Math.max(1e-10, entry.energy / Atmosphere.TNT), bulk = Math.min(1.7, Math.max(.45, .45 + 1.1 * (Math.log10(kt) + 8) / 13));
    const s = { a: null, b: null, f: 0 }, x = { a: null, b: null, f: 0 }, up = new THREE.Vector3(), side = new THREE.Vector3();        // dipakai ulang tiap frame
    const sample = (to, x) => { const i = Math.min(POINTS - 1.001, Math.max(0, x * (POINTS - 1))), j = Math.floor(i); to.f = i - j; to.a = list[j]; to.b = list[j + 1]; }, mix = (s, k) => s.a[k] + (s.b[k] - s.a[k]) * s.f;
    const out = {
      group, entry, seconds, time: calm ? PLAY : 0, at: at.value, now: { alt: 0, speed: 0 }, landed: false, done: false,
      pace: seconds / PLAY,             // detik simulasi per detik nyata
      // dt = detik nyata; r = radius planet di layar (px)
      draw(dt, r, renderer) {
        out.time += dt;
        const k = Math.min(1, out.time / PLAY), after = Math.max(0, out.time - PLAY), ratio = renderer.getPixelRatio();
        sample(s, k);
        renderer.getDrawingBufferSize(view.value);
        width.value = ratio * Math.min(60, Math.max(2.5, r * .034)) * bulk;
        clock.value = k + after / PLAY;
        fade.value = Math.max(0, 1 - after / FADE);
        at.value.lerpVectors(s.a.pos, s.b.pos, s.f);
        going.value.copy(s.b.pos).sub(s.a.pos);
        out.now.alt = mix(s, 'alt'); out.now.speed = mix(s, 'speed');
        glow.value = mix(s, 'power') * Math.max(0, 1 - after * (loud ? 9 : 4)) * Math.min(1, k * 25);
        head.visible = glow.value > 0;
        const split = mix(s, 'wide') - 1;
        pieces.visible = split > .05 && after < .9;
        if (pieces.visible) for (let i = 0; i < PIECES; i++) {
          const b = bits[i], far = Math.min(1, split / 3) * b.far * .007 * bulk * (1 + after);
          sample(x, clock.value - b.lag);
          p3.lerpVectors(x.a.pos, x.b.pos, Math.min(1, x.f));
          q3.copy(x.b.pos).sub(x.a.pos).normalize();
          up.copy(p3).normalize(); up.addScaledVector(q3, -up.dot(q3)).normalize(); side.copy(q3).cross(up);
          p3.addScaledVector(up, far * Math.sin(b.a) * .5).addScaledVector(side, far * Math.cos(b.a)).addScaledVector(q3, after * .02 * b.size).toArray(bitPos.array, 3 * i);
          bitGlow.setXY(i, mix(x, 'power') * (.5 + .5 * b.size) * Math.max(0, 1 - after * 1.2), .75 * b.size);
        }
        bitPos.needsUpdate = bitGlow.needsUpdate = true;
        bang.value = Math.min(1, after / .9);
        flash.visible = ring.visible = loud && !calm && after > 0 && bang.value < 1;
        ring.scale.setScalar(.02 + .05 * bulk);
        out.landed = k >= 1;
        out.done = after >= FADE;
      }
    };
    return out;
  }
  return { create };
}
