// Venue dressing: grandstands + trees (moved verbatim from view3d.js; restyled in step 4).
import * as THREE from 'three';

export function createVenue({ scene }, T, ground) {
  const { P, N, TK, Lft } = T, { groundY, bounds: { minX, maxX, minZ, maxZ } } = ground;
  let bestS = 0, bestLen = 0, s = 0;
  while (s < N) { if (TK.radius[s] > 150) { let e = s; while (e < N - 1 && TK.radius[e + 1] > 150) e++; if (e - s > bestLen) { bestLen = e - s; bestS = s; } s = e + 1; } else s++; }
  const standMat = new THREE.MeshStandardMaterial({ color: '#c9ced8' }), seatMat = new THREE.MeshStandardMaterial({ color: '#1d4fa8' });
  for (let k = 0; k < 3; k++) {
    const i = bestS + Math.round(bestLen * (0.2 + 0.3 * k)), p = P[i], l = Lft[i];
    const side = (k % 2 ? 1 : -1), g = new THREE.Group();
    for (let r = 0; r < 5; r++) { const m = new THREE.Mesh(new THREE.BoxGeometry(22, .8, 1.6), r % 2 ? standMat : seatMat); m.position.set(0, .4 + r * .8, -r * 1.5); m.castShadow = true; g.add(m); }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(23, .3, 9), standMat); roof.position.set(0, 6.2, -3.5); g.add(roof);
    const gx = p.x + l.x * side * 16, gz = p.z + l.z * side * 16, gy = groundY(gx, gz);
    g.position.set(gx, gy, gz); g.lookAt(p.x, gy, p.z); scene.add(g);
  }
  const trunk = new THREE.CylinderGeometry(.25, .35, 2.2, 6); trunk.translate(0, 1.1, 0);
  const crown = new THREE.ConeGeometry(2.2, 5, 7); crown.translate(0, 4.4, 0);
  const TN = 140, tm = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: '#6b4a2b' }), TN), cm = new THREE.InstancedMesh(crown, new THREE.MeshLambertMaterial({ color: '#2f7d3a' }), TN);
  const M = new THREE.Matrix4(), w = (maxX - minX) / 2 + 60, d = (maxZ - minZ) / 2 + 60, ox = (minX + maxX) / 2, oz = (minZ + maxZ) / 2;
  for (let k = 0; k < TN; k++) { const a = Math.random() * Math.PI * 2, rr = 1 + Math.random() * .6;
    const sc = .7 + Math.random() * .7; M.compose((() => { const x = ox + Math.cos(a) * w * rr, z = oz + Math.sin(a) * d * rr; return new THREE.Vector3(x, groundY(x, z), z); })(), new THREE.Quaternion(), new THREE.Vector3(sc, sc, sc));
    tm.setMatrixAt(k, M); cm.setMatrixAt(k, M); }
  scene.add(tm, cm);
  return { update() {} };
}
