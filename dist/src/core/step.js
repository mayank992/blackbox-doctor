// Step response by deconvolution: treat each axis as a black box that turns
// setpoint (what the pilot asked for) into gyro (what the quad did), estimate its
// impulse response from many short windows, and integrate it into a step response.
// Same idea as PID-Analyzer and PIDtoolbox.
import { fft, ifft, hann, nextPow2 } from "./dsp.js";
const WINDOW_S = 1.0; // length of each analysed slice of flight
const RESPONSE_S = 0.5; // how much of the step response to keep
const MIN_INPUT = 100; // deg/s of stick movement needed for a slice to count (gentle hovering,
// e.g. angle mode, is closed-loop and gives a meaningless response)
const CUT_HZ = 25; // deconvolve below this; above it the estimate is mostly noise
export function stepResponse(setpoint, gyro, rate, range) {
    const win = Math.round(WINDOW_S * rate);
    const size = nextPow2(win * 2); // zero-padded so the response doesn't wrap around
    const keep = Math.min(Math.round(RESPONSE_S * rate), win);
    if (win < 64 || range.end - range.start < win)
        return null;
    const w = hann(win);
    const steps = [];
    const sr = new Float64Array(size), si = new Float64Array(size);
    const gr = new Float64Array(size), gi = new Float64Array(size);
    const hr = new Float64Array(size), hi = new Float64Array(size);
    for (let s = range.start; s + win <= range.end; s += Math.floor(win / 4)) {
        let maxIn = 0;
        for (let i = 0; i < win; i++)
            maxIn = Math.max(maxIn, Math.abs(setpoint[s + i]));
        if (maxIn < MIN_INPUT)
            continue;
        sr.fill(0);
        si.fill(0);
        gr.fill(0);
        gi.fill(0);
        for (let i = 0; i < win; i++) {
            sr[i] = setpoint[s + i] * w[i];
            gr[i] = gyro[s + i] * w[i];
        }
        fft(sr, si);
        fft(gr, gi);
        let power = 0;
        for (let k = 0; k < size; k++)
            power += sr[k] * sr[k] + si[k] * si[k];
        const eps = (power / size) * 1e-6; // tiny regularisation, only guards against 0/0
        for (let k = 0; k < size; k++) {
            const f = (Math.min(k, size - k) * rate) / size;
            const taper = f <= CUT_HZ ? 1 : Math.exp(-(((f - CUT_HZ) / (CUT_HZ * 0.4)) ** 2)); // smooth roll-off
            const den = sr[k] * sr[k] + si[k] * si[k] + eps;
            // H = G * conj(S) / (|S|^2 + eps)
            hr[k] = ((gr[k] * sr[k] + gi[k] * si[k]) / den) * taper;
            hi[k] = ((gi[k] * sr[k] - gr[k] * si[k]) / den) * taper;
        }
        ifft(hr, hi);
        const step = new Float64Array(keep);
        let acc = 0;
        for (let i = 0; i < keep; i++) {
            acc += hr[i];
            step[i] = acc;
        }
        steps.push(step);
    }
    if (steps.length < 3)
        return null;
    // Median across slices: robust to the odd crash or flip.
    const median = new Float64Array(keep);
    const col = new Float64Array(steps.length);
    for (let i = 0; i < keep; i++) {
        for (let j = 0; j < steps.length; j++)
            col[j] = steps[j][i];
        col.sort();
        median[i] = col[col.length >> 1];
    }
    const ms = (i) => (i / rate) * 1000;
    let peak = -Infinity, peakAt = 0;
    for (let i = 0; i < keep; i++)
        if (median[i] > peak) {
            peak = median[i];
            peakAt = i;
        }
    const settleFrom = Math.round(0.2 * rate);
    let steady = 0;
    for (let i = settleFrom; i < keep; i++)
        steady += median[i];
    steady /= Math.max(1, keep - settleFrom);
    let t50 = NaN;
    for (let i = 0; i < keep; i++)
        if (median[i] >= 0.5 * steady) {
            t50 = ms(i);
            break;
        }
    // A trustworthy estimate settles near 0.9 (see below). Far off means the slices didn't
    // contain clean stick moves (crashes, angle mode, turtle mode), so don't pretend.
    if (!(steady > 0.6 && steady < 1.3))
        return null;
    // Windowing biases the settled level a little below 1 even for perfect tracking
    // (checked on synthetic systems), so report the shape relative to where it settles.
    const norm = steady > 0.2 ? steady : 1;
    return {
        t: Array.from({ length: keep }, (_, i) => ms(i)),
        step: Array.from(median, (v) => v / norm),
        peak: peak / norm, peakMs: ms(peakAt), steady, t50,
        overshootPct: steady > 0 ? ((peak - steady) / steady) * 100 : NaN,
        windows: steps.length,
    };
}
