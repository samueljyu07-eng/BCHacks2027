// Ground: grass + tarmac apron (moved verbatim from view3d.js; restyled in step 2).
import * as THREE from 'three';
import { canvasTex } from './assets.js';

export function createGround({ scene }, T) {
  const { P, N, TK, ROAD_W } = T;
  const xs = P.map(p => p.x), zs = P.map(p => p.z);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
  const grassTex = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#5aa845'; x.fillRect(0, 0, w, h);
    for (let k = 0; k < 2500; k++) { x.fillStyle = Math.random() < .5 ? '#4f9a3d' : '#66b450'; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); } }, { repeat: [120, 120] });
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ map: grassTex }));
  grass.rotation.x = -Math.PI / 2; grass.position.y = Math.min(...TK.y) - 0.35; grass.receiveShadow = true; scene.add(grass);
  const apronTex = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#8a8d94'; x.fillRect(0, 0, w, h);
    for (let k = 0; k < 4000; k++) { const v = 120 + Math.random() * 30 | 0; x.fillStyle = `rgb(${v},${v + 2},${v + 8})`; x.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); } }, { repeat: [40, 40] });
  // terrain that takes the road's height under/beside it and eases to the base level away from it
  const APRON_BASE = Math.min(...TK.y) - 0.2, GROUND_DROP = 0.03, CELL = 2;
  function groundY(x, z) {
    let dmin = Infinity, imin = 0; const d2 = new Float32Array(N);
    for (let i = 0; i < N; i++) { const dx = P[i].x - x, dz = P[i].z - z; d2[i] = dx * dx + dz * dz; if (d2[i] < dmin) { dmin = d2[i]; imin = i; } }
    dmin = Math.sqrt(dmin);
    let y;
    if (dmin < ROAD_W / 2 + 1.5) y = P[imin].y;
    else { let sw = 0, sy = 0;
      for (let i = 0; i < N; i++) { const e = Math.sqrt(d2[i]) - dmin; if (e > 8) continue; const w = Math.exp(-e / 1.5); sw += w; sy += w * P[i].y; }
      y = sy / sw; }
    const t = Math.min(1, Math.max(0, (dmin - 12) / 28));
    return THREE.MathUtils.lerp(y - GROUND_DROP, APRON_BASE, t * t * (3 - 2 * t));
  }
  const apronW = maxX - minX + 70, apronD = maxZ - minZ + 70;
  const apronGeo = new THREE.PlaneGeometry(apronW, apronD, Math.ceil(apronW / CELL), Math.ceil(apronD / CELL));
  apronGeo.rotateX(-Math.PI / 2); apronGeo.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
  { const pos = apronGeo.attributes.position; for (let v = 0; v < pos.count; v++) pos.setY(v, groundY(pos.getX(v), pos.getZ(v))); }
  apronGeo.computeVertexNormals();
  const apron = new THREE.Mesh(apronGeo, new THREE.MeshLambertMaterial({ map: apronTex }));
  apron.receiveShadow = true; scene.add(apron);
  return { groundY, baseY: grass.position.y, bounds: { minX, maxX, minZ, maxZ }, update() {} };
}
