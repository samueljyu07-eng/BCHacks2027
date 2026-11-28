// Style layer entry point. view3d.js owns the simulation-facing parts (track geometry, cars, poses,
// cameras, HUD, braking + lift-and-coast overlays). Everything that only changes how the venue LOOKS
// lives under web/style/ and is wired in through this one object:
//   const style = createStyle({ renderer, scene, camera, host }, track);
//   style.update({ camera, focus, dt, cars });  style.render();
import * as THREE from 'three';
import { initAssets } from './assets.js';
import { createEnvironment } from './environment.js';
import { createGround } from './ground.js';
import { createTrackDecor } from './trackDecor.js';
import { createVenue } from './venue.js';

export function configureRenderer(renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  initAssets(renderer);
}

export function createStyle(ctx, T) {
  const env = createEnvironment(ctx);
  const ground = createGround(ctx, T);
  const track = createTrackDecor(ctx, T, ground);
  const venue = createVenue(ctx, T, ground);
  const parts = [env, ground, track, venue];
  return {
    env, ground,
    update(f) { for (const p of parts) p.update(f); },
    render() { ctx.renderer.render(ctx.scene, ctx.camera); },
  };
}
