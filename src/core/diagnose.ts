import type { Finding, Flight, Measurements, Peak, Severity, StepResult, ThrottleBin } from "./types.js";

// Rules that turn measurements into findings a pilot can act on.
// Every threshold lives in THRESHOLDS so it's easy to see, argue about and tune
// against more real logs. They are starting points, not gospel.

export const THRESHOLDS = {
  minRateForNoise: 400,      // Hz. Below this the spectrum is mostly blind
  goodLogRate: 900,          // Hz. 1.6-2 kHz is ideal
  filteredNoiseWarn: 1.0,    // deg/s RMS above 100 Hz left after filters
  filteredNoiseBad: 2.5,
  rawNoiseWarn: 8,           // deg/s RMS above 100 Hz before filters
  rawNoiseBad: 18,
  peakProminence: 4,         // a spectrum peak this many times the noise floor counts as a real peak
  overshootWarn: 25,         // % above where the step response settles
  overshootBad: 40,
  slowT50: 25,               // ms to reach half of a stick move on roll/pitch
  minStepWindows: 20,        // slices of stick movement needed to judge the tune
  propwashWarn: 2.0,         // wobble after throttle chops vs normal flight
  propwashBad: 3.0,
  minPropwashEvents: 3,
  saturationWarn: 2,         // % of flight with a motor at 100 %
  saturationBad: 5,
  imbalanceWarn: 8,          // % one motor works harder or softer than the average
  imbalanceBad: 15,
  jitterWarn: 3,             // % of motor range, high-frequency shake in motor commands
  jitterBad: 5,
  cellSagWarn: 3.3,          // V per cell at the lowest point
  cellSagBad: 3.0,
};
const T = THRESHOLDS;

// 1S/2S whoops and toothpicks: tiny high-RPM motors and light frames are naturally
// noisier, and 1S packs sag harder on punches. Checked against a Meteor75 Pro log.
export const MICRO_THRESHOLDS = {
  filteredNoiseWarn: 2.0,
  filteredNoiseBad: 4.0,
  rawNoiseWarn: 38,         // a stock Meteor75 Pro sits around 31-33 deg/s in calm flight
  rawNoiseBad: 60,
  jitterWarn: 4,
  jitterBad: 7,
  cellSagWarn: 3.2,
  cellSagBad: 3.0,
  goodLogRate: 1500,         // their motor noise often sits above 400 Hz
};

// Betaflight's default Quad X motor order.
const QUADX: string[] = ["rear right", "front right", "rear left", "front left"];

const f0 = (x: number) => Math.round(x).toString();
const f1 = (x: number) => (Math.round(x * 10) / 10).toString();
const f2 = (x: number) => (Math.round(x * 100) / 100).toFixed(2);

interface FindingExtras { why?: string; fix?: string[]; cli?: string[]; evidence?: Record<string, unknown> }

function finding(id: string, severity: Severity, title: string, summary: string, { why, fix = [], cli = [], evidence = {} }: FindingExtras = {}): Finding {
  return { id, severity, title, summary, why, fix, cli, evidence };
}

export type PeakClass =
  | { kind: "none"; points: number }
  | { kind: "motor"; slope: number; from: number; to: number; points: number }
  | { kind: "fixed"; freq: number; points: number }
  | { kind: "mixed"; from: number; to: number; points: number };

/** Classify throttle-binned spectrum peaks: do they follow throttle (motors) or stay put (frame)? */
export function classifyPeaks(bins: Pick<ThrottleBin, "throttle" | "windows" | "spec" | "peak">[]): PeakClass {
  const pts = bins.filter((b): b is typeof b & { peak: Peak } => !!b.spec && b.windows >= 3 && !!b.peak && b.peak.prominence >= T.peakProminence);
  if (pts.length < 3) return { kind: "none", points: pts.length };
  const xs = pts.map((b) => b.throttle), ys = pts.map((b) => b.peak.freq);
  const mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  let sxy = 0, sxx = 0;
  xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
  const slope = sxx ? sxy / sxx : 0; // Hz per % throttle
  const spread = Math.max(...ys) - Math.min(...ys);
  if (slope > 1.5) return { kind: "motor", slope, from: Math.min(...ys), to: Math.max(...ys), points: pts.length };
  if (spread < 0.15 * my) return { kind: "fixed", freq: my, points: pts.length };
  return { kind: "mixed", from: Math.min(...ys), to: Math.max(...ys), points: pts.length };
}

export function diagnose(fl: Flight, m: Measurements): Finding[] {
  const micro = (m.battery?.cells ?? 99) <= 2;
  const T = { ...THRESHOLDS, ...(micro ? MICRO_THRESHOLDS : {}) };
  const out = [];
  const sys = fl.sys;
  const bidir = Number(sys.dshot_bidir) === 1;
  const rpmHarmonics = Number(sys.gyro_rpm_notch_harmonics ?? 0);
  const rpmOn = bidir && rpmHarmonics > 0;

  // ---- Log quality -------------------------------------------------------
  if (fl.rate < T.goodLogRate) {
    out.push(finding("log-rate", fl.rate < T.minRateForNoise ? "problem" : "warn",
      `Logging rate is low (${f0(fl.rate)} Hz)`,
      micro
        ? `I can only see vibration up to ${f0(fl.rate / 2)} Hz. On small quads motor noise often sits higher than that, and noise above the limit shows up as fake peaks at lower frequencies.`
        : `I can only see vibration up to ${f0(fl.rate / 2)} Hz, but motor noise usually sits between 150 and 600 Hz${fl.rate < T.minRateForNoise ? ", so I've skipped the noise checks" : ""}.`,
      { fix: [micro
          ? "In the Blackbox tab, set the logging rate as high as your flight controller allows (ideally 3 kHz or more). Flash fills faster, so log one pack at a time."
          : "In the Betaflight app's Blackbox tab, set the logging rate to 1.6 kHz or 2 kHz, then fly a fresh pack."],
        evidence: { sampleRateHz: fl.rate } }));
  }
  if (!fl.gyroRaw && fl.fw.kind === "Betaflight") {
    out.push(finding("no-raw-gyro", "info", "Unfiltered gyro isn't in this log",
      "Without it I can see the noise your filters let through, but not how much noise the frame and motors make in the first place.",
      { fix: ["Set the debug mode to GYRO_SCALED before your next flight."], cli: ["set debug_mode = GYRO_SCALED", "save"] }));
  }
  if (fl.flyingSeconds < 10) {
    out.push(finding("short-log", "info", `Only ${f0(fl.flyingSeconds)} s of flying in this log`,
      "Short logs give rough answers. A full pack with some flips, rolls and throttle chops gives the clearest picture."));
  }

  // ---- Noise -------------------------------------------------------------
  const nz = m.noise;
  if (nz && fl.rate >= T.minRateForNoise) {
    const fh = nz.filteredHigh;
    if (fh >= T.filteredNoiseWarn) {
      out.push(finding("filtered-noise", fh >= T.filteredNoiseBad ? "problem" : "warn",
        "Noise is getting through your filters",
        `About ${f1(fh)} deg/s of vibration above 100 Hz reaches the PID controller. That noise gets amplified by D and shows up as hot motors.`,
        { why: "Filtered gyro should look almost flat above 100 Hz on a healthy quad.",
          fix: ["Check motor temperature after a 30 second hover: too hot to touch means stop and fix this first.",
            "Fix mechanical causes first: bent props, loose screws, damaged motor bells.",
            rpmOn ? "Then move the gyro filter slider one step to the left (more filtering)." : "Turn on RPM filtering (see below) before adding more filter delay."],
          evidence: { filteredNoiseDegS: fh } }));
    } else {
      out.push(finding("filtered-noise", "good", "Filters are doing their job",
        `Only ${f2(fh)} deg/s of vibration above 100 Hz gets past them.`, { evidence: { filteredNoiseDegS: fh } }));
    }

    if (nz.rawHigh != null) {
      const rh = nz.rawHigh;
      const peaks = classifyPeaks(nz.bins);
      if (rh >= T.rawNoiseWarn) {
        out.push(finding("raw-noise", rh >= T.rawNoiseBad ? "problem" : "warn",
          "The quad itself is noisy",
          `Before filtering there's ${f0(rh)} deg/s of vibration above 100 Hz. Filters can hide it, but only by adding delay that makes the quad feel softer.`,
          { fix: ["Swap to fresh, balanced props.", "Spin each motor by hand and feel for grit or a wobbly bell.",
            "Check the stack and arm screws, and that nothing (antenna, camera, battery strap) can rattle."],
            evidence: { rawNoiseDegS: rh } }));
      }
      // On small quads logged slowly, aliased motor noise can look like a fixed peak.
      if (peaks.kind === "fixed" && !(micro && fl.rate < 1500)) {
        const hz = Math.round(peaks.freq / 5) * 5;
        out.push(finding("frame-resonance", "warn", `Fixed vibration at about ${hz} Hz`,
          `There's a peak near ${hz} Hz that stays at the same frequency whatever the throttle. That usually means something on the frame is resonating, not the motors.`,
          { why: "Motor noise rises with throttle; a peak that doesn't move comes from the structure.",
            fix: ["Look for a loose or cracked arm, a loose camera or VTX, or a flapping antenna.",
              "If the frame is fine, a static gyro notch at that frequency can remove it."],
            cli: [`set gyro_notch1_hz = ${hz}`, `set gyro_notch1_cutoff = ${Math.round(hz * 0.7)}`, "save"],
            evidence: { freqHz: peaks.freq } }));
      } else if (peaks.kind === "motor" && !rpmOn) {
        out.push(finding("motor-noise-no-rpm", "warn", "Motor noise without RPM filtering",
          `The main noise moves from about ${f0(peaks.from)} to ${f0(peaks.to)} Hz as throttle rises, which is motor noise. RPM filtering is built to remove exactly this, and it's off.`,
          { fix: ["If your ESCs run BLHeli_32, Bluejay or AM32, turn on Bidirectional DShot in the Motors tab and set the motor poles (14 for most 5 inch motors). RPM filtering then works on its own."],
            cli: ["set dshot_bidir = ON", "save"], evidence: peaks }));
      }
    }
    if (!rpmOn && fl.fw.kind === "Betaflight" && !out.some((x) => x.id === "motor-noise-no-rpm")) {
      out.push(finding("rpm-filter-off", "info", "RPM filtering is off",
        "It's the single biggest noise improvement in Betaflight, if your ESCs support bidirectional DShot (BLHeli_32, Bluejay, AM32).",
        { cli: ["set dshot_bidir = ON", "save"] }));
    }
  }

  // ---- Tune: step response -----------------------------------------------
  const tuneIssues: { axis: "roll" | "pitch"; kind: "overshoot" | "slow"; s: StepResult }[] = [];
  for (const axis of ["roll", "pitch"] as const) {
    const s = m.step[axis];
    if (!s || s.windows < T.minStepWindows) continue;
    if (s.overshootPct >= T.overshootWarn) tuneIssues.push({ axis, kind: "overshoot", s });
    else if (s.t50 > T.slowT50) tuneIssues.push({ axis, kind: "slow", s });
  }
  const judged = (["roll", "pitch"] as const).filter((a) => (m.step[a]?.windows ?? 0) >= T.minStepWindows);
  if (!judged.length) {
    out.push(finding("step-data", "info", "Not enough stick movement to judge the tune",
      "Fly a pack with some quick rolls, flips and snap stops, and I can show how well the quad follows your sticks."));
  }
  const over = tuneIssues.filter((x) => x.kind === "overshoot");
  if (over.length) {
    const worst = over.reduce((a, b) => (a.s.overshootPct > b.s.overshootPct ? a : b));
    const axes = over.map((x) => x.axis).join(" and ");
    out.push(finding("overshoot", worst.s.overshootPct >= T.overshootBad ? "problem" : "warn",
      `${axes[0].toUpperCase() + axes.slice(1)} overshoot${over.length > 1 ? "" : "s"} your stick input`,
      `After a stick move the quad goes about ${f0(worst.s.overshootPct)}% past where you asked, then comes back. You feel it as bounce at the end of flips and rolls.`,
      { why: "This usually means not enough damping (D) for the amount of P, or feedforward set high.",
        fix: ["Move the Damping slider up one step (for example 1.0 to 1.1) and fly again.",
          "If that makes motors warm, instead move the Stick response (feedforward) slider down one step.",
          "Change one thing at a time and compare logs."],
        evidence: Object.fromEntries(over.map((x) => [x.axis, { overshootPct: x.s.overshootPct, peakMs: x.s.peakMs }])) }));
  }
  const slow = tuneIssues.filter((x) => x.kind === "slow");
  if (slow.length) {
    out.push(finding("slow-response", "warn", "Response to the sticks is slow",
      `It takes about ${f0(Math.max(...slow.map((x) => x.s.t50)))} ms to get halfway to a stick move on ${slow.map((x) => x.axis).join(" and ")}. That feels floaty or vague.`,
      { fix: ["Move the Stick response (feedforward) slider up a step, or the Master multiplier up 0.1.",
        "Heavy filtering also adds delay: if the noise checks above look clean, you have room to filter less."],
        evidence: Object.fromEntries(slow.map((x) => [x.axis, { t50Ms: x.s.t50 }])) }));
  }
  if (judged.length && !tuneIssues.length) {
    out.push(finding("tune", "good", "The quad follows your sticks well",
      `${judged.length === 2 ? "Roll and pitch settle" : `${judged[0][0].toUpperCase() + judged[0].slice(1)} settles`} with little overshoot and reach${judged.length === 2 ? "" : "es"} your stick input quickly.`,
      { evidence: Object.fromEntries(judged.map((a) => [a, { overshootPct: m.step[a]!.overshootPct, t50Ms: m.step[a]!.t50 }])) }));
  }

  // ---- Prop wash ---------------------------------------------------------
  const pw = m.propwash;
  if (pw && pw.events >= T.minPropwashEvents && pw.ratio != null) {
    if (pw.ratio >= T.propwashWarn) {
      const idle = Number(sys.dynamic_idle_min_rpm ?? 0);
      const cells = m.battery?.cells ?? 0;
      const bigQuad = cells >= 3; // 1-2S is usually a whoop or toothpick, where the right value differs a lot
      out.push(finding("propwash", pw.ratio >= T.propwashBad ? "problem" : "warn",
        "Prop wash after throttle chops",
        `In the half second after you chop throttle, the quad wobbles about ${f1(pw.ratio)}x more than in normal flight (${pw.events} chops found).`,
        { why: "When props fall into their own turbulent air at low throttle they lose grip, and the tune has to fight it.",
          fix: [
            "Raise D a little (Damping slider up one step) if motors stay cool.",
            bidir && idle === 0 ? (bigQuad
              ? "Turn on dynamic idle so props keep some grip at zero throttle (about 30 for a 5 inch quad)."
              : "Turn on dynamic idle so props keep some grip at zero throttle. Small quads need a much higher value than 5 inch ones, so start from your quad's Betaflight preset.") : null,
            "Less filter delay helps too, if the noise checks above are clean.",
            "Flying lines that don't drop straight through your own wash helps as much as any setting."].filter((x): x is string => Boolean(x)),
          cli: bidir && idle === 0 && bigQuad ? ["set dyn_idle_min_rpm = 30", "save"] : [],
          evidence: { ...pw } }));
    } else {
      out.push(finding("propwash", "good", "Prop wash is under control",
        `The quad stays nearly as steady after throttle chops as in normal flight (${pw.events} chops found).`, { evidence: { ...pw } }));
    }
  }

  // ---- Motors ------------------------------------------------------------
  const mo = m.motors;
  if (mo && fl.motors.length) {
    if (mo.saturationPct >= T.saturationWarn) {
      const punch = mo.saturationAtFullThrottlePct > 60;
      out.push(finding("saturation", punch ? "info" : mo.saturationPct >= T.saturationBad ? "problem" : "warn",
        `Motors maxed out ${f1(mo.saturationPct)}% of the flight`,
        punch ? "Most of it was during full-throttle punches, which is normal."
          : "When a motor sits at 100% the flight controller has nothing left to correct with, so the quad can wobble or lose its line, and ESCs can desync.",
        { fix: punch ? [] : ["Check for a weak or failing motor, a damaged prop, or a battery that's sagging hard.",
          "If the build is fine, lower the Master multiplier one step: the tune may be more aggressive than the power available."],
          evidence: { saturationPct: mo.saturationPct, duringPunchOutsPct: mo.saturationAtFullThrottlePct } }));
    }
    if (mo.cruiseSamples > fl.rate * 5 && fl.motors.length === 4) {
      const worst = mo.imbalancePct.reduce((bi, v, i, a) => (Math.abs(v) > Math.abs(a[bi]) ? i : bi), 0);
      const v = mo.imbalancePct[worst];
      if (Math.abs(v) >= T.imbalanceWarn) {
        out.push(finding("imbalance", Math.abs(v) >= T.imbalanceBad ? "problem" : "warn",
          `Motor ${worst + 1} (${QUADX[worst]}) works ${f0(Math.abs(v))}% ${v > 0 ? "harder" : "less"} than average`,
          "In steady flight all four motors should do about the same work.",
          { why: "Usually the battery or camera shifts the weight to one side, a prop is bent or chipped, or one motor is weaker.",
            fix: ["Centre the battery so the quad balances on its middle.", "Swap the prop on that corner.",
              "If it persists, swap that motor with another corner and see if the problem follows the motor."],
            evidence: { imbalancePct: mo.imbalancePct, motorOrder: "Betaflight default Quad X" } }));
      }
    }
    const jit = Math.max(...mo.jitterPct);
    if (fl.rate >= T.minRateForNoise && jit >= T.jitterWarn) {
      out.push(finding("motor-jitter", jit >= T.jitterBad ? "problem" : "warn", "Motor commands are shaky",
        `The motor signals shake by about ${f1(jit)}% of their range at high frequency. That energy turns into heat in the motors.`,
        { fix: ["Fix noise at the source first (props, motors, loose parts).", "Then try the D-term filter slider one step to the left."],
          evidence: { jitterPct: mo.jitterPct } }));
    }
  }

  // ---- Battery -----------------------------------------------------------
  const b = m.battery;
  if (b) {
    if (b.minCellV < T.cellSagWarn) {
      out.push(finding("battery-sag", b.minCellV < T.cellSagBad ? "problem" : "warn",
        `Battery dropped to ${f2(b.minCellV)} V per cell`,
        `This ${b.cells}S pack started at ${f2(b.startCellV)} V per cell. Dropping below ${T.cellSagWarn} V under load ages packs fast${b.minCellV < T.cellSagBad ? ", and below 3.0 V risks damaging them" : ""}.`,
        { fix: ["Land a little earlier, or set a voltage warning in the OSD.", "If this happens on short flights, the pack may be worn out or too small for the build."],
          evidence: { ...b } }));
    }
  }

  return out;
}

const ORDER: Record<Severity, number> = { problem: 0, warn: 1, info: 2, good: 3 };
export function sortFindings(list: Finding[]): Finding[] {
  return [...list].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

/** A rough 0-100 health score so pilots can compare flights at a glance. */
export function score(findings: Finding[]): number {
  let s = 100;
  for (const f of findings) {
    if (f.id === "log-rate") continue; // a logging setting, not the quad's health
    s -= f.severity === "problem" ? 15 : f.severity === "warn" ? 6 : 0;
  }
  return Math.max(0, s);
}
