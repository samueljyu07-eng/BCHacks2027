# Step 0: audit (before the restyle)

## Stack
- **Vanilla three.js r187.** It is not React Three Fiber.
- **No bundler.** `web/index.html` maps `three` to `./vendor/three.module.js` with an import map and loads `view3d.js` as an ES module.
- **Serving:** `python -m http.server`, and it works offline. All three.js add-ons are copied into `web/vendor/jsm/`.
- **Renderer:** `WebGLRenderer` with antialias, ACESFilmic tone mapping at exposure 1.05, PCFSoft shadows, and DPR capped at 2.
- **Where the logic lives:** `index.html` (classic script) holds the race clock, HUD numbers, 2D minimap/charts and ESP32 code. `view3d.js` holds the 3D scene, car poses, cameras and the HUD writer.

## Scene objects and materials (live scene graph at race time 1:08)
| Object | Count | Geometry | Material |
|---|---|---|---|
| Sky dome | 1 | Box | ShaderMaterial (three `Sky`, Preetham) |
| Sun | 1 | — | DirectionalLight, 2048² PCFSoft shadow, ±25 m box following the car |
| Fill light | 1 | — | HemisphereLight |
| HDRI environment | — | — | Poly Haven kloofendal_43d_clear_puresky 1k (PMREM) |
| Grass plane (flat) | 1 | Plane 3000 m | MeshLambert + canvas noise |
| Tarmac apron (terrain) | 1 | Plane grid, 2 m cells, shaped to the track height | MeshLambert + canvas noise |
| Road | 1 | Ribbon | MeshStandard, Poly Haven asphalt_track (colour, normal, roughness) |
| Edge lines | 2 | Ribbon | MeshStandard white |
| Braking-zone overlays | ~17 | Ribbon | MeshBasic red, 50% opacity |
| Kerbs | ~50 | Ribbon | MeshStandard, red/white vertex colours |
| Cones blue/yellow | 2 × 199 instanced | Cone | MeshStandard |
| Orange start cones | 4 | Cone | MeshStandard |
| Start line | 1 | Quad | MeshBasic, canvas checker |
| Gantry | 3 | Box | MeshStandard + MeshBasic banner |
| Grandstands | 3 × 6 boxes | Box | MeshStandard grey/blue |
| Trees | 2 × 140 instanced | Cylinder + Cone | MeshLambert |
| Lift & coast overlay (active car, this lap) | varies | Ribbon | MeshBasic blue, 90% opacity |
| EV1 car, active | 1 GLB (2 meshes) | 97k tris | MeshStandard (from GLB) |
| EV1 car, ghost | 1 GLB (2 meshes) | 97k tris | Cloned MeshStandard, 33% opacity, blue emissive |
| Ghost label | 1 | Sprite | SpriteMaterial (canvas) |

## Performance before
| | Value |
|---|---|
| Measured on | Apple **M5** (not M1) in the Claude app's built-in browser, emulated 1920×1080 viewport, 3D canvas 2804×1120 px (DPR 2), paused at 1:08 |
| fps | 60.8 (vsync-capped), worst frame 21.6 ms |
| Draw calls | 91 |
| Triangles | 477k (mostly the two EV1 models and their shadow pass) |
| Shader programs | 28 |

---

# Step 6: performance pass (after the restyle)

## How these were measured
- **Machine:** headless Chrome with the Metal GPU on an Apple **M5**, via `tools/shoot.mjs` with `PERF=…`. I had no M1 to test on.
- **View:** race time 1:35 in chase cam, looking down the venue stretch (stands, pits, forest belts), which is the heaviest view.
- **Two numbers per row:**
  - **fps:** real `requestAnimationFrame` rate. It's capped at the 60 Hz display, so it only shows whether a frame was dropped.
  - **GPU ms per frame:** `__dev.bench()` renders a full frame (shadows, scene, AO, bloom/tone/vignette, SMAA) and waits for the GPU with `gl.finish()` each time. This shows the headroom below the 60 fps cap.
- **Draw calls and triangles:** counted over every render pass in one frame, including the shadow map and post passes.

| | Canvas | fps (vsync) | GPU ms / frame | Draw calls / frame | Triangles / frame |
|---|---|---|---|---|---|
| **Before** (baseline commit) | 1402×560 and 2804×1120 | 60 | ~0.3 * | 100 | 478k |
| **After, High** | 1402×560 (1080p window, DPR 1) | 60 | 2.6 | 222 | 1.31M |
| **After, High** | 2804×1120 (DPR 2, 1.5× the pixels of a 1080p frame) | 60 | 7.7 | 222 | 1.31M |
| **After, Low** | 1402×560 (Low forces DPR 1) | 60 | 0.3 | 135 | 661k |

\* The baseline drew straight to the canvas, and ANGLE/Metal may not fully block on `gl.finish()` for the default framebuffer, so its ms figure is probably an underestimate. Treat it as "very cheap", not as an exact number.

## What I changed for performance
- **Cones:** cut from 952 to about 240 triangles each. There are about 400 of them and they're drawn twice (colour pass and shadow pass), so this saved roughly 1.2M triangles per frame.
- **Instancing:** every repeated prop (cones, blobs, stands, tents, fences, towers, trees) is one draw call per material.
- **Tree LOD:** about 2,600 trees in total. Kenney trees are used within 150 m and a single-draw low-poly cone beyond that, re-split only after 25 m of camera travel.
- **AO cost:** N8AO runs at half resolution with depth-aware upsampling.
- **Shadows:** one 2048² shadow map in a tight ±16 m box around the car.
- **Grass:** about 102k blades in one draw call, built in the vertex shader. Nothing is rebuilt on the CPU.

## Low / High toggle
A **Quality** select sits next to the Active/Ghost pickers. The choice is remembered per browser.
- **High:** grass blades, N8AO, sun shadows, and DPR up to 2.
- **Low:** no grass blades, no AO, no shadows, and DPR 1.

## M1 at 1080p: not measured
I had no M1 to test on, so this is an estimate, not a measurement. A 1080p window gives the 3D canvas about 1402×560 px, because the side panel takes the rest. That frame costs 2.6 ms on the M5. An M1's GPU is roughly 2–3× slower, which puts it at about 5–8 ms, well inside the 16.7 ms budget. If the 3D view were made full-screen at 1080p (2.07 MP), High would land at about 15–20 ms on an M1, which is borderline, and Low would be the fallback. To check on the real machine, run `PERF=high,low node tools/shoot.mjs out.png 95` there, or open the page and run `await __dev.bench()` in the console after loading `/style/devtools.js`.

---

# METAMUSIC theme: post-processing cost

These were measured with headless Chrome (Metal GPU, Apple M5), using `PERF=high,low node tools/shoot.mjs …` at race time 1:35 in chase cam. The in-app browser tab was still rendering the page in the background during all of these runs, so absolute numbers are lower than the ones earlier in this file. Compare within the tables below, not against the earlier tables.

**Post on vs off** means a full composer frame vs a plain `renderer.render()`. The "off" figure is probably an underestimate, for the `gl.finish` reason given earlier.

| 1080p window, 3D canvas 1400×560 (DPR 1) | fps (vsync) | GPU ms/frame, post on | GPU ms/frame, post off | Post cost |
|---|---|---|---|---|
| High (N8AO + bloom + ACES + grade + vignette + SMAA + grain) | 60.7 | 2.49 | 0.54 | ≈ 2.0 ms |
| Low (no AO; bloom, tone, grade, vignette, SMAA, grain still on) | 60.7 | 0.44 | 0.40 | ≈ 0.05 ms |

- **Where the time goes:** almost all of the post cost is N8AO. Bloom, ACES, the grade, the vignette, SMAA and grain together cost under 0.1 ms.
- **Theme vs before, at DPR 2 (2800×1120 canvas), same conditions:** this theme measured 12.7 ms per frame and the pre-theme commit 3982f74 measured 13.5 ms. The theme itself adds no measurable GPU cost.
- **Backdrop blur:** `backdrop-filter` on the card that holds the 3D canvas cost about 6 fps at DPR 2, because Chrome re-blurs it every frame while the canvas changes. Page cards now use a plain glass fill. Only the small overlays keep their blur.
- **M1 at 1080p:** still not measured on an M1. At a 1080p window the 3D canvas is 1400×560, which costs 2.5 ms here, so it's comfortably under budget. On a Retina screen (DPR 2, 3.1 MP), High was below 60 fps even on this M5 while it was busy. Use **Low**, or cap the pixel ratio, there.
