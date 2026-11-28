// Road surface, edge lines, kerbs, cones and the start/finish line + gantry
// (moved verbatim from view3d.js; restyled in step 3). Braking/coast overlays stay in view3d.js.
import * as THREE from 'three';
import { pbrSet, canvasTex } from './assets.js';

export function createTrackDecor({ scene }, T) {
  const { P, N, TK, ROAD_W, CONE_OFF, START_F, START_L, ribbon } = T;
  // road: Poly Haven "Asphalt Track", one tile per road width (4.5 m square)
  const roadGeo = ribbon(0, N, ROAD_W / 2, -ROAD_W / 2, 0.02);
  { const uv = []; for (let s = 0; s <= N; s++) uv.push(0, s / ROAD_W, 1, s / ROAD_W); roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); }
  const road = new THREE.Mesh(roadGeo, new THREE.MeshStandardMaterial({ ...pbrSet('asphalt_track'), roughness: 1, side: THREE.DoubleSide }));
  road.receiveShadow = true; scene.add(road);
  { const lineMat = new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: .6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });
    for (const side of [1, -1]) { const m = new THREE.Mesh(ribbon(0, N, side * (ROAD_W / 2 - .08), side * (ROAD_W / 2 - .22), 0.03), lineMat); m.receiveShadow = true; scene.add(m); } }
  // kerbs on tight corners
  const kerbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, side: THREE.DoubleSide });
  const kerbCol = s => (Math.floor(s / 1.5) % 2 ? [0.9, 0.12, 0.1] : [0.95, 0.95, 0.95]);
  for (let s = 5; s < N - 5; s++) if (TK.radius[s] < 30 && TK.radius[s - 1] >= 30) {
    let e = s; while (e < N - 5 && TK.radius[e + 1] < 30) e++;
    if (e - s < 4) continue;
    for (const side of [1, -1]) scene.add(new THREE.Mesh(ribbon(s, e, side * ROAD_W / 2, side * (ROAD_W / 2 + .7), 0.06, kerbCol), kerbMat));
  }
  // FS cones
  const coneGeo = new THREE.ConeGeometry(0.17, 0.48, 12); coneGeo.translate(0, 0.24, 0);
  function coneSet(color, offset, every, start = 0) {
    const ids = []; for (let s = start; s < N; s += every) ids.push(s);
    const m = new THREE.InstancedMesh(coneGeo, new THREE.MeshStandardMaterial({ color, roughness: .6 }), ids.length);
    const M = new THREE.Matrix4();
    ids.forEach((s, k) => { const p = P[s], l = T.Lft[s]; M.makeTranslation(p.x + l.x * offset, p.y, p.z + l.z * offset); m.setMatrixAt(k, M); });
    m.castShadow = true; scene.add(m);
  }
  coneSet('#1f5fff', CONE_OFF, 5); coneSet('#ffd21f', -CONE_OFF, 5, 2);
  { const big = new THREE.ConeGeometry(0.25, 0.75, 14); big.translate(0, .375, 0);
    for (const o of [CONE_OFF, -CONE_OFF]) for (const d of [-1, 1]) { const m = new THREE.Mesh(big, new THREE.MeshStandardMaterial({ color: '#ff7a00' }));
      const p = P[0], l = START_L, f = START_F; m.position.set(p.x + l.x * o + f.x * d, p.y, p.z + l.z * o + f.z * d); scene.add(m); } }
  createStartFinish(scene, T);
  return { update() {} };
}

export function createStartFinish(scene, T) {
  const { P, ROAD_W, START_F, START_L } = T;
  const chk = canvasTex(256, 64, (x, w, h) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 16, j * 16, 16, 16); } });
  const lg = new THREE.BufferGeometry(), lp = [], y0 = P[0].y + 0.07;
  for (const df of [-0.5, 0.5]) for (const o of [ROAD_W / 2, -ROAD_W / 2])
    lp.push(P[0].x + START_L.x * o + START_F.x * df, y0, P[0].z + START_L.z * o + START_F.z * df);
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  lg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  lg.setIndex([0, 1, 2, 1, 3, 2]);
  scene.add(new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ map: chk, side: THREE.DoubleSide })));
  const banner = canvasTex(1024, 128, (x, w, h) => { x.fillStyle = '#0d2a5c'; x.fillRect(0, 0, w, h); x.fillStyle = '#ffd21f'; x.fillRect(0, h - 14, w, 14);
    x.fillStyle = '#fff'; x.font = 'bold 64px system-ui'; x.textAlign = 'center'; x.fillText('ENDURANCE · START / FINISH', w / 2, 82); });
  const g = new THREE.Group(), post = new THREE.BoxGeometry(.3, 5, .3), pm = new THREE.MeshStandardMaterial({ color: '#d8dbe2' });
  const span = ROAD_W + 6.5;
  for (const sx of [-span / 2, span / 2]) { const m = new THREE.Mesh(post, pm); m.position.set(sx, 2.5, 0); m.castShadow = true; g.add(m); }
  const b = new THREE.Mesh(new THREE.BoxGeometry(span, 1.2, .25), [pm, pm, pm, pm, new THREE.MeshBasicMaterial({ map: banner }), new THREE.MeshBasicMaterial({ map: banner })]);
  b.position.y = 4.6; g.add(b);
  g.position.copy(P[0]); g.lookAt(P[0].x + START_F.x, P[0].y, P[0].z + START_F.z); scene.add(g);
}
