// ============================================================
// ATMOSFER: hamburan cahaya tunggal sepanjang garis pandang, di dalam selubung yang
// digambar lebih tebal dari aslinya. Hanya menggambar.
//
// Di tiap titik sampel: kerapatan udara turun eksponensial, cahaya bintang sampai di sana
// setelah menembus udara (fungsi Chapman), lalu sebagian dihamburkan ke kamera. Warna yang
// paling banyak dihamburkan juga paling cepat habis di jalur panjang, jadi garis senja
// memerah di Bumi dan membiru di Mars tanpa warna khusus.
// Uniform k dipakai climate-view.js untuk menebalkan atau menipiskan udaranya.
// ============================================================
export function createAir({ THREE, star, globes }) {
  const vertexShader = `varying vec3 P; varying vec3 O, L; uniform vec3 star; uniform float size;
    void main(){ P = position / size; O = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz / size;
      L = normalize(inverse(mat3(modelMatrix)) * (star - modelMatrix[3].xyz) + 1e-9);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
  const fragmentShader = `varying vec3 P; varying vec3 O, L; uniform vec3 beta; uniform float k, thick;
    const int N = 12;
    float chapman(float X, float h, float m){
      float c = sqrt(1.5708 * (X + h));
      if (m >= 0.) return c / ((c - 1.) * m + 1.) * exp(-h);
      float s = sqrt(max(0., 1. - m * m)), x0 = s * (X + h);
      return 2. * sqrt(1.5708 * x0) * exp(min(20., X - x0)) - c / ((c - 1.) * -m + 1.) * exp(-h);
    }
    void main(){
      vec3 d = normalize(P - O); float H = (thick - 1.) * .2, s = .085 * k / H;
      float b = dot(P, d), pp = dot(P, P), end = -b + sqrt(max(0., b * b - pp + thick * thick)), g = b * b - pp + 1.;
      bool ground = g > 0. && b < 0.;
      if (ground) end = -b - sqrt(g);
      float seg = end / float(N), od = 0.; vec3 sum = vec3(0.);
      for (int i = 0; i < N; i++) {
        vec3 q = P + d * seg * (float(i) + .5); float r = length(q), h = max(0., r - 1.) / H, rho = exp(-h) * seg;
        od += rho * .5;
        sum += rho * exp(-beta * s * (od + H * min(60., chapman(1. / H, h, dot(q / r, L)))));
        od += rho * .5;
      }
      float c = dot(d, L), ray = .75 * (1. + c * c), mie = .12 * (1. - .58) / pow(1.58 - 1.52 * c, 1.5);
      vec3 light = sum * s * (beta * ray + mie) * 1.25;
      if (ground) light *= 1. - .6 * smoothstep(0., .6, -dot(P + d * end, d));       // tegak lurus ke bawah permukaan tetap jernih
      vec3 col = pow(1. - exp(-light), vec3(1. / 1.4));
      float veil = (1. - exp(-dot(beta, vec3(.333)) * s * od)) * (ground ? .55 : .35);
      float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
      gl_FragColor = vec4(max(vec3(0.), col * (1. - .25 * veil) + n / 255. * step(.004, col.b)), veil * max(col.r, max(col.g, col.b)));
    }`;
  // [warna, kekuatan, tebal] seperti di tabel PLANET
  return (size, [color, power, thick]) => {
    const c = new THREE.Color(color), top = Math.max(c.r, c.g, c.b);
    return globes(new THREE.Mesh(undefined, new THREE.ShaderMaterial({
      uniforms: { beta: { value: new THREE.Vector3(c.r / top, c.g / top, c.b / top) }, k: { value: power }, thick: { value: thick }, size: { value: size }, star },
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })), size * thick, 128, 80);
  };
}
