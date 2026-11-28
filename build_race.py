#!/usr/bin/env python3
"""
Precompute the virtual race. Every car is run through the judges' own simulator
(test.py -> simulate_trace) so the race shows exactly what the scorer computes.

  python build_race.py --harness "/path/to/BC Hacks - CSCU Partnership"

Adds cars from cars.json. Output: web/race_data.js (open web/index.html).
"""
import argparse, importlib.util, json, math, os, sys, time, warnings
warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))

ap = argparse.ArgumentParser()
ap.add_argument("--harness", required=True, help="folder containing test.py")
ap.add_argument("--data-dir", default=None, help="folder with track.csv + datasets (default: <harness>/Data for Algorithm )")
ap.add_argument("--cars", default=os.path.join(HERE, "cars.json"))
ap.add_argument("--out", default=os.path.join(HERE, "web", "race_data.js"))
ap.add_argument("--only", nargs="*", help="limit to these scenario names, e.g. ds5_time_optimal")
a = ap.parse_args()

harness = os.path.abspath(a.harness)
data_dir = a.data_dir or os.path.join(harness, "Data for Algorithm ")
spec = importlib.util.spec_from_file_location("bc_test_harness", os.path.join(harness, "test.py"))
T = importlib.util.module_from_spec(spec); spec.loader.exec_module(T)

cfg = json.load(open(a.cars))
cars = cfg["cars"]


def nocue_step(tel, trk):
    return {"lift_cue": 0}


def fresh_step(car):
    """Load a fresh copy of the strategy for each scenario (test.py does the same), so state can't leak."""
    if not car.get("strategy"):
        return nocue_step
    path = car["strategy"] if os.path.isabs(car["strategy"]) else os.path.join(HERE, car["strategy"])
    s = importlib.util.spec_from_file_location(f"strat_{car['id']}_{time.time_ns()}", path)
    m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
    return m.step


def official_points(orig, mod, gates_ok, chatter, f1, laps=22):
    """Same formulas as test.py (README scoring section)."""
    if not gates_ok:
        return 0.0
    dt = mod["time"] - orig["time"]
    pace = 45 * min(1, max(0, 1 - max(0, dt - 3) / 30))
    gain = max(0, mod["soc"] - orig["soc"])
    eff = max(gain, mod["soc"] if orig["soc"] >= 25 else 0)
    en = 25 * min(1, max(0, min(25, eff) / 25))
    ch = 8 * min(1, max(0, 1 - chatter / max(25, laps * 8)))
    return round(pace + en + ch + 7 * f1, 2)


track = T.load_clean_csv(os.path.join(data_dir, "track.csv"))
out = {
    "generated": time.strftime("%Y-%m-%d %H:%M"),
    "lapLength": float(T.LAP_LENGTH_M) if hasattr(T, "LAP_LENGTH_M") else 993.85,
    "track": {
        "x": [round(float(v), 2) for v in track.pos_x_m],
        "z": [round(float(v), 2) for v in track.pos_z_m],
        "y": [round(float(v), 3) for v in track.elevation_y_m],
        "brake": [int(v) for v in track.braking_zone],
        "radius": [round(float(v), 1) for v in track.corner_radius_m],
    },
    "gates": {"soc": 2.0, "volt": 392.0, "power": 75.0},
    "cars": [{k: c[k] for k in ("id", "name", "color")} | {"strategy": c.get("strategy") or "none (lift_cue always 0)"} for c in cars],
    "scenarios": [],
}

for name, fn, ir, w in T.PUBLIC_DATASETS:
    if a.only and name not in a.only:
        continue
    df = T.load_clean_csv(os.path.join(data_dir, fn))
    n = len(df)
    thr = df.throttle_pct.values; brk = df.brake_pct.values
    lcol = df["lift_and_coast_active"].fillna(0).values if "lift_and_coast_active" in df.columns else None
    rad = [float(track.corner_radius_m.iloc[int(min(max(round(x), 0), len(track) - 1))]) for x in df.lap_distance_m]
    # the recorded driver's own lifts (off throttle, off brake), cleared by the same HMI rules
    drv = [int(((lcol is not None and lcol[i] > 0) or (thr[i] <= 5 and brk[i] == 0)) and brk[i] == 0 and rad[i] >= 40) for i in range(n)]
    sc = {"name": name, "file": fn, "irScale": ir, "laps": int(df.lap.max()), "n": n,
          "lap": [int(v) for v in df.lap], "ld": [round(float(v), 1) for v in df.lap_distance_m],
          "brake": [round(float(v), 1) for v in brk], "radius": [round(v, 1) for v in rad],
          "driverLift": drv, "cars": []}
    orig = None
    for car in cars:
        t0 = time.time()
        tr, st = T.simulate_trace(df, track, fresh_step(car), ir_scale=ir)
        tm = tr.time_s.values; soc = tr.soc_pct.values; vt = tr.bus_voltage_v.values; pw = tr.dc_power_kw.values
        # first hard-gate breach -> a real BMS would cut power here (the harness itself keeps going and scores 0)
        dnf = None; reason = None
        for i in range(n):
            if vt[i] < 392.0: dnf, reason = i, f"voltage {vt[i]:.0f} V < 392 V"; break
            if soc[i] < 2.0: dnf, reason = i, f"SoC {soc[i]:.1f}% < 2%"; break
            if pw[i] > 75.0: dnf, reason = i, f"power {pw[i]:.0f} kW > 75 kW"; break
        summ = {"time": float(tm[-1]), "soc": float(soc[-1])}
        if car.get("strategy") is None and orig is None:
            orig = summ
        base = orig or summ
        pts = official_points(base, summ, dnf is None, int(st.get("chatter_events", 0)), float(st.get("spatial_f1", 0)))
        sc["cars"].append({
            "id": car["id"],
            "t": [round(float(v), 2) for v in tm],
            "soc": [round(float(v), 2) for v in soc],
            "v": [round(float(v), 1) for v in vt],
            "kw": [round(float(v), 1) for v in pw],
            "spd": [round(float(v), 1) for v in tr.speed_kmh.values],
            "cue": [int(v) for v in tr.lift_cue.values],
            "dnf": dnf, "dnfReason": reason,
            "summary": {"time": round(float(tm[-1]), 1), "endSoc": round(float(soc[-1]), 2),
                        "minV": round(float(vt.min()), 1), "maxKw": round(float(pw.max()), 1),
                        "chatter": int(st.get("chatter_events", 0)), "f1": round(float(st.get("spatial_f1", 0)), 3),
                        "points": pts},
        })
        print(f"{name:18s} {car['name']:32s} {time.time()-t0:5.1f}s  end SoC {soc[-1]:6.2f}%  min V {vt.min():5.1f}  "
              f"{'DNF @ lap ' + str(int(df.lap.iloc[dnf])) + ' (' + reason + ')' if dnf is not None else 'finished'}")
    out["scenarios"].append(sc)

os.makedirs(os.path.dirname(a.out), exist_ok=True)
with open(a.out, "w") as f:
    f.write("window.RACE = "); json.dump(out, f, separators=(",", ":")); f.write(";\n")
print(f"wrote {a.out} ({os.path.getsize(a.out)/1e6:.1f} MB)")
