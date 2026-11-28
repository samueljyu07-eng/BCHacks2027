// Step 5: post-processing (pmndrs postprocessing + N8AO).
//   RenderPass → N8AO (ambient occlusion, metre-scale radius for an FS car / cones) →
//   EffectPass(bloom on HDR highlights only, ACES tone mapping, light contrast/saturation grade, vignette) → EffectPass(SMAA on the LDR image)
// The renderer draws into a half-float buffer, so emissives (timing-tower LEDs, cone bands) and the sun-lit sky
// keep values above 1 for the bloom threshold; everything else stays below it and doesn't glow.
import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, SMAAEffect, SMAAPreset, BloomEffect, VignetteEffect,
  ToneMappingEffect, ToneMappingMode, BrightnessContrastEffect, HueSaturationEffect } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

export function createPost({ renderer, scene, camera }) {
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  composer.addPass(new RenderPass(scene, camera));

  const ao = new N8AOPostPass(scene, camera, size.x, size.y);
  Object.assign(ao.configuration, {
    aoRadius: 1.4,            // ~ half a car length: wheel wells, cone feet, stand tiers
    distanceFalloff: 0.6,     // keep it local so far terrain doesn't haze over
    intensity: 2.6, aoSamples: 12, denoiseSamples: 6, denoiseRadius: 10,
    halfRes: true,            // quarter the AO cost; depth-aware upsampling keeps edges crisp
    gammaCorrection: false,   // tone mapping + sRGB happen in the effect pass below
  });
  composer.addPass(ao);

  const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.0, luminanceSmoothing: 0.25, intensity: 0.55, radius: 0.7 });
  // ACES over AgX: AgX read flat and hazy on this bright, low-contrast venue; ACES keeps the asphalt dark and the sky blue
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const grade = [new BrightnessContrastEffect({ contrast: 0.08 }), new HueSaturationEffect({ saturation: 0.12 })];
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.42 });
  composer.addPass(new EffectPass(camera, bloom, tone, ...grade, vignette));
  const smaa = new SMAAEffect({ preset: SMAAPreset.HIGH });
  composer.addPass(new EffectPass(camera, smaa));

  let lastKey = ''; const v = new THREE.Vector2();
  return {
    composer, ao, bloom,
    render(dt) {
      renderer.getSize(v);                                   // follow view3d's ResizeObserver (and pixel-ratio changes)
      const key = `${v.x}x${v.y}@${renderer.getPixelRatio()}`;
      if (key !== lastKey) { lastKey = key; composer.setSize(v.x, v.y, false); }
      composer.render(dt);
    },
    setAO(on) { ao.enabled = on; },
  };
}
