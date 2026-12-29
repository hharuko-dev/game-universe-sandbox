// ============================================================
// LANGIT: panorama Bima Sakti 8K (Solar System Scope, CC BY 4.0), dipasang menurut arah
// aslinya terhadap ekliptika. Ditambahkan di atas warna latar; sama persis di semua tampilan.
// ============================================================
const deg = Math.PI / 180;
// Koordinat ekliptika J2000 -> scene (x, z, -y)
const dir = (THREE, lon, lat) => new THREE.Vector3(Math.cos(lat * deg) * Math.cos(lon * deg), Math.sin(lat * deg), -Math.cos(lat * deg) * Math.sin(lon * deg));
export function galaxyFrame(THREE) {
  const north = dir(THREE, 180.023, 29.811), center = dir(THREE, 266.84, -5.536);
  center.addScaledVector(north, -center.dot(north)).normalize();
  return { north, center, east: new THREE.Vector3().crossVectors(north, center) };
}
// Langit digambar SESUDAH benda padat, tepat di bidang jauh: piksel yang tertutup planet tidak
// dihitung sama sekali. Hasil gambarnya sama. Yang memang di luar bidang jauh tetap terpotong.
export const AT_FAR = 'if (gl_Position.z < gl_Position.w) gl_Position.z = gl_Position.w;';
export function createSky({ THREE }) {
  const { north, center, east } = galaxyFrame(THREE);
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, hue: { value: null }, on: { value: 0 }, N: { value: north }, C: { value: center }, E: { value: east } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); ' + AT_FAR + ' }',
    fragmentShader: `varying vec3 d; uniform sampler2D map, hue; uniform float on; uniform vec3 N, C, E; void main(){
      vec3 v = normalize(d); float l = atan(dot(v, E), dot(v, C)) / 6.2831853, a = fract(.5 - l), b = fract(a + .5) - .5;
      vec2 at = vec2(fwidth(a) <= fwidth(b) + 1e-5 ? a : b, asin(clamp(dot(v, N), -1., 1.)) / 3.14159265 + .5);
      float y = texture2D(map, at).r; vec2 h = texture2D(hue, at).rg - .50196;
      vec3 c = clamp(y + vec3(1.402 * h.y, -.344136 * h.x - .714136 * h.y, 1.772 * h.x), 0., 1.);
      c = pow(c, vec3(1.667));                                        // berkasnya disimpan lebih terang (pangkat 0,6)
      c = pow(c, vec3(2.2)) * 1.15 * on;
      gl_FragColor = vec4(c, 1.);
      #include <colorspace_fragment>
      gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255. * step(.001, gl_FragColor.b);
    }`,
    side: THREE.BackSide, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });   // tidak transparent: harus digambar sebelum benda tembus pandang
  const dome = new THREE.Mesh(new THREE.SphereGeometry(12000, 48, 32), mat);
  dome.renderOrder = 1; dome.frustumCulled = false; dome.visible = false;
  return { dome, wear(map, hue) { mat.map = mat.uniforms.map.value = map; mat.hue = mat.uniforms.hue.value = hue; mat.uniforms.on.value = 1; dome.visible = true; } };
}
