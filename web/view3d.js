// 3D race view: judges' track.csv geometry dressed FS-style, EV1 active car + baseline ghost,
// chase / driver-POV cameras and a steering-wheel HUD. Reads the shared race state from index.html
// (S, raceT, carMeta, carState, idxAt are top-level bindings of the classic script).
import * as THREE from 'three';
import { GLTFLoader } from './vendor/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from './vendor/jsm/loaders/HDRLoader.js';
import { Sky } from './vendor/jsm/objects/Sky.js';

const R = window.RACE, TK = R.track, N = TK.x.length, LAP = R.lapLength;
const ROAD_W = 4.5, CONE_OFF = 2.9, CAR_SCALE = 1.52, CAR_LIFT = 0.397 * CAR_SCALE;
const host = document.getElementById('view3d');
const $ = id => document.getElementById(id);

// ---------------- renderer / scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
host.prepend(renderer.domElement);
renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;border-radius:8px';

const scene = new THREE.Scene();
scene.background = new THREE.Color('#9cd2ff');            // shown only until the sky dome is drawn
scene.fog = new THREE.Fog('#dfe9ee', 120, 700);              // ~ the sky shader's horizon colour
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 2000);
const SUN_DIR = new THREE.Vector3(30, 60, 20).normalize();  // same offset the shadow-casting sun uses in loop()
// visible sky: three.js Preetham Sky shader (follows the camera; draws at the far plane)
const sky = new Sky(); sky.scale.setScalar(1000); sky.frustumCulled = false; scene.add(sky);
Object.assign(sky.material.uniforms, { turbidity: { value: 2 }, rayleigh: { value: 1 }, mieCoefficient: { value: 0.005 },
  mieDirectionalG: { value: 0.8 }, cloudCoverage: { value: 0.35 } });
sky.material.uniforms.sunPosition.value.copy(SUN_DIR);
// with a high noon sun the Preetham sky saturates to white under ACES at this scene's 1.05 exposure,
// so scale only the sky (0.18 gives a deep blue zenith fading to a pale horizon that matches the fog)
sky.material.uniforms.skyExposure = { value: 0.18 };
sky.material.fragmentShader = 'uniform float skyExposure;\n' + sky.material.fragmentShader
  .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * skyExposure, 1.0 );');
// lighting / reflections: Poly Haven "Kloofendal 43d Clear (Pure Sky)" HDRI, CC0 (polyhaven.com)
{ const pmrem = new THREE.PMREMGenerator(renderer);
  new HDRLoader().load('./assets/polyhaven/kloofendal_43d_clear_puresky_1k.hdr', hdr => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(hdr).texture; scene.environmentIntensity = 0.8;
    hdr.dispose(); pmrem.dispose(); }); }
scene.add(new THREE.HemisphereLight('#e8f4ff', '#4f7a3a', 0.6));
const sun = new THREE.DirectionalLight('#fff6e0', 2.4);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 200 });
scene.add(sun, sun.target);

// ---------------- track geometry from track.csv ----------------
const cx = TK.x.reduce((a, b) => a + b) / N, cz = TK.z.reduce((a, b) => a + b) / N;
const P = TK.x.map((x, i) => new THREE.Vector3(x - cx, TK.y[i], -(TK.z[i] - cz)));   // world: z flipped so it matches the minimap
// track.csv's first two samples are a GPS-style glitch (0.3 m / 0.4 m apart, swinging 84° / 53° off line,
// after a 2.45 m jump from the last sample). Re-space them evenly on the straight from P[N-1] to P[2] so the
// road edges run flush through the start line. Presentation only; race data is untouched.
for (const k of [0, 1]) P[k] = P[N - 1].clone().lerp(P[2], (k + 1) / 3);
const F = P.map((_, i) => P[(i + 1) % N].clone().sub(P[(i - 1 + N) % N]).normalize());
const Lft = F.map(f => new THREE.Vector3(f.z, 0, -f.x).normalize());                   // left of travel
// track.csv is noisy right at the start line (sub-metre, zig-zagging samples), so the start/finish
// furniture uses one level direction averaged over ~6 m either side instead of the per-sample tangent
const START_F = P[6].clone().sub(P[N - 6]).setY(0).normalize();
const START_L = new THREE.Vector3(START_F.z, 0, -START_F.x);

function pointAt(ld) {                       // fractional metre along the lap
  ld = ((ld % N) + N) % N; const k = Math.floor(ld), u = ld - k;
  return P[k].clone().lerp(P[(k + 1) % N], u);
}
function ribbon(from, to, off0, off1, yLift, colorFn) { // strip between lateral offsets, metres [from,to)
  const pos = [], col = [], idx = []; let n = 0;
  for (let s = from; s <= to; s++) {
    const i = ((s % N) + N) % N, p = P[i], l = Lft[i];
    for (const o of [off0, off1]) { pos.push(p.x + l.x * o, p.y + yLift, p.z + l.z * o); const c = colorFn ? colorFn(s) : [1, 1, 1]; col.push(...c); }
    if (s > from) { const a = n - 2, b = n - 1, c = n, d = n + 1; idx.push(a, b, c, b, d, c); }
    n += 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); } return t;
}

// ground: grass + circuit tarmac apron (FS UK runs on Silverstone's tarmac)
const xs = P.map(p => p.x), zs = P.map(p => p.z);
const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
const grassTex = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#5aa845'; x.fillRect(0, 0, w, h);
  for (let k = 0; k < 2500; k++) { x.fillStyle = Math.random() < .5 ? '#4f9a3d' : '#66b450'; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); } }, [120, 120]);
const grass = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshLambertMaterial({ map: grassTex }));
grass.rotation.x = -Math.PI / 2; grass.position.y = Math.min(...TK.y) - 0.35; grass.receiveShadow = true; scene.add(grass);
const apronTex = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#8a8d94'; x.fillRect(0, 0, w, h);
  for (let k = 0; k < 4000; k++) { const v = 120 + Math.random() * 30 | 0; x.fillStyle = `rgb(${v},${v + 2},${v + 8})`; x.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); } }, [40, 40]);
// The apron is terrain, not a flat sheet: track.csv climbs ~3.2 m, so the ground takes the road's height
// under and beside it, blends smoothly between nearby track sections, and eases down to the flat grass
// level toward the edges. It sits GROUND_DROP below the road surface so the road stays visible on top.
const APRON_BASE = Math.min(...TK.y) - 0.2, GROUND_DROP = 0.03, CELL = 2;
function groundY(x, z) {
  let dmin = Infinity, imin = 0; const d2 = new Float32Array(N);
  for (let i = 0; i < N; i++) { const dx = P[i].x - x, dz = P[i].z - z; d2[i] = dx * dx + dz * dz; if (d2[i] < dmin) { dmin = d2[i]; imin = i; } }
  dmin = Math.sqrt(dmin);
  let y;
  if (dmin < ROAD_W / 2 + 1.5) y = P[imin].y;                       // on/next to the road: exactly the road's height
  else { let sw = 0, sy = 0;                                         // otherwise: soft blend of nearby track heights
    for (let i = 0; i < N; i++) { const e = Math.sqrt(d2[i]) - dmin; if (e > 8) continue; const w = Math.exp(-e / 1.5); sw += w; sy += w * P[i].y; }
    y = sy / sw; }
  const t = Math.min(1, Math.max(0, (dmin - 12) / 28));               // 12 m → 40 m from the road: ease down to the base
  return THREE.MathUtils.lerp(y - GROUND_DROP, APRON_BASE, t * t * (3 - 2 * t));
}
const apronW = maxX - minX + 70, apronD = maxZ - minZ + 70;
const apronGeo = new THREE.PlaneGeometry(apronW, apronD, Math.ceil(apronW / CELL), Math.ceil(apronD / CELL));
apronGeo.rotateX(-Math.PI / 2); apronGeo.translate((minX + maxX) / 2, 0, (minZ + maxZ) / 2);
{ const pos = apronGeo.attributes.position; for (let v = 0; v < pos.count; v++) pos.setY(v, groundY(pos.getX(v), pos.getZ(v))); }
apronGeo.computeVertexNormals();
const apron = new THREE.Mesh(apronGeo, new THREE.MeshLambertMaterial({ map: apronTex }));
apron.receiveShadow = true; scene.add(apron);

// road: Poly Haven "Asphalt Track" PBR set, CC0 (polyhaven.com), one tile per road width (4.5 m square)
const texLoader = new THREE.TextureLoader(), maxAniso = renderer.capabilities.getMaxAnisotropy();
function phTex(file, srgb) {
  const t = texLoader.load(`./assets/polyhaven/${file}`); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
const roadGeo = ribbon(0, N, ROAD_W / 2, -ROAD_W / 2, 0.02);
{ const uv = []; for (let s = 0; s <= N; s++) uv.push(0, s / ROAD_W, 1, s / ROAD_W); roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); }
const road = new THREE.Mesh(roadGeo, new THREE.MeshStandardMaterial({
  map: phTex('asphalt_track_diff_1k.jpg', true), normalMap: phTex('asphalt_track_nor_gl_1k.jpg'),
  roughnessMap: phTex('asphalt_track_rough_1k.jpg'), roughness: 1, side: THREE.DoubleSide }));
road.receiveShadow = true; scene.add(road);
// painted white edge lines (used to be baked into the old canvas texture)
{ const lineMat = new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: .6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });
  for (const side of [1, -1]) { const m = new THREE.Mesh(ribbon(0, N, side * (ROAD_W / 2 - .08), side * (ROAD_W / 2 - .22), 0.03), lineMat); m.receiveShadow = true; scene.add(m); } }

// braking zones: red painted boards across the road (static, from track.csv)
const brakeMat = new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: .5, depthWrite: false, side: THREE.DoubleSide });
for (let s = 0; s < N; s++) if (TK.brake[s] && !TK.brake[(s - 1 + N) % N]) {
  let e = s; while (TK.brake[(e + 1) % N] && e - s < 200) e++;
  scene.add(new THREE.Mesh(ribbon(s, e, ROAD_W / 2 - .15, -ROAD_W / 2 + .15, 0.045), brakeMat));
}
// kerbs on tight corners: red/white alternating every metre
const kerbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .7, side: THREE.DoubleSide });
const kerbCol = s => (Math.floor(s / 1.5) % 2 ? [0.9, 0.12, 0.1] : [0.95, 0.95, 0.95]);
for (let s = 5; s < N - 5; s++) if (TK.radius[s] < 30 && TK.radius[s - 1] >= 30) {
  let e = s; while (e < N - 5 && TK.radius[e + 1] < 30) e++;
  if (e - s < 4) continue;
  for (const side of [1, -1]) scene.add(new THREE.Mesh(ribbon(s, e, side * ROAD_W / 2, side * (ROAD_W / 2 + .7), 0.06, kerbCol), kerbMat));
}
// FS cones: blue on the left, yellow on the right, big orange at start/finish
const coneGeo = new THREE.ConeGeometry(0.17, 0.48, 12); coneGeo.translate(0, 0.24, 0);
function coneSet(color, offset, every, start = 0) {
  const ids = []; for (let s = start; s < N; s += every) ids.push(s);
  const m = new THREE.InstancedMesh(coneGeo, new THREE.MeshStandardMaterial({ color, roughness: .6 }), ids.length);
  const M = new THREE.Matrix4();
  ids.forEach((s, k) => { const p = P[s], l = Lft[s]; M.makeTranslation(p.x + l.x * offset, p.y, p.z + l.z * offset); m.setMatrixAt(k, M); });
  m.castShadow = true; scene.add(m);
}
coneSet('#1f5fff', CONE_OFF, 5); coneSet('#ffd21f', -CONE_OFF, 5, 2);
{ const big = new THREE.ConeGeometry(0.25, 0.75, 14); big.translate(0, .375, 0);
  for (const o of [CONE_OFF, -CONE_OFF]) for (const d of [-1, 1]) { const m = new THREE.Mesh(big, new THREE.MeshStandardMaterial({ color: '#ff7a00' }));
    const p = P[0], l = START_L, f = START_F; m.position.set(p.x + l.x * o + f.x * d, p.y, p.z + l.z * o + f.z * d); scene.add(m); } }
// start/finish line + gantry
{ const chk = canvasTex(256, 64, (x, w, h) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 16, j * 16, 16, 16); } });
  // a straight 1 m strip square to START_F, centred on the start point
  const lg = new THREE.BufferGeometry(), lp = [], y0 = P[0].y + 0.07;
  for (const df of [-0.5, 0.5]) for (const o of [ROAD_W / 2, -ROAD_W / 2])
    lp.push(P[0].x + START_L.x * o + START_F.x * df, y0, P[0].z + START_L.z * o + START_F.z * df);
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  lg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  lg.setIndex([0, 1, 2, 1, 3, 2]);
  const line = new THREE.Mesh(lg, new THREE.MeshBasicMaterial({ map: chk, side: THREE.DoubleSide })); scene.add(line);
  const banner = canvasTex(1024, 128, (x, w, h) => { x.fillStyle = '#0d2a5c'; x.fillRect(0, 0, w, h); x.fillStyle = '#ffd21f'; x.fillRect(0, h - 14, w, 14);
    x.fillStyle = '#fff'; x.font = 'bold 64px system-ui'; x.textAlign = 'center'; x.fillText('ENDURANCE · START / FINISH', w / 2, 82); });
  const g = new THREE.Group(), post = new THREE.BoxGeometry(.3, 5, .3), pm = new THREE.MeshStandardMaterial({ color: '#d8dbe2' });
  const span = ROAD_W + 6.5;
  for (const sx of [-span / 2, span / 2]) { const m = new THREE.Mesh(post, pm); m.position.set(sx, 2.5, 0); m.castShadow = true; g.add(m); }
  const b = new THREE.Mesh(new THREE.BoxGeometry(span, 1.2, .25), [pm, pm, pm, pm, new THREE.MeshBasicMaterial({ map: banner }), new THREE.MeshBasicMaterial({ map: banner })]);
  b.position.y = 4.6; g.add(b);
  // face the banner along the direction of travel (level, ignoring elevation) so the posts straddle the road
  g.position.copy(P[0]); g.lookAt(P[0].x + START_F.x, P[0].y, P[0].z + START_F.z); scene.add(g); }
// grandstands along the longest straight + low-poly trees beyond the apron
{ let bestS = 0, bestLen = 0, s = 0;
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
  const T = 140, tm = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: '#6b4a2b' }), T), cm = new THREE.InstancedMesh(crown, new THREE.MeshLambertMaterial({ color: '#2f7d3a' }), T);
  const M = new THREE.Matrix4(), w = (maxX - minX) / 2 + 60, d = (maxZ - minZ) / 2 + 60, ox = (minX + maxX) / 2, oz = (minZ + maxZ) / 2;
  for (let k = 0; k < T; k++) { const a = Math.random() * Math.PI * 2, rr = 1 + Math.random() * .6;
    const sc = .7 + Math.random() * .7; M.compose(new THREE.Vector3(ox + Math.cos(a) * w * rr, grass.position.y, oz + Math.sin(a) * d * rr), new THREE.Quaternion(), new THREE.Vector3(sc, sc, sc));
    tm.setMatrixAt(k, M); cm.setMatrixAt(k, M); }
  scene.add(tm, cm); }

// ---------------- dynamic coast-zone strip: where the ACTIVE car lifts on its current lap ----------------
const coastMat = new THREE.MeshBasicMaterial({ color: '#2f8bff', transparent: true, opacity: .9, depthWrite: false, side: THREE.DoubleSide });
let coastGroup = new THREE.Group(); scene.add(coastGroup); let coastKey = '';
function rebuildCoast(car, lap) {
  const key = `${S.name}|${car.id}|${lap}`; if (key === coastKey) return; coastKey = key;
  scene.remove(coastGroup); coastGroup.traverse(o => o.geometry && o.geometry.dispose()); coastGroup = new THREE.Group();
  let s0 = null, prev = null;
  const flush = () => { if (s0 != null && prev - s0 >= 1) coastGroup.add(new THREE.Mesh(ribbon(Math.floor(s0), Math.ceil(prev), .55, -.55, 0.09), coastMat)); s0 = null; };
  for (let i = 0; i < S.n; i++) {
    if (S.lap[i] !== lap) { if (S.lap[i] > lap) break; continue; }
    if (car.hmi.cue[i]) { const ld = S.ld[i]; if (s0 == null) s0 = ld; else if (ld - prev > 6) { flush(); s0 = ld; } prev = ld; } else flush();
  }
  flush(); scene.add(coastGroup);
}

// ---------------- cars ----------------
const placeholder = () => { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.BoxGeometry(2.9, .8, 1.4), new THREE.MeshStandardMaterial({ color: '#2b4fae' })); m.position.y = .4; g.add(m); return g; };
const activeCar = new THREE.Group(), ghostCar = new THREE.Group(); scene.add(activeCar, ghostCar);
activeCar.add(placeholder()); ghostCar.add(placeholder());
function mountModel(group, model, ghost) {
  group.clear(); const inner = model; inner.scale.setScalar(CAR_SCALE); inner.rotation.y = Math.PI / 2; inner.position.y = CAR_LIFT;
  inner.traverse(o => { if (!o.isMesh) return;
    if (ghost) { o.material = o.material.clone(); Object.assign(o.material, { transparent: true, opacity: .33, depthWrite: false });
      o.material.color = new THREE.Color('#bfe8ff'); o.material.emissive = new THREE.Color('#5fb7ff'); o.material.emissiveIntensity = .35; o.castShadow = false; o.renderOrder = 2; }
    else { o.castShadow = true; } });
  group.add(inner);
}
const loadEl = $('v3dLoading');
new GLTFLoader().load('assets/ev1.glb', g => {
  mountModel(activeCar, g.scene.clone(true), false); mountModel(ghostCar, g.scene.clone(true), true);
  loadEl.style.display = 'none';
}, ev => { if (ev.total) loadEl.textContent = `Loading EV1 model… ${Math.round(ev.loaded / ev.total * 100)}%`; },
   err => { loadEl.textContent = 'EV1 model failed to load (showing placeholder). Serve the folder with python -m http.server.'; console.error(err); });
// floating label over the ghost
const lblCanvas = document.createElement('canvas'); lblCanvas.width = 512; lblCanvas.height = 128;
const lblTex = new THREE.CanvasTexture(lblCanvas); lblTex.colorSpace = THREE.SRGBColorSpace;
const ghostLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: lblTex, depthTest: false, transparent: true }));
ghostLabel.scale.set(4.2, 1.05, 1); ghostLabel.renderOrder = 5; scene.add(ghostLabel);
let lastLbl = '';
function setLabel(text, color) {
  if (text === lastLbl) return; lastLbl = text; const x = lblCanvas.getContext('2d'); x.clearRect(0, 0, 512, 128);
  x.fillStyle = 'rgba(10,14,22,.78)'; x.beginPath(); x.roundRect(8, 18, 496, 92, 22); x.fill();
  x.fillStyle = color; x.font = 'bold 44px system-ui'; x.textAlign = 'center'; x.fillText(text, 256, 80); lblTex.needsUpdate = true;
}

// ---------------- pose from the shared race clock ----------------
function poseOf(car, T) {
  const st = carState(car, T); let ld = S.ld[st.i];
  if (!st.dnf && !st.fin && st.i < S.n - 1) {
    const t0 = car.t[st.i], t1 = car.t[st.i + 1], u = Math.min(1, Math.max(0, (T - t0) / Math.max(1e-3, t1 - t0)));
    let ld1 = S.ld[st.i + 1]; if (ld1 < ld - 300) ld1 += LAP; ld = ld + u * (ld1 - ld);
  }
  const pos = pointAt(ld), fwd = pointAt(ld + 2).sub(pointAt(ld - 2)).normalize();
  return { st, ld, pos, fwd };
}
function placeCar(group, pose) { group.position.copy(pose.pos); group.lookAt(pose.pos.clone().add(pose.fwd)); }

// ---------------- cameras ----------------
let camMode = 'chase'; const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(); let camInit = false;
function setCam(m) { camMode = m; camInit = false; $('camChase').classList.toggle('on', m === 'chase'); $('camPov').classList.toggle('on', m === 'pov');
  $('wheelHud').style.display = m === 'pov' ? 'block' : 'none'; $('legend3d').style.display = m === 'pov' ? 'none' : 'flex'; camera.fov = m === 'pov' ? 78 : 62; camera.updateProjectionMatrix(); }
$('camChase').onclick = () => setCam('chase'); $('camPov').onclick = () => setCam('pov');
window.addEventListener('keydown', e => { if (e.key === 'c' || e.key === 'C') setCam(camMode === 'chase' ? 'pov' : 'chase'); });

// active / ghost selectors (defaults: last car active, first car ghost)
function fillPickers() {
  const a = $('pickActive'), g = $('pickGhost'); a.innerHTML = g.innerHTML = '';
  R.cars.forEach(c => { a.add(new Option(c.name, c.id)); g.add(new Option(c.name, c.id)); }); g.add(new Option('— none —', ''));
  a.value = R.cars[R.cars.length - 1].id; g.value = R.cars.length > 1 ? R.cars[0].id : '';
}
fillPickers();

// ---------------- HUD ----------------
const wheelLeds = [...document.querySelectorAll('#wheelHud .wled')];
function hud(active, aPose, ghost, gPose) {
  const i = aPose.st.i, m = carMeta[active.id];
  const cue = !aPose.st.dnf && !aPose.st.fin && raceT > 0 ? active.hmi.cue[i] : 0, warn = aPose.st.dnf ? 2 : active.hmi.warn[i];
  let gap = '';
  if (ghost && gPose) {
    if (gPose.st.dnf) gap = 'Baseline: DNF';
    else { const ga = gPose.st.prog, aa = aPose.st.prog;
      const dt = ga <= aa ? ghost.t[Math.min(i, S.n - 1)] - raceT : -(active.t[Math.min(gPose.st.i, S.n - 1)] - raceT);
      gap = `${carMeta[ghost.id].name} ${dt >= 0 ? '+' : ''}${dt.toFixed(1)} s`; }
  }
  $('hudCar').innerHTML = `<span class="dot" style="background:${m.color}"></span>${m.name}`;
  $('hudLap').textContent = `LAP ${S.lap[i]}/${S.laps}`;
  $('hudSpd').textContent = `${active.spd[i].toFixed(0)} km/h`;
  $('hudSoc').textContent = `SoC ${active.soc[i].toFixed(1)}%`;
  $('hudV').textContent = `${active.v[i].toFixed(0)} V`; $('hudV').style.color = active.v[i] < 392 ? '#ff4d4d' : active.v[i] < 402 ? '#ffab2e' : '';
  $('hudGap').textContent = gap;
  $('hudCue').className = 'cuechip ' + (aPose.st.dnf ? 'dnf' : cue ? 'lift' : 'push');
  $('hudCue').textContent = aPose.st.dnf ? 'DNF' : cue ? 'LIFT & COAST' : 'PUSH';
  // driver-POV steering wheel mirrors the physical HID
  wheelLeds.forEach(e => e.classList.toggle('on', !!cue));
  const lamp = $('wLamp'); lamp.className = 'wlamp w' + warn;
  $('wSpd').textContent = active.spd[i].toFixed(0); $('wLap').textContent = `${S.lap[i]}/${S.laps}`; $('wSoc').textContent = active.soc[i].toFixed(1) + '%';
  $('wMsg').textContent = aPose.st.dnf ? 'BMS CUTOFF' : cue ? 'LIFT' : warn === 2 ? 'BATTERY CRIT' : warn === 1 ? 'BATTERY LOW' : 'PUSH';
  $('wMsg').style.color = aPose.st.dnf || warn === 2 ? '#ff4d4d' : cue ? '#5aa2ff' : warn === 1 ? '#ffab2e' : '#cfd6e4';
}

// ---------------- loop ----------------
const clock = new THREE.Clock();
function resize() { const w = host.clientWidth, h = host.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(host); resize();
function loop() {
  requestAnimationFrame(loop);
  if (!S || !S.cars[0].hmi) return;
  const dt = Math.min(.1, clock.getDelta());
  const active = S.cars.find(c => c.id === $('pickActive').value) || S.cars[S.cars.length - 1];
  const ghost = S.cars.find(c => c.id === $('pickGhost').value && c.id !== active.id) || null;
  const aPose = poseOf(active, raceT); placeCar(activeCar, aPose);
  let gPose = null; ghostCar.visible = !!ghost; ghostLabel.visible = !!ghost;
  if (ghost) { gPose = poseOf(ghost, raceT); placeCar(ghostCar, gPose); ghostLabel.position.copy(gPose.pos).add(new THREE.Vector3(0, 2.6, 0));
    setLabel(gPose.st.dnf ? 'BASELINE · BMS CUTOFF' : carMeta[ghost.id].name.toUpperCase(), gPose.st.dnf ? '#ff6b6b' : '#bfe8ff'); }
  rebuildCoast(active, S.lap[aPose.st.i]);
  // camera
  const up = new THREE.Vector3(0, 1, 0), f = aPose.fwd;
  let wantPos, wantLook;
  if (camMode === 'chase') { wantPos = aPose.pos.clone().addScaledVector(f, -7.5).addScaledVector(up, 2.9); wantLook = aPose.pos.clone().addScaledVector(f, 5).addScaledVector(up, .9); activeCar.visible = true; }
  else { wantPos = aPose.pos.clone().addScaledVector(f, -.15).addScaledVector(up, 1.05); wantLook = pointAt(aPose.ld + 22).addScaledVector(up, .7); activeCar.visible = false; }
  const k = camInit ? 1 - Math.exp(-dt * (camMode === 'chase' ? 5 : 14)) : 1; camInit = true;
  camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
  camera.position.copy(camPos); camera.lookAt(camLook);
  sun.position.copy(aPose.pos).addScaledVector(SUN_DIR, 70); sun.target.position.copy(aPose.pos);
  sky.position.copy(camera.position); sky.material.uniforms.time.value += dt;
  hud(active, aPose, ghost, gPose);
  renderer.render(scene, camera);
}
setCam('chase'); loop();
window.V3D = { setCam, renderer, scene, camera };   // scene/camera exposed for perf + audit tooling
