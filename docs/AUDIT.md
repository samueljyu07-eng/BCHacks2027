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
