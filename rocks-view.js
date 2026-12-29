// ============================================================
// BATUAN: satu atlas 4K (maps/rocks.jpg) untuk sabuk asteroid, debris tabrakan, cincin
// puing, dan asteroid buatan. Atlasnya 4096 x 2048, 2 x 2 jenis batu, dua kanal:
// R = terang, G = tinggi (relief). Rona hangat/dingin diturunkan dari terang yang kabur. Warna tiap batu tetap dari
// instanceColor, jadi berapa pun jumlah batunya, texture di GPU hanya satu.
// Pemakainya dihitung: begitu material terakhir dilepas, texture ikut dilepas dari GPU
// dan diunggah lagi bila ada batu baru.
// ============================================================
const PAD_U = 16 / 2048, PAD_V = 16 / 1024;   // tepi tiap petak yang mengulang polanya

export function createRocks({ THREE, load }) {
  const ready = { value: 0 }, users = new Set();
  // Selama atlasnya dimuat dipakai satu titik abu-abu, supaya shader-nya tidak perlu disusun ulang.
  const blank = new THREE.DataTexture(new Uint8Array([128, 128]), 1, 1, THREE.RGFormat);
  blank.needsUpdate = true;
  blank.userData.shared = true;        // disposeObject di index.html memanggil release(), bukan dispose()
  let atlas = null, asked = null;
  function fetchAtlas() {              // load() mengirimnya ke GPU sedikit demi sedikit
    const mine = asked = {};
    load('rocks.jpg', 2, () => asked === mine && users.size > 0).then(t => {
      if (asked !== mine) return t?.dispose();
      asked = null;
      if (!t) return;
      t.userData.shared = true;
      atlas = t; ready.value = 1;
      for (const m of users) m.map = m.bumpMap = t;
    });
  }
  function drop() { atlas?.dispose(); atlas = asked = null; ready.value = 0; for (const m of users) m.map = m.bumpMap = blank; }

  const HEIGHT = THREE.ShaderChunk.bumpmap_pars_fragment.replaceAll('vBumpMapUv ).x', 'vBumpMapUv ).g').replaceAll('dSTdx ).x', 'dSTdx ).g').replaceAll('dSTdy ).x', 'dSTdy ).g');
  // Dipasang pada MeshStandardMaterial. Pada InstancedMesh jenis batunya dibaca dari
  // atribut `tile`; pada mesh tunggal dari argumen tile.
  function wear(mat, tile = null, bump = 2) {
    const before = mat.onBeforeCompile, key = tile === null ? 'instance' : 'single', hook = before === THREE.Material.prototype.onBeforeCompile ? '' : before.toString().length;
    Object.assign(mat, { map: atlas ?? blank, bumpMap: atlas ?? blank, bumpScale: bump });
    mat.onBeforeCompile = (shader, r) => {
      before.call(mat, shader, r);
      Object.assign(shader.uniforms, { rockReady: ready, rockTile: { value: tile ?? 0 } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <uv_pars_vertex>', `#include <uv_pars_vertex>\n${tile === null ? 'attribute float tile;' : 'uniform float rockTile;\n#define tile rockTile'}`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vMapUv = vBumpMapUv = (vec2(mod(tile, 2.), floor(tile * .5 + .01)) + vec2(${PAD_U}, ${PAD_V}) + clamp(uv, 0., 1.) * vec2(${1 - 2 * PAD_U}, ${1 - 2 * PAD_V})) * .5;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\nuniform float rockReady;')
        .replace('#include <map_fragment>', `vec2 rock = mix(vec2(.5), vec2(texture2D(map, vMapUv).r, clamp(.5 + 2.5 * (textureLod(map, vMapUv, 6.).r - .5), 0., 1.)), rockReady);
          diffuseColor.rgb *= (.25 + 1.5 * rock.r) * mix(vec3(.9, .98, 1.08), vec3(1.1, 1.02, .92), rock.g);`)
        .replace('#include <bumpmap_pars_fragment>', HEIGHT);
    };
    mat.customProgramCacheKey = () => `rock ${key} ${hook}`;
    users.add(mat);
    if (!atlas && !asked) fetchAtlas();
    return mat;
  }
  // Atribut jenis batu untuk InstancedMesh berisi n batu.
  function tiles(mesh, n) {
    mesh.geometry.setAttribute('tile', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => i % 4), 1));
    return mesh;
  }
  // Ditunda ke akhir tugas: reset melepas sabuk lama lalu langsung membuat yang baru.
  function release(mat) {
    if (users.delete(mat)) queueMicrotask(() => { if (!users.size) drop(); });
  }
  return { wear, tiles, release, reload() { drop(); if (users.size) fetchAtlas(); }, get users() { return users.size; } };
}
