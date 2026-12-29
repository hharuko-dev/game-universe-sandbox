// ============================================================
// TAMPILAN IKLIM DAN KOMPOSISI (Fase 6): es kutub, embun beku, laut, batuan atau
// besi yang tersingkap, uap, dan selubung gas di atas peta permukaan. Hanya membaca
// hasil climate.js. Yang terlihat adalah lapisan terluar: gas, lalu es atau laut,
// lalu silikat, lalu besi. Tanpa perubahan bahan, peta aslinya tetap dipakai dan
// hanya es musiman yang bergerak.
// ============================================================
const SEA_EARTH = .7079;               // tutupan laut Bumi sekarang (climate.js: cover)

import { DETAIL_PARS, DETAIL } from './detail-view.js';
import { hdr } from './star-view.js';

export function createClimateView({ THREE, detail }) {
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ramp = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

  // Dipasang di atas material impactView.surface(), yang menyediakan vBall dan n3().
  // Warna 4K disimpan sebagai terang (map, satu kanal) dan Cb/Cr setengah resolusi
  // (chromaMap), seperti di dalam JPEG: 16 MB per peta, bukan 43 MB. planar = 0 untuk
  // peta kecil biasa.
  const PLANAR = `#ifdef USE_MAP
    vec4 texel = texture2D(map, vMapUv);
    if (planar > .5) {
      vec2 hue = texture2D(chromaMap, vMapUv).rg - .50196;
      texel = sRGBTransferEOTF(vec4(clamp(texel.r + vec3(1.402 * hue.y, -.344136 * hue.x - .714136 * hue.y, 1.772 * hue.x), 0., 1.), 1.));
    }
    diffuseColor *= texel;
  #endif`;
  function attach(mat) {
    const data = new Uint8Array(4 * Climate.N), map = new THREE.DataTexture(data, Climate.N, 1), before = mat.onBeforeCompile;
    map.magFilter = map.minFilter = THREE.LinearFilter;
    mat.climateMap = map;              // supaya disposeObject ikut melepas texture ini
    const u = mat.userData.climate = {
      cMap: { value: map }, cOn: { value: 0 }, cIcy: { value: 0 }, cCrust: { value: 0 }, cIron: { value: 0 }, cEarth: { value: 0 },
      cDry: { value: 0 }, cFlood: { value: 0 }, cSea: { value: 0 }, cSteam: { value: 0 }, cGas: { value: 0 }, cClear: { value: 1 },
      cSun: { value: new THREE.Vector3(1, 0, 0) }, cSwing: { value: 0 }, cLock: { value: 0 }, cCells: { value: 3 }, cCloud: { value: 0 }, cBand: { value: 0 }, cFlow: { value: 0 }, cStress: { value: 0 }, cHot: { value: 0 }, cBake: { value: 0 }, cTint: { value: new THREE.Color(0xc8b090) }
    };
    const extra = mat.userData.detail = detail.uniforms();
    const paint = mat.userData.paint = { planar: { value: 0 }, chromaMap: { value: null } };
    mat.onBeforeCompile = (shader, r) => {
      before.call(mat, shader, r);
      Object.assign(shader.uniforms, u, paint, extra, { hdr });
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <emissivemap_pars_fragment>', `#include <emissivemap_pars_fragment>
          uniform sampler2D cMap, chromaMap; uniform float planar, hdr; vec3 ember = vec3(0.); uniform float cOn, cIcy, cCrust, cIron, cEarth, cDry, cFlood, cSea, cSteam, cGas, cClear, cSwing, cLock, cCells, cCloud, cBand, cFlow, cStress, cHot, cBake; uniform vec3 cSun, cTint; float cWet = 0., cIce = 0., cHide = 0., cMatte = 0.;
          // Noise bertumpuk; tiap lapis diputar supaya kisinya tidak terlihat.
          const mat3 TURN = mat3(.0, .8, .6, -.8, .36, -.48, -.6, -.48, .64);
          float f3(vec3 p, int n){ float s = 0., a = .5, t = 0.; for (int i = 0; i < 7; i++) { if (i >= n) break; s += a * n3(p); t += a; a *= .52; p = TURN * p * 2.07 + 4.3; } return s / t; }
          ${DETAIL_PARS}`)
        .replace('#include <map_fragment>', `${PLANAR}
          vec3 P = normalize(vBall);
          float lat = asin(clamp(P.y, -1., 1.));
          vec4 z = texture2D(cMap, vec2(lat / 3.14159265 + .5, .5));
          // Suhu setempat: pita lintangnya ditambah beda siang dan malam
          float here = z.b * 2000. + cSwing * (dot(P, cSun) - .15);
          if (cOn > .5) {
            float night = smoothstep(12., 40., cSwing) * step(.02, max(z.a, z.r));
            z.r = mix(z.r, smoothstep(274., 255., here), night);
            vec3 q = diffuseColor.rgb;
            // Bobot tiap lapisan lebih dulu: noise yang bobotnya nol tidak ikut dihitung. Gambarnya sama.
            float melted = cIcy * (1. - z.r);
            float blue = cEarth * smoothstep(.0, .035, diffuseColor.b - diffuseColor.r) * (1. - smoothstep(.25, .5, diffuseColor.r));   // laut di peta Bumi
            float baked = cBake * (1. - z.r) * smoothstep(325., 385., here);
            float cap = (1. - cIcy) * smoothstep(.72, .86, abs(P.y)) * (1. - smoothstep(0., .25, max(z.r, z.g)));
            bool ground = max(cCrust, melted) > 0. || baked > 0. || cap > 0. || z.r >= .004 || cDry > 0. && blue > 0.;
            float a = .5, t = .5, grain = 1.;
            if (ground || cSea >= .002 || cFlood >= .002 || cSteam > 0. || cGas > 0.) {
              a = f3(P * 2.6 + 11., 6);       // rata-rata 0,5
              t = clamp((a - .5) / .52 + .5, 0., 1.);                     // kira-kira merata 0..1
            }
            const vec3 SEA = vec3(.010, .045, .115), ICE = vec3(.77, .87, .96), FROST = vec3(.80, .77, .73);
            if (ground) { float fine = f3(P * 11. + 5., 7), pits = 1. - abs(2. * f3(P * 6. + 21., 6) - 1.); grain = .45 + .95 * fine + .35 * smoothstep(.8, 1., pits) - .12; }
            vec3 crust = mix(vec3(.17, .145, .12), vec3(.30, .265, .22), t) * grain;
            if (cIron > 0. && ground) crust = mix(crust, mix(vec3(.10, .095, .095), vec3(.20, .115, .075), smoothstep(.46, .66, f3(P * 3.4 + 7., 6))) * grain, cIron);
            // Peta Bumi: dasar laut yang mengering atau daratan yang tergenang
            float dry = blue * smoothstep(-.04, .04, cDry * 1.08 - .04 - t);
            q = mix(q, vec3(.20, .165, .12) * grain, dry);
            // Terpanggang: tanaman dan tanah mengering jadi cokelat jingga
            q = mix(q, mix(vec3(.23, .105, .045), vec3(.52, .27, .12), t) * (.45 + .65 * grain) + .12 * q, .88 * baked * (1. - blue * (1. - dry)));
            // Es pada peta yang seharusnya sudah mencair
            float white = (1. - cIcy) * smoothstep(.72, .86, abs(P.y)) * smoothstep(.22, .5, min(q.r, min(q.g, q.b)));
            q = mix(q, crust, white * (1. - smoothstep(0., .25, max(z.r, z.g))));
            q = mix(q, crust, max(cCrust, melted));
            cWet = mix(smoothstep(-.03, .03, cSea * 1.06 - .03 - t) * step(.002, cSea), max(blue * (1. - dry) * (1. - cCrust), step(.002, cFlood) * smoothstep(-.03, .03, cFlood * 1.06 - .03 - t)), cEarth);
            cWet *= mix(1., melted, cIcy);
            q = mix(q, SEA, cWet * (1. - blue * (1. - cCrust)));
            float edge = z.r >= .004 || z.g >= .004 ? clamp((f3(P * 7. + 5., 5) - .5) / .52 + .5, 0., 1.) : 1.;
            cIce = (1. - cIcy) * smoothstep(-.12, .12, z.r * 1.24 - .12 - edge) * step(.004, z.r);
            q = mix(q, ICE * (.9 + .1 * grain), cIce * .93);
            float rime = smoothstep(-.12, .12, z.g * 1.24 - .12 - edge) * step(.004, z.g);
            q = mix(q, FROST, rime * .85);
            q = mix(diffuseColor.rgb, q, cClear);
            // Uap air tebal dan selubung hidrogen/helium menutupi permukaan
            if (cSteam > 0. || cGas > 0.) {
              float sw = f3(vec3(P.x * 2., P.y * 9., P.z * 2.) + 1.6 * a, 6), band = .5 + .5 * sin(P.y * 22. + 3. * (sw - .5));
              q = mix(q, vec3(.72, .70, .66) * (.88 + .2 * sw), cSteam);
              q = mix(q, mix(vec3(.42, .33, .24), vec3(.72, .64, .52), .6 * band + .4 * sw), cGas);
            }
            cHide = max(cSteam, cGas); cMatte = max(max(cHide, dry), max(max(cCrust, melted), cIce));
            float seen = cClear * (1. - cSteam) * (1. - cGas);
            cWet *= seen * (1. - cIce); cIce *= seen;
            diffuseColor.rgb = q;
          }
          // Awan dan pita angin. Pita bergerak berlawanan arah; dua fase bergantian supaya
          // polanya tidak tergulung habis.
          if (cCloud > .01 || cBand > .01) {
            float wave = cos(2. * cCells * lat), jet = cos(2. * cCells * lat + 1.2), puff = 0., haze = 0.;
            for (int k = 0; k < 2; k++) {
              float t = fract(cFlow + .5 * float(k)), turn = (t - .5) * 1.6 * jet, c = cos(turn), s = sin(turn);
              vec3 w = vec3(c * P.x + s * P.z, P.y, c * P.z - s * P.x);
              float m = 1. - abs(2. * t - 1.), long_ = mix(1.2, .55, smoothstep(2., 9., cCells));
              puff += m * f3(w * vec3(long_, 1. + .35 * cCells, long_) * 3.2 + 9. * float(k), 6);
              haze += m * f3(w * vec3(1., 2. + .5 * cCells, 1.) * 1.8 + 31. + 9. * float(k), 5);
            }
            if (cBand > .01) {
              float band = .5 + .5 * sin(2. * cCells * lat + 2.4 * (haze - .5)), dark = .62 + .5 * haze;
              diffuseColor.rgb = mix(diffuseColor.rgb, mix(cTint * .55, mix(cTint, vec3(1.), .35), band) * dark, cBand);
            }
            float rise = mix(.5 + .5 * wave, smoothstep(-.1, .9, dot(P, cSun)), cLock);     // udara naik di sini: berawan
            float cloud = smoothstep(.0, .22, puff - mix(.72, .36, clamp(cCloud * (.35 + rise), 0., 1.)));
            cloud *= smoothstep(0., .1, cCloud);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86, .88, .9), cloud * .92);
            cHide = max(cHide, cloud); cMatte = max(cMatte, cloud); cWet *= 1. - cloud;
          }
          // Di atas 500 C kerak retak dan lava terlihat; makin panas makin lebar, lalu
          // seluruh permukaan meleleh.
          if (cHot > .01 && here > 740.) {
            float open = smoothstep(740., 1150., here), shell = n3(P * 7.) * .55 + n3(P * 17. + 4.) * .3 + n3(P * 41.) * .15;
            float vein = max(1. - abs(2. * f3(P * 3.2 + 13., 3) - 1.), .97 * (1. - abs(2. * f3(P * 6.5 + 2., 2) - 1.)));
            float wide = mix(.045, .22, open), line = smoothstep(1. - wide, 1. - .3 * wide, vein) * smoothstep(740., 790., here) * cHot;
            diffuseColor.rgb *= mix(1., mix(.55, .2, open), cHot);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.03, .015, .01), line);
            glow += mix(vec3(1.5, .34, .04), vec3(1.9, .85, .22), line * open) * line;
            glow += fire(here * (1.42 - 1.15 * shell)) * .7 * smoothstep(950., 1250., here) * cHot;
          }
          // Hampir pecah: retakan membara di ekuator, tempat gaya sentrifugal terbesar
          if (cStress > .01) {
            float crack = 1. - abs(2. * f3(P * vec3(9., 5., 9.) + 3., 5) - 1.), belt = exp(-pow(lat / (.2 + .5 * cStress), 2.));
            crack = smoothstep(1. - .1 * cStress, 1. - .035 * cStress, crack) * belt * cStress;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.03), crack * .8);
            glow += vec3(1.3, .42, .1) * crack * crack;
          }
          ember = glow;                // lava, kawah panas, dan gelombang kejut; bukan lampu kota atau aurora
          ${DETAIL}`)
        .replace('#include <lights_fragment_begin>', detail.LIGHTS)
        // Bahu lembut: bagian yang sangat terang dimampatkan, bukan terpotong putih, jadi pita dan salju tetap berdetail.
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
          gl_FragColor.rgb = mix(gl_FragColor.rgb, .6 + .4 * (1. - exp(-(gl_FragColor.rgb - .6) / .4)), step(.6, gl_FragColor.rgb));
          if (hdr > .5) gl_FragColor = vec4(.14 * max(ember - .8, 0.), 1.);        // sumber bloom: hanya pijar di atas ambang`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec3 smoothN = normalize(vNormal);
          normal = normalize(mix(smoothN, normal, smoothstep(.04, .34, abs(dot(smoothN, normalize(vViewPosition))))));       // di tepi piringan relief memipih, supaya tidak jadi garis putih patah-patah
          if (cOn > .5) normal = normalize(mix(normal, smoothN, max(cHide, .7 * cIce)));`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          if (cOn > .5) roughnessFactor = mix(mix(roughnessFactor, .95, cMatte), .38, cWet * (1. - cEarth * (1. - cFlood)));
          if (dKind > 1.5 && dKind < 2.5) roughnessFactor *= mix(1., .66, smoothstep(.3, .75, dot(diffuseColor.rgb, vec3(.33))));     // es terang lebih licin daripada tanah gelap
          roughnessFactor *= 1. - .3 * cWet;`);
    };
    mat.customProgramCacheKey = () => 'climate';
    return mat;
  }

  // s = keadaan dari Climate.make(), r = hasil Climate.report(), w = hasil Climate.winds().
  // Yang ditulis di sini adalah tujuannya; ease() mendekatinya tiap frame.
  function draw(v, s, r, w) {
    const u = v.ball?.material.userData.climate;
    if (!u) return;
    const { data } = u.cMap.value.image, to = v.climateGoal ??= {}, set = (k, x) => { to[k] = x; };
    for (let i = 0; i < Climate.N; i++) { data[4 * i] = 255 * s.ice[i]; data[4 * i + 1] = 255 * ramp(1, 60, s.snow[i]); data[4 * i + 2] = clamp((s.T[i] + r.heat) / 2000) * 255; data[4 * i + 3] = r.left > 1 ? 255 : 0; }
    u.cMap.value.needsUpdate = true;
    const earth = s.kind === 'sea', gas = s.kind === 'gas';
    set('cIcy', +(s.kind === 'icy'));
    set('cEarth', +earth);
    set('cIron', r.iron);
    set('cCrust', clamp(Math.max(gas ? 1 - r.gas : 0, s.veil ? 1 - r.veil : 0, Math.abs(r.iron - s.rock0) * 1.2)));
    set('cDry', earth ? 1 - clamp(r.sea / SEA_EARTH) : 0);
    set('cFlood', earth ? clamp((r.sea - SEA_EARTH - .004) / (.995 - SEA_EARTH)) : 0);
    set('cSea', gas ? r.sea * (1 - r.gas) : r.sea > .02 ? r.sea : 0);
    const dried = ramp(355, 400, r.mean);        // permukaan yang mengering harus tetap terlihat
    set('cSteam', ramp(-.5, .8, Math.log10(Math.max(1e-9, r.vapor))) * (1 - .85 * dried));
    set('cBake', +(!gas && !s.veil && s.kind !== 'icy' && (earth || s.wet0 > .05)));
    set('cHot', gas ? 0 : 1 - (s.veil ? r.veil : 0));
    set('cGas', gas ? 0 : r.gas);
    set('cClear', gas && r.gas > .999 ? 0 : 1 - r.veil);
    // Angin dibanding putaran aslinya: selama putarannya tidak diubah, peta aslinya tetap dipakai.
    const off = s.omega0 ? ramp(.15, .7, Math.abs(Math.log(Math.max(1e-9, s.omega) / s.omega0))) : 0;
    s.cover0 ??= w.cover;
    set('cCells', w.cells); set('cSwing', w.swing); set('cLock', +(w.still && w.swing > 5));
    set('cCloud', gas || s.veil && r.veil > .5 ? 0 : Math.max(w.cover - s.cover0, off * w.cover) * (1 - .9 * dried));
    set('cBand', gas && r.gas > .5 ? .9 * off : 0);
    v.scorch = r.heat + w.swing; for (let i = 0, top = 0; i < Climate.N; i++) if (s.T[i] > top) { v.scorch += s.T[i] - top; top = s.T[i]; }
    v.flow = Math.min(.09, .012 + w.speed / 1500);
    if (v.look) u.cTint.value.set(v.look.tint ?? v.look.trail ?? 0xc8b090);
    u.cOn.value = +(!(gas && r.gas > .999) && !(s.veil && r.veil > .999 && !r.gas && r.vapor < .3));
    if (v.clouds) { v.clouds.material.opacity = clamp(r.liquid / .3, .12 * +(r.sea > .05), 1) * (1 - off); v.clouds.visible = v.clouds.material.opacity > .01; }
    if (v.air && !gas) { v.airK ??= v.air.material.uniforms.k.value; v.air.material.uniforms.k.value = v.airK * Math.min(2.2, ((s.pressure + r.air) / (s.p0 || 1)) ** .7) * (1 - .6 * Math.max(to.cSteam, to.cGas)); }
  }

  // Dipanggil tiap frame: nilai bergeser halus ke tujuannya, dan arah bintang diperbarui.
  // sun = arah ke bintang di kerangka bola; stress = putaran dibanding batas pecahnya.
  function ease(v, seconds, sun, stress, moving) {
    const u = v.ball?.material.userData.climate;
    if (!u) return;
    const k = v.eased ? 1 - Math.exp(-seconds * 5) : 1;
    if (v.climateGoal) { for (const [n, x] of Object.entries(v.climateGoal)) u[n].value += (x - u[n].value) * k; v.eased = true; }
    u.cSun.value.copy(sun);
    u.cFlow.value = (u.cFlow.value + (moving ? seconds : 0) * (v.flow ?? 0)) % 1;
    u.cStress.value += (ramp(.7, 1, stress) - u.cStress.value) * k;
  }

  // Adakah bagian yang cukup panas untuk berpendar (lava, kawah segar, gelombang kejut)?
  function glows(v) {
    const { surface: s, climate: c } = v.ball?.material.userData ?? {};
    if (!s) return false;
    if (s.bodyT.value > 1000 || s.waveA.value > .3 || c && c.cOn.value > .5 && c.cHot.value > .01 && v.scorch > 760) return true;
    for (let i = 0; i < s.craters.value; i++) if (s.craterT.value[i] > 1400) return true;
    return false;
  }

  return { attach, draw, ease, glows };
}
