// Public entry point: bytes in, one report per flight out.
import { loadBlackbox } from "./load.js";
import { buildFlight } from "./flight.js";
import { measure } from "./measure.js";
import { diagnose, sortFindings, score, THRESHOLDS } from "./diagnose.js";
export { isError } from "./types.js";
export { THRESHOLDS };
export const VERSION = "0.1.0";
/** Keep at most `max` points of a curve (charts don't need thousands). */
function thin(xs, ys, max, xMax = Infinity) {
    const idx = [];
    for (let i = 0; i < xs.length && xs[i] <= xMax; i++)
        idx.push(i);
    const step = Math.max(1, Math.ceil(idx.length / max));
    const keep = idx.filter((_, j) => j % step === 0);
    return { x: keep.map((i) => +xs[i].toFixed(2)), y: ys ? keep.map((i) => +ys[i].toPrecision(4)) : [] };
}
function charts(fl, m) {
    const c = { step: {} };
    const nz = m.noise;
    if (nz) {
        const f = nz.spectra.freqs, max = 220;
        c.spectrum = {
            freqs: thin(f, null, max).x,
            roll: thin(f, nz.spectra.roll, max).y,
            pitch: thin(f, nz.spectra.pitch, max).y,
            yaw: thin(f, nz.spectra.yaw, max).y,
            rollPitchRaw: nz.spectra.rollPitchRaw ? thin(f, nz.spectra.rollPitchRaw, max).y : null,
        };
        // Throttle x frequency heatmap (unfiltered gyro if logged).
        const cols = 120;
        c.heatmap = {
            source: fl.gyroRawSource ? "unfiltered gyro" : "filtered gyro",
            freqs: thin(f, null, cols).x,
            throttle: nz.bins.map((b) => b.throttle),
            rows: nz.bins.map((b) => (b.spec ? thin(f, b.spec.amp, cols).y : null)),
        };
        c.filters = {
            gyroLpf1: fl.sys.gyro_lowpass_hz || null,
            gyroLpf2: fl.sys.gyro_lowpass2_hz || null,
            dynNotch: fl.sys.dyn_notch_min_hz ? [fl.sys.dyn_notch_min_hz, fl.sys.dyn_notch_max_hz] : null,
        };
    }
    for (const axis of ["roll", "pitch", "yaw"]) {
        const s = m.step[axis];
        if (s)
            c.step[axis] = { ...thin(s.t, s.step, 160), overshootPct: s.overshootPct, t50: s.t50, windows: s.windows };
    }
    if (m.motors)
        c.motors = { cruiseAvg: m.motors.cruiseAvg, imbalancePct: m.motors.imbalancePct };
    return c;
}
/**
 * Analyse a blackbox file.
 * @param {ArrayBuffer|Uint8Array} data  raw .bbl/.bfl/.txt bytes
 * @returns {object[]} one report per flight in the file
 */
export function analyze(data) {
    return loadBlackbox(data).map((log) => {
        if ("error" in log)
            return { index: log.index, error: log.error };
        const fl = buildFlight(log);
        if (fl.n < 100)
            return { index: log.index, error: "This log is too short to analyse." };
        const m = measure(fl);
        const findings = sortFindings(diagnose(fl, m));
        return {
            index: log.index,
            flight: {
                firmware: `${fl.fw.kind} ${fl.fw.version}`.trim(),
                board: fl.fw.board, craft: fl.fw.craft,
                sampleRateHz: Math.round(fl.rate),
                durationS: +((fl.n / (fl.rate || 1)).toFixed(1)),
                flyingS: +fl.flyingSeconds.toFixed(1),
                unfilteredGyro: Boolean(fl.gyroRaw),
                rpmFilter: Number(fl.sys.dshot_bidir) === 1 && Number(fl.sys.gyro_rpm_notch_harmonics ?? 0) > 0,
                pids: { roll: fl.sys.rollPID, pitch: fl.sys.pitchPID, yaw: fl.sys.yawPID },
            },
            score: score(findings),
            findings,
            charts: charts(fl, m),
        };
    });
}
