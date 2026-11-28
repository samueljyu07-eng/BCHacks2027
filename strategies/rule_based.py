"""
BC Hacks FSAE EV — Adaptive Lift-and-Coast Strategy (UBCO / Okanagan Motorsports)
==================================================================================

step(telemetry, track) -> {"lift_cue": 0|1, ...HMI fields}

Three ideas:
1. ENERGY BUDGET IN REAL TIME
   Project the finishing SoC from consumption so far (blending whole-stint and last-lap
   rate). Compare it with a *required* finishing SoC. If the projection is short, cue
   coasting; if there is surplus, stay out of the driver's way (no pace lost).

2. VOLTAGE-AWARE RESERVE (not just the 2 % rule)
   The BMS cutoff (392 V) is hit before SoC runs out: at low SoC the OCV is low, and
   sag = I·R at peak power pulls the terminal voltage under the floor. The pack resistance R
   (V = OCV - I·R) and peak power are estimated online from telemetry. The required
   finishing SoC is the lowest SoC at which peak power still keeps V above 392 V + margin.

3. SPEND COAST WHERE IT IS CHEAPEST
   Coasting saves energy proportional to power and costs time roughly proportional to
   (coast duration)² / speed, so the cheapest coasting is short and on the fastest
   approaches. Aggressiveness rises with the energy deficit: first only the fastest
   braking approaches with a short window, then slower ones with longer windows.
   A cue starts once per approach and is held until the brakes come on, so each
   corner gets one clean on/off (no chatter). It never starts mid-corner (radius < 40 m).
"""
import math

LAP_M = 993.85
V_CUTOFF = 392.0
PACK_KWH = 5.04
_OCV_X = (0.00, 0.05, 0.15, 0.50, 0.85, 1.00)
_OCV_Y = (392.0, 448.0, 476.0, 508.0, 556.0, 588.0)

# ---- tunables (fit on public data + synthetic composite stints) -------------------
P = {
    "soc_margin": 0.5,      # % above the 2 % rule reserve
    "v_margin": 14.0,       # V above the 392 V cutoff at estimated peak power
    "extra_target": 0.0,    # extra finishing SoC to chase for energy points
    "L_min": 15.0,          # coast window (m before braking) at smallest deficit
    "L_gain": 80.0,         # + metres of window per %/lap of SoC that must be saved
    "L_max": 85.0,
    "v_hi": 90.0,           # only approaches faster than this at smallest deficit (km/h)
    "v_gain": 10.0,         # km/h lower threshold per %/lap that must be saved
    "v_lo": 40.0,
    "r_min": 40.0,          # never cue inside a tight corner
    "d_start_min": 10.0,    # a cue must start >= this far before braking (time to react)
    "deadband": 0.6,        # % hysteresis on the deficit
    "s_on": 0.0,            # %/lap of required saving before engaging at all
    "adv_v": 100.0,         # advisory cue on approaches faster than this even with surplus (0 = off)
    "adv_L": 15.0,          # advisory window length (m)
    "guard_v": 6.0,         # voltage guard: lift if measured V < cutoff + this while on throttle
    "guard_hold": 10,       # ...and hold the guard cue this many steps (anti-flicker)
}


def ocv(soc_pct):
    s = min(max(soc_pct / 100.0, 0.0), 1.0)
    for i in range(1, len(_OCV_X)):
        if s <= _OCV_X[i]:
            x0, x1 = _OCV_X[i - 1], _OCV_X[i]
            return _OCV_Y[i - 1] + (_OCV_Y[i] - _OCV_Y[i - 1]) * (s - x0) / (x1 - x0)
    return _OCV_Y[-1]


def terminal_v(soc_pct, p_kw, r_ohm):
    o = ocv(soc_pct)
    disc = o * o - 4.0 * r_ohm * p_kw * 1000.0
    if disc <= 0:
        return 0.0
    i = (o - math.sqrt(disc)) / (2.0 * r_ohm)
    return o - i * r_ohm


class Strategy:
    """One instance per stint; test.py reloads the module for every scenario."""
    def __init__(self, params=None):
        self.p = dict(P)
        if params:
            self.p.update(params)
        self.soc0 = None
        self.r_est = 0.5
        self.p_peak = 30.0
        self.lap_start = None          # (total_distance, soc) at start of current lap
        self.rate_lap = None           # %SoC per metre over the last full lap
        self.prev_d = None
        self.cue = 0
        self.approach_used = False
        self.deficit = 0.0
        self.engaged = False
        self.guard_left = 0
        self.v_filt = None
        self.warn = 0
        self.warn_hold = 0

    # -- energy model -------------------------------------------------------------
    def _update_estimates(self, t):
        v, i, soc = t["bus_voltage_v"], abs(t["bus_current_a"]), t["soc_pct"]
        if i > 30.0:
            r_inst = (ocv(soc) - v) / i
            if 0.1 < r_inst < 2.0:
                self.r_est += 0.02 * (r_inst - self.r_est)
        p_kw = v * i / 1000.0
        self.p_peak = max(self.p_peak * 0.9998, p_kw)

    def required_soc(self):
        """Lowest finishing SoC that keeps peak-power terminal voltage above cutoff."""
        need_v = V_CUTOFF + self.p["v_margin"]
        s_v = 0.0
        for k in range(0, 400):                    # 0.0 .. 40 % in 0.1 % steps
            s = k * 0.1
            if terminal_v(s, self.p_peak, self.r_est) >= need_v:
                s_v = s
                break
        else:
            s_v = 40.0
        return max(2.0 + self.p["soc_margin"], s_v) + self.p["extra_target"]

    def projected_soc(self, t):
        total = t["total_laps"] * LAP_M
        done = max(1.0, t["total_distance_m"])
        remaining = max(0.0, total - done)
        # consumption measured since this stream started (works if joined mid-stint)
        rate_all = (self.soc0 - t["soc_pct"]) / max(1.0, done - self.d0)
        rate = rate_all if self.rate_lap is None else 0.5 * rate_all + 0.5 * self.rate_lap
        return t["soc_pct"] - rate * remaining

    # -- main step ------------------------------------------------------------------
    def step(self, t, k):
        p = self.p
        if self.soc0 is None:
            self.soc0 = t["soc_pct"]
            self.d0 = t["total_distance_m"]
            self.lap_start = (t["total_distance_m"], t["soc_pct"], t["lap"])
        if t["lap"] != self.lap_start[2]:
            dd = t["total_distance_m"] - self.lap_start[0]
            if dd > 500:
                self.rate_lap = (self.lap_start[1] - t["soc_pct"]) / dd
            self.lap_start = (t["total_distance_m"], t["soc_pct"], t["lap"])
        self._update_estimates(t)

        prog = t["total_distance_m"] / (t["total_laps"] * LAP_M)
        req = self.required_soc()
        proj = self.projected_soc(t) if t["total_distance_m"] - self.d0 > 150.0 else 100.0
        deficit = req - proj
        # hysteresis so the mode does not flap
        laps_left = max(0.5, t["total_laps"] - t["total_distance_m"] / LAP_M)
        rate_needed = max(0.0, deficit) / laps_left   # %SoC per lap that must be saved
        if self.engaged:
            self.engaged = deficit > -p["deadband"]
        else:
            self.engaged = deficit > p["deadband"] and rate_needed >= p["s_on"]
        self.deficit = deficit

        d = k["dist_to_next_brake_m"]
        braking = t["brake_pct"] > 0 or k["braking_zone"] == 1
        new_approach = self.prev_d is not None and d > self.prev_d + 5.0
        self.prev_d = d
        if new_approach or braking:
            self.approach_used = self.approach_used and not new_approach
        if new_approach:
            self.approach_used = False

        tight = k["corner_radius_m"] < p["r_min"]
        # 4. VOLTAGE-FLOOR GUARD: last line of defence against the 392 V BMS cutoff
        if (t["bus_voltage_v"] < V_CUTOFF + p["guard_v"] and t["throttle_pct"] > 5
                and t["brake_pct"] <= 1.0):
            self.guard_left = p["guard_hold"]
        if self.guard_left > 0 and t["brake_pct"] <= 1.0:
            self.guard_left -= 1
            self.cue = 1
        elif braking or tight:
            self.cue = 0                           # clear instantly on brake / tight corner
        elif self.cue:
            pass                                   # hold until the brakes come on
        elif not self.approach_used:
            if self.engaged:
                L = min(p["L_max"], p["L_min"] + p["L_gain"] * rate_needed)
                vmin = max(p["v_lo"], p["v_hi"] - p["v_gain"] * rate_needed)
            elif p["adv_v"] > 0:
                L, vmin = p["adv_L"], p["adv_v"]   # advisory: fastest approaches only
            else:
                L, vmin = -1.0, 999.0
            if p["d_start_min"] <= d <= L and t["speed_kmh"] >= vmin:
                self.cue = 1
                self.approach_used = True

        # driver warning level, filtered + hysteresis so sensor noise can't make it flicker
        v = t["bus_voltage_v"]
        self.v_filt = v if self.v_filt is None else self.v_filt + 0.15 * (v - self.v_filt)
        raw = 2 if (self.v_filt < V_CUTOFF + 4 or t["soc_pct"] < 3) else (
              1 if (self.v_filt < V_CUTOFF + 10 or t["soc_pct"] < 5 or proj - req < 0) else 0)
        if raw >= self.warn:
            self.warn, self.warn_hold = raw, 30          # escalate now, hold >= 3 s
        elif self.warn_hold > 0:
            self.warn_hold -= 1
        else:
            self.warn = raw
        warn = self.warn
        return {
            "lift_cue": int(self.cue),
            # extra fields for the HID (ignored by test.py)
            "dist_to_brake_m": round(d, 1),
            "projected_soc_pct": round(proj, 2),
            "required_soc_pct": round(req, 2),
            "budget_delta_pct": round(proj - req, 2),
            "warn_level": warn,
        }


_S = Strategy()


def step(telemetry, track):
    return _S.step(telemetry, track)
