// ============================================================
// FALLBACK DARURAT. Hanya bekerja pada dua keadaan: WebGL context hilang, atau sebuah
// shader gagal dikompilasi. Di luar itu modul ini tidak mengubah apa pun.
// ============================================================
export function createGuard({ THREE, renderer, scene, onLost, onRestored, onPlain }) {
  let lost = false;
  const canvas = renderer.domElement, failed = new Set();
  // renderer sudah memasang preventDefault dan menyusun ulang keadaannya sendiri; pendengar
  // ini terpasang sesudahnya, jadi saat onRestored dipanggil renderer sudah siap.
  canvas.addEventListener('webglcontextlost', () => { lost = true; onLost(); });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; onRestored(); });

  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    if (gl.isContextLost()) return;    // semua program tampak gagal saat context hilang
    console.error('Shader gagal dikompilasi', gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment));
    failed.add(program);
  };
  // Dipanggil setelah tiap frame: objek dengan shader rusak diberi material standar tanpa
  // tambahan shader. Efek hiasan (ShaderMaterial) yang rusak disembunyikan.
  function check() {
    if (!failed.size || lost) return;
    let changed = false;
    scene.traverse(o => {
      for (const m of [o.material].flat()) if (m && failed.has(renderer.properties.get(m).currentProgram?.program)) {
        changed = true;
        if (m.isShaderMaterial || m.userData.plain) { o.visible = false; m.visible = false; continue; }
        m.userData.plain = true;
        m.onBeforeCompile = THREE.Material.prototype.onBeforeCompile;
        m.customProgramCacheKey = () => 'plain';
        m.needsUpdate = true;
      }
    });
    failed.clear();
    if (changed) onPlain();
  }
  return { check, get lost() { return lost; } };
}
