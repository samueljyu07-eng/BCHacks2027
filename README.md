# FSAE EV Virtual Endurance Race

Every car runs through the **judges' own simulator** (`test.py → simulate_trace()`), so race positions, SoC, voltage and points match the official scorer exactly.

## Run it
```bash
pip install numpy pandas matplotlib
python build_race.py --harness "path/to/BC Hacks - CSCU Partnership"   # ~2 s per car per scenario
cd web && python -m http.server 8000                                     # then open http://localhost:8000 in Chrome/Edge
```
`web/race_data.js` is already built for the no-cue car, so you can skip the first command until you add a car.

## Add the RL car (or any strategy)
Add one entry to `cars.json`, then re-run `build_race.py`:
```json
{"id": "rl", "name": "RL strategy", "strategy": "../rl/rl_submission.py", "color": "#3dd9ff"}
```
- The strategy file only needs to expose `step(telemetry, track)`, the same file you submit.
- Each car gets a fresh copy of its module for each scenario, so state can't leak between cars.
- The last car in the list is the default ESP32 source. You can change it in the page dropdown.
- Paths can be absolute or relative to this folder.

## 3D view
- **What's on screen:** the judges' `track.csv` layout and elevation, dressed in FS style: blue cones left, yellow right, kerbs, start gantry, grandstands. Braking zones are painted red. The **active car's lift & coast zones for the current lap** glow blue on the road.
- **Cars:** the **active car** (solid EV1) and the **ghost** (semi-transparent EV1) come from the Active/Ghost pickers. By default the ghost is the first car in `cars.json` and the active car is the last, so when you append the RL car it automatically becomes the active car racing the baseline ghost.
- **Cameras:** **Chase cam** / **Driver POV** buttons, or press **C**. Driver POV shows a steering wheel with the same blue LIFT LEDs and warning lamp as the ESP32.
- **Corner overlays:** the 2D track is a minimap in the corner; the HUD shows lap, speed, SoC, voltage, cue state and the gap to the ghost.
- **Look (all in `web/style/`, separate from the sim):** three's Sky shader plus a Poly Haven HDRI. One late-afternoon sun with soft shadows in a tight box that follows the car. A terrain that keeps the real track elevation, with a lighter pit-lane-asphalt paddock, Poly Haven grass, about 100k instanced wind-blown grass blades near the camera, and hills only at the far edges. A rubbered racing line, worn edge lines, striped kerbs, banded cones and blob contact shadows. Kenney stands, tents, garages, fences and towers, a timing tower, and LOD forest belts. N8AO, bloom, ACES, vignette and SMAA. A **Quality** select (High/Low) sits next to the Active/Ghost pickers. Details: `docs/AUDIT.md`. Sources and licences: `ASSETS.md`. Screenshots: `docs/screenshots/`.
- **Offline:** three.js, postprocessing, n8ao and the Draco decoder are bundled in `web/vendor/`, and every model and texture is in `web/assets/`. The EV1 model is `web/assets/ev1.glb`, cut from 1.95 M to 97 k triangles (69 MB → 5.8 MB), and scaled to a ~2.9 m car (1620 mm wheelbase). The page works with no internet, but it must be served (`python -m http.server`) because browsers block 3D modules from file://.

## Demo controls
- **Scenario**: all 5 public stints. Defaults to ds5, where the no-cue car hits the 392 V cutoff on lap 21.
- **Speed** 1–60×, scrub bar, **⟲** to restart.
- **⏱ Real-time segment (1×)** drops to actual speed. Only in this mode does the ESP32 get live lift cues, timed as it would be in the car. At race speed it gets status only (SoC/voltage corner LEDs). **⏩ Back to race speed** restores the speed you had before.
- **⤼ Next lift** jumps to 3 s before the source car's next lift. Use it with the real-time segment for a clean hardware demo.
- **DNF**: a car stops at its first hard-gate breach (SoC < 2 %, V < 392 V, P > 75 kW), labelled with the reason. The harness itself keeps running and just scores that scenario 0; the page says so.

## ESP32
Flash `esp32_hid_kit/esp32_hid_kit.ino` (hackathon kit: blue LED on GPIO4, warning LED on GPIO5, buzzer on GPIO6, onboard RGB). `esp32_hid/` is the LED-strip version. On the page, click **Connect ESP32** and pick the port. Web Serial needs Chrome or Edge and a localhost page, so use the http.server command above.
Protocol, 10 Hz: `S<cue>,<warn>,<budget_x10>`.
- The cue is cleared on any brake pressure or a corner tighter than 40 m.
- The no-cue car never lifts, so its source shows **the recorded driver's own lifts** (off throttle and off brake) and is labelled that way.

## What's real vs. presentation
- **Real** (from `simulate_trace`): every number, every position, the points (same formulas as `test.py`).
- **Presentation**: stopping a car at the gate breach, and the warning/budget levels sent to the LEDs.
