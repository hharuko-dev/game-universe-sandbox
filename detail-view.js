// ============================================================
// RINCIAN PERMUKAAN DAN CAHAYA (Fase 9). Potongan shader untuk climate-view.js dan
// uniform-nya. Hanya menggambar; tidak ada yang kembali ke physics engine.
//
//   rincian dekat  saat satu texel peta lebih besar dari satu piksel, kawah kecil, kerikil,
//                  atau serat awan prosedural mengisi yang tidak ada di peta (rekaan)
//   gerhana        bayangan satelit di planet dan bayangan planet di satelit, dihitung dari
//                  jarak dan radius ASLI di engine, jadi letak dan lebar bayangannya benar
//                  walau bola planet digambar jauh lebih besar
//   bayangan awan dan bayangan cincin, lampu kota, aurora
// ============================================================
const MOONS = 4;
export const KIND = { none: 0, rock: 1, ice: 2, earth: 3, gas: 4 };

export const DETAIL_PARS = `
  uniform sampler2D nightMap, cloudMap, ringMap; uniform float dKind, dNight, dClouds, dRing, dLit, dTime, dSun; uniform vec3 dAurora, dBlood; uniform vec2 dEdge;
  uniform vec4 dMoon[${MOONS}]; uniform int dMoons;
  vec3 eclipse = vec3(1.);
  float hash1(vec3 q){ q = fract(q * .1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
  float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(mix(hash1(i), hash1(i + vec3(1,0,0)), f.x), mix(hash1(i + vec3(0,1,0)), hash1(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash1(i + vec3(0,0,1)), hash1(i + vec3(1,0,1)), f.x), mix(hash1(i + vec3(0,1,1)), hash1(i + vec3(1,1,1)), f.x), f.y), f.z); }
  // Kawah kecil: satu kemungkinan kawah per sel, delapan sel terdekat.
  float pock(vec3 p){
    vec3 b = floor(p - .5); float h = 0.;
    for (int i = 0; i < 8; i++) {
      vec3 o = b + vec3(i & 1, (i >> 1) & 1, i >> 2); float w = hash1(o + 3.7);
      if (w > .62) continue;
      vec3 c = o + .5 + .5 * (vec3(hash1(o + 11.), hash1(o + 23.), hash1(o + 41.)) - .5);
      float r = .1 + .38 * w * w * 2.6, d = length(p - c) / r;
      if (d < 1.6) h += r * (d < 1. ? 1.25 * d * d - 1. : .25 * (1.6 - d) / .6);
    }
    return h;
  }`;

// Dipasang di ujung map_fragment: P, lat, here, cWet, cIce, cHide sudah ada.
export const DETAIL = `
  #ifdef USE_MAP
  if (dKind > .5) {
    vec2 size = vec2(textureSize(map, 0)), texel = fwidth(vMapUv * size);
    float near = smoothstep(1.1, .3, max(texel.x * max(.05, cos(lat)), texel.y)) * (1. - cHide);
    if (near > .004) {
      float F = size.x * .06, px = length(fwidth(P)), h = 0., tone = 0.;
      if (dKind > 3.5) {                       // gas: serat halus yang mengikuti pita angin
        vec3 q = vec3(P.x, P.y * 5., P.z) * F * .35; float w = vn(q * .35);
        q += 2.4 * w; tone = (vn(q) * .6 + vn(q * 2.3 + 7.) * .4 - .5) * .16;
      } else {
        float a = 1., f = F, t = 0.;
        for (int i = 0; i < 5; i++) {
          float keep = smoothstep(.7, .25, px * f);
          if (keep <= 0.) break;
          h += a * keep * (vn(P * f + float(i) * 17.) - .5) / f; tone += a * keep * (vn(P * f * 1.3 + 40. + float(i) * 9.) - .5); a *= .8; f *= 2.1;
        }
        float dryLand = 1. - cWet;
        if (dKind < 1.5) { float a1 = pock(P * F * .3), a2 = px * F < .35 ? pock(P * F * .85 + 9.) : 0.; h += (a1 / .3 + a2 / .85) / F * 1.5; tone += .5 * a1 + .3 * a2; }
        h *= dryLand * (1. - .6 * cIce); tone *= .3 * dryLand * (1. - .5 * cIce);
        vec3 gx = dFdx(P), gy = dFdy(P), r1 = cross(gy, P), r2 = cross(P, gx); float det = dot(gx, r1);
        vec3 slope = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) / max(1e-12, abs(det));
        tilt += clamp(slope, -1.2, 1.2) * near * (dKind < 1.5 ? .8 : dKind < 2.5 ? .22 : .45);
      }
      diffuseColor.rgb *= 1. + near * tone;
    }
  }
  float noon = dot(P, cSun), dusk = mix(1., smoothstep(.06, -.14, noon), dLit);
  // Awan menaungi tanah: titik awan yang menghalangi bintang ada sedikit ke arah bintang.
  if (dClouds > .01 && noon > 0.) {
    vec3 Q = normalize(P + cSun * .007 / max(.25, noon)); vec2 a = vec2(atan(P.z, -P.x), asin(clamp(P.y, -1., 1.))), b = vec2(atan(Q.z, -Q.x), asin(clamp(Q.y, -1., 1.)));
    b -= a; b.x -= 6.2831853 * floor(b.x / 6.2831853 + .5);
    eclipse *= 1. - .55 * dClouds * texture2D(cloudMap, vMapUv + b / vec2(6.2831853, 3.14159265)).r;
  }
  // Lampu kota padam di tempat yang membeku, terpanggang, tergenang, atau terkena tabrakan.
  if (dNight > .01 && dusk > 0.) {
    float city = texture2D(nightMap, vMapUv).r * dNight * dusk * (1. - cIce) * (1. - cHide) * (1. - cFlood) * (1. - cCrust) * smoothstep(345., 322., here) * step(bodyT, 330.);
    for (int i = 0; i < 28; i++) { if (i >= craters) break; city *= smoothstep(1.1, 2.2, acos(clamp(dot(P, crater[i].xyz), -1., 1.)) / crater[i].w); }
    glow += vec3(1., .64, .30) * city * (.35 + 1.5 * city);
  }
  #else
  float noon = dot(P, cSun), dusk = mix(1., smoothstep(.06, -.14, noon), dLit);
  #endif
  if (dAurora.r + dAurora.g + dAurora.b > .001 && dusk > 0.) {
    vec3 M = vec3(.168, .982, .087); float m = dot(P, M), far = acos(clamp(abs(m), 0., 1.));
    if (far < .75) {
      float w = vn(P * 6. + vec3(0., dTime * .05, 0.)), x = (far - .37 - .14 * (w - .5)) / .028;
      vec3 e = normalize(cross(M, vec3(1., 0., 0.))), k = cross(M, e); float a = atan(dot(P, k), dot(P, e));
      float rays = .35 + .65 * vn(vec3(cos(a) * 34., sin(a) * 34., dTime * .35)), sheet = vn(vec3(cos(a) * 5., sin(a) * 5., dTime * .08));
      float arc = exp(-x * x) + .45 * exp(-(x - 2.6) * (x - 2.6) * .6);
      glow += mix(dAurora, dAurora.brg * .8, smoothstep(.2, -1.8, x)) * arc * rays * smoothstep(.25, .7, sheet) * dusk * .5;
    }
  }
  // Gerhana: bagian cakram bintang yang tertutup.
  for (int i = 0; i < ${MOONS}; i++) {
    if (i >= dMoons) break;
    vec3 v = dMoon[i].xyz - P; float l = length(v), on = dot(v, cSun) / l;
    if (on <= 0.) continue;
    float a = asin(min(1., dMoon[i].w / l)), sep = length(cross(v / l, cSun)); sep = asin(min(1., sep));
    float cover = smoothstep(0., 1., clamp((a + dSun - sep) / (2. * min(a, dSun)), 0., 1.)) * min(1., a * a / (dSun * dSun));
    eclipse *= mix(vec3(1.), dBlood, cover);
  }
  // Bayangan cincin: garis dari titik ini ke bintang memotong bidang ekuator.
  if (dRing > .5 && P.y * cSun.y < 0.) {
    float r = length(P - cSun * (P.y / cSun.y));
    if (r > dEdge.x && r < dEdge.y) eclipse *= 1. - .92 * texture2D(ringMap, vec2((r - dEdge.x) / (dEdge.y - dEdge.x), .5)).a;
  }`;

export function createDetail({ THREE }) {
  const LIGHT = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
  if (!THREE.ShaderChunk.lights_fragment_begin.includes(LIGHT)) console.warn('Bayangan gerhana tidak terpasang: chunk cahaya three.js berubah');
  const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(LIGHT, LIGHT + ' directLight.color *= eclipse;')
    // Cahaya isi datang dari arah kamera: ia tidak boleh membuat pantulan mengilap di laut.
    .replace('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', 'vec3 keepSpec = reflectedLight.directSpecular;\n$&')
    .replace('#if ( NUM_RECT_AREA_LIGHTS > 0 )', 'reflectedLight.directSpecular = keepSpec;\n$&');
  const time = { value: 0 }, v3 = new THREE.Vector3();
  function uniforms() {
    return { nightMap: { value: null }, cloudMap: { value: null }, ringMap: { value: null }, dKind: { value: 0 }, dNight: { value: 0 }, dClouds: { value: 0 }, dRing: { value: 0 }, dLit: { value: 1 }, dSun: { value: .005 },
      dAurora: { value: new THREE.Color(0) }, dBlood: { value: new THREE.Color(0) }, dEdge: { value: new THREE.Vector2(1, 2) }, dMoon: { value: Array.from({ length: MOONS }, () => new THREE.Vector4()) }, dMoons: { value: 0 }, dTime: time };
  }
  // list: [{ at: [x, y, z] arah dan jarak asli dalam scene, r }] relatif terhadap benda ini; R = radius aslinya.
  function shade(u, { list, R, sun, lit, turn, blood }) {
    u.dLit.value = +lit; u.dSun.value = Math.max(1e-4, Math.min(1.2, sun));
    let n = 0;
    if (lit) for (const o of list) {
      if (n >= MOONS) break;
      v3.copy(o.at).applyQuaternion(turn).divideScalar(R);
      u.dMoon.value[n++].set(v3.x, v3.y, v3.z, o.r / R);
    }
    u.dMoons.value = n;
    u.dBlood.value.set(blood);
  }
  return { uniforms, shade, time, LIGHTS };
}
