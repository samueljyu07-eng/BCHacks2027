// Step 1: sky, sun, HDRI environment and fog.
// - Visible sky: three's Preetham Sky shader, its sun placed exactly where the shadow-casting DirectionalLight is.
// - One sun: soft PCF shadows from a tight ortho box that follows the car, snapped to shadow-map texels so the
//   shadow edges don't shimmer as the box slides (the folio-2025 "optimal area" idea).
// - Image-based light: Poly Haven HDRI (CC0) via PMREM for ambient + reflections.
// - Fog: light distance fog in the sky's horizon colour so far terrain melts into the sky.
import * as THREE from 'three';
import { Sky } from '../vendor/jsm/objects/Sky.js';
import { loadHDRI } from './assets.js';
import { PAL } from './palette.js';

// late-afternoon sun: 32° up, from the south-west quadrant of the venue
const SUN_ELEV = THREE.MathUtils.degToRad(32), SUN_AZ = THREE.MathUtils.degToRad(215);
export const SUN_DIR = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - SUN_ELEV, SUN_AZ);

export function createEnvironment({ scene, renderer }) {
  scene.background = new THREE.Color(PAL.fog);                     // shown only for the first frame
  scene.fog = new THREE.Fog(PAL.fog, 160, 900);

  const sky = new Sky(); sky.scale.setScalar(1000); sky.frustumCulled = false; sky.renderOrder = -1;
  const U = sky.material.uniforms;
  U.turbidity.value = 3.2; U.rayleigh.value = 1.4; U.mieCoefficient.value = 0.004; U.mieDirectionalG.value = 0.82;
  U.cloudCoverage.value = 0.3; U.cloudDensity.value = 0.35; U.cloudElevation.value = 0.55;
  U.sunPosition.value.copy(SUN_DIR);
  // the Preetham output is in physical-ish units; scale it into this scene's exposure range
  U.skyExposure = { value: 0.32 };
  sky.material.fragmentShader = 'uniform float skyExposure;\n' + sky.material.fragmentShader
    .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * skyExposure, 1.0 );');
  scene.add(sky);

  loadHDRI(renderer, 'kloofendal_43d_clear_puresky_1k.hdr', env => { scene.environment = env; scene.environmentIntensity = 0.55; });
  const hemi = new THREE.HemisphereLight(PAL.hemiSky, PAL.hemiGround, 0.55); scene.add(hemi);

  const sun = new THREE.DirectionalLight(PAL.sun, 3.0);
  sun.castShadow = true;
  const S = sun.shadow, HALF = 16, DIST = 80;                      // ±16 m box: car, ghost and nearby cones
  S.mapSize.set(2048, 2048); S.bias = -0.0004; S.normalBias = 0.03; S.radius = 4; S.blurSamples = 12;
  Object.assign(S.camera, { left: -HALF, right: HALF, top: HALF, bottom: -HALF, near: 1, far: DIST * 2 });
  S.camera.updateProjectionMatrix();
  scene.add(sun, sun.target);

  // texel-snapped follow: move the light in its own frame in whole shadow-map texels
  const texel = (2 * HALF) / S.mapSize.x, lightRot = new THREE.Matrix4(), inv = new THREE.Matrix4(), v = new THREE.Vector3();
  lightRot.lookAt(new THREE.Vector3(), SUN_DIR.clone().negate(), new THREE.Vector3(0, 1, 0)); inv.copy(lightRot).invert();
  function follow(focus) {
    v.copy(focus).applyMatrix4(inv); v.x = Math.round(v.x / texel) * texel; v.y = Math.round(v.y / texel) * texel;
    v.applyMatrix4(lightRot);
    sun.target.position.copy(v); sun.position.copy(v).addScaledVector(SUN_DIR, DIST);
  }

  return {
    sky, sun, hemi,
    update({ camera, focus, dt }) { follow(focus); sky.position.copy(camera.position); U.time.value += dt; },
    setShadows(on) { sun.castShadow = on; renderer.shadowMap.enabled = on; },
  };
}
