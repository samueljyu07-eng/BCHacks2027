// Shared loaders for the style layer: tiling PBR textures, the HDRI, and Draco-compressed glTF models.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from '../vendor/jsm/loaders/DRACOLoader.js';
import { HDRLoader } from '../vendor/jsm/loaders/HDRLoader.js';

const texLoader = new THREE.TextureLoader();
const draco = new DRACOLoader().setDecoderPath('./vendor/jsm/libs/draco/gltf/');
const gltf = new GLTFLoader().setDRACOLoader(draco);
let maxAniso = 8;
export function initAssets(renderer) { maxAniso = renderer.capabilities.getMaxAnisotropy(); }

// tiling texture from web/assets/textures (sRGB only for colour maps)
export function tex(file, { srgb = false, repeat = null } = {}) {
  const t = texLoader.load(`./assets/textures/${file}`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.repeat.set(repeat, repeat);
  return t;
}
// a Poly Haven PBR set: <name>_{diff,nor_gl,rough}_1k.jpg
export function pbrSet(name, repeat = null) {
  return { map: tex(`${name}_diff_1k.jpg`, { srgb: true, repeat }), normalMap: tex(`${name}_nor_gl_1k.jpg`, { repeat }),
    roughnessMap: tex(`${name}_rough_1k.jpg`, { repeat }) };
}

export function loadHDRI(renderer, file, onReady) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  new HDRLoader().load(`./assets/hdri/${file}`, hdr => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    onReady(pmrem.fromEquirectangular(hdr).texture); hdr.dispose(); pmrem.dispose();
  });
}

// Kenney models are exported unlit (KHR_materials_unlit) at ~1 unit per tile. Load one, swap its unlit
// materials for lit, shadow-receiving standard ones (same colours), and flatten it into one geometry per
// material so it can be drawn as an InstancedMesh: [{ geometry, material }, ...] in model space.
const modelCache = new Map();
export function loadKenney(name) {
  if (!modelCache.has(name)) modelCache.set(name, gltf.loadAsync(`./assets/models/${name}.glb`).then(g => {
    g.scene.updateMatrixWorld(true);
    const byMat = new Map();
    g.scene.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const flat = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;   // vertex k ↔ index slot k
      const groups = o.geometry.groups.length ? o.geometry.groups : [{ start: 0, count: flat.attributes.position.count, materialIndex: 0 }];
      for (const gr of groups) {
        const m = mats[gr.materialIndex] || mats[0];
        const key = m.color ? m.color.getHexString() : m.name;
        const geo = new THREE.BufferGeometry();                  // just this group's triangles
        for (const an of ['position', 'normal']) { const a = flat.attributes[an]; if (!a) continue;
          geo.setAttribute(an, new THREE.BufferAttribute(a.array.slice(gr.start * 3, (gr.start + gr.count) * 3), 3)); }
        geo.applyMatrix4(o.matrixWorld);
        if (!byMat.has(key)) byMat.set(key, { geos: [], color: m.color ? m.color.clone() : new THREE.Color('#888'), name: m.name });
        byMat.get(key).geos.push(geo);
      }
    });
    return [...byMat.values()].map(({ geos, color, name }) => ({ name, color,
      geometry: mergeSimple(geos),
      material: new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.0, name }) }));
  }));
  return modelCache.get(name);
}
function mergeSimple(geos) {                 // non-indexed position/normal merge (all Kenney parts share layout)
  const names = ['position', 'normal'];
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const total = geos.reduce((s, g) => s + (g.attributes[n] ? g.attributes[n].count * 3 : 0), 0);
    const arr = new Float32Array(total); let off = 0;
    for (const g of geos) { const a = g.attributes[n]; if (!a) continue; for (let i = 0; i < a.count; i++) { arr[off++] = a.getX(i); arr[off++] = a.getY(i); arr[off++] = a.getZ(i); } }
    out.setAttribute(n, new THREE.BufferAttribute(arr, 3));
  }
  out.computeBoundingSphere(); out.computeBoundingBox(); return out;
}

// canvas → texture helper (labels, banners, patterns)
export function canvasTex(w, h, draw, { srgb = true, repeat = null } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
