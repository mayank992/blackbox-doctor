// Turns a flight into numbers. No judgement here: diagnose.js decides what's good or bad.
import { welch, nextPow2, highpass, rms, percentile, mean } from "./dsp.js";
import { stepResponse } from "./step.js";
const THROTTLE_BINS = 10;
/** RMS in signal units of the part of an amplitude spectrum between lo and hi Hz. */
function bandRms(spec, lo, hi) {
    let s = 0;
    for (let k = 0; k < spec.freqs.length; k++) {
        if (spec.freqs[k] >= lo && spec.freqs[k] < hi)
            s += spec.amp[k] * spec.amp[k];
    }
    return Math.sqrt(s / 2 / 1.5); // amplitude -> RMS, and Hann window noise bandwidth
}
function windowStarts(range, size, step = size >> 1) {
    const out = [];
    for (let s = range.start; s + size <= range.end; s += step)
        out.push(s);
    return out;
}
function avgSpectra(specs) {
    const amp = new Float64Array(specs[0].amp.length);
    for (const s of specs)
        for (let k = 0; k < amp.length; k++)
            amp[k] += s.amp[k] / specs.length;
    return { freqs: specs[0].freqs, amp };
}
function findPeak(spec, lo, hi) {
    let best = -1, f = NaN;
    const inBand = [];
    for (let k = 0; k < spec.freqs.length; k++) {
        if (spec.freqs[k] < lo || spec.freqs[k] > hi)
            continue;
        inBand.push(spec.amp[k]);
        if (spec.amp[k] > best) {
            best = spec.amp[k];
            f = spec.freqs[k];
        }
    }
    const floor = inBand.length ? percentile(inBand, 50) : 0;
    return { freq: f, amp: best, prominence: floor > 0 ? best / floor : 0 };
}
function measureNoise(fl) {
    const size = Math.max(256, nextPow2(fl.rate * 0.5));
    const starts = windowStarts(fl.flying, size);
    if (starts.length < 4)
        return null;
    const nyq = fl.rate / 2;
    const perAxis = (sig) => welch(sig, starts, size, fl.rate);
    const filtered = fl.gyro.map(perAxis);
    const raw = fl.gyroRaw ? fl.gyroRaw.map(perAxis) : null;
    const rp = avgSpectra(filtered.slice(0, 2));
    const rpRaw = raw ? avgSpectra(raw.slice(0, 2)) : null;
    // Throttle-binned spectra (roll+pitch, unfiltered when we have it) for the heatmap
    // and to tell motor noise (moves with throttle) from frame resonance (doesn't).
    const src = fl.gyroRaw ?? fl.gyro;
    const byBin = Array.from({ length: THROTTLE_BINS }, () => []);
    for (const s of starts) {
        const thr = mean(fl.throttle, s, s + size);
        byBin[Math.min(THROTTLE_BINS - 1, Math.floor(thr / (100 / THROTTLE_BINS)))].push(s);
    }
    const bins = byBin.map((st, b) => {
        if (st.length < 2)
            return { throttle: (b + 0.5) * (100 / THROTTLE_BINS), windows: st.length, spec: null };
        const spec = avgSpectra([welch(src[0], st, size, fl.rate), welch(src[1], st, size, fl.rate)]);
        return { throttle: (b + 0.5) * (100 / THROTTLE_BINS), windows: st.length, spec, peak: findPeak(spec, 80, nyq * 0.95) };
    });
    return {
        size, windows: starts.length, nyquist: nyq,
        spectra: { freqs: Array.from(rp.freqs), roll: Array.from(filtered[0].amp), pitch: Array.from(filtered[1].amp),
            yaw: Array.from(filtered[2].amp), rollPitchRaw: rpRaw ? Array.from(rpRaw.amp) : null },
        filteredHigh: bandRms(rp, 100, nyq), // deg/s of noise left after filters, above 100 Hz
        filteredMid: bandRms(rp, 20, 100),
        rawHigh: rpRaw ? bandRms(rpRaw, 100, nyq) : null,
        filteredPeak: findPeak(rp, 80, nyq * 0.95),
        rawPeak: rpRaw ? findPeak(rpRaw, 80, nyq * 0.95) : null,
        yawHigh: bandRms(filtered[2], 100, nyq),
        bins,
    };
}
function measurePropwash(fl) {
    if (!fl.hasSetpoint)
        return null;
    const r = fl.rate, n = fl.n;
    const after = Math.round(0.4 * r), look = Math.round(0.25 * r);
    // Tracking error on roll and pitch, kept to the 20-90 Hz band where prop wash lives.
    const band = [0, 1].map((a) => {
        const e = new Float64Array(n);
        for (let i = 0; i < n; i++)
            e[i] = fl.gyro[a][i] - fl.setpoint[a][i];
        const hp = highpass(e, 20, r);
        // one-pole low-pass at 90 Hz
        const out = new Float64Array(n), k = 1 - Math.exp((-2 * Math.PI * 90) / r);
        for (let i = 1; i < n; i++)
            out[i] = out[i - 1] + k * (hp[i] - out[i - 1]);
        return out;
    });
    const winRms = (s) => {
        let acc = 0;
        for (const b of band)
            for (let i = s; i < s + after; i++)
                acc += b[i] * b[i];
        return Math.sqrt(acc / (2 * after));
    };
    // Throttle chops: throttle falls by 25+ points within a quarter second, to below 35 %.
    const events = [];
    const { start, end } = fl.flying;
    for (let i = start + look; i + after < end; i++) {
        if (fl.throttle[i] < 35 && fl.throttle[i - look] - fl.throttle[i] > 25) {
            events.push(winRms(i));
            i += after; // don't count the same chop twice
        }
    }
    const baseline = [];
    for (let s = start; s + after < end; s += after)
        baseline.push(winRms(s));
    if (!baseline.length)
        return null;
    const base = percentile(baseline, 50);
    const ev = events.length ? percentile(events, 50) : null;
    return { events: events.length, eventRms: ev, baselineRms: base, ratio: ev && base ? ev / base : null };
}
function measureMotors(fl) {
    if (!fl.motors.length)
        return null;
    const { start, end } = fl.flying;
    let sat = 0, satFull = 0, total = 0;
    const cruise = fl.motors.map(() => 0);
    let cruiseCount = 0;
    for (let i = start; i < end; i++) {
        total++;
        let max = 0;
        for (const m of fl.motors)
            max = Math.max(max, m[i]);
        if (max >= 0.99) {
            sat++;
            if (fl.throttle[i] > 85)
                satFull++;
        }
        const calm = !fl.hasSetpoint || (Math.abs(fl.setpoint[0][i]) < 30 && Math.abs(fl.setpoint[1][i]) < 30 && Math.abs(fl.setpoint[2][i]) < 30);
        if (calm && fl.throttle[i] > 20 && fl.throttle[i] < 75) {
            fl.motors.forEach((m, j) => (cruise[j] += m[i]));
            cruiseCount++;
        }
    }
    const avg = cruise.map((c) => (cruiseCount ? c / cruiseCount : NaN));
    const overall = mean(avg);
    const jitter = fl.motors.map((m) => rms(highpass(m.subarray(start, end), 80, fl.rate)));
    return {
        saturationPct: total ? (sat / total) * 100 : 0,
        saturationAtFullThrottlePct: sat ? (satFull / sat) * 100 : 0, // share of maxed-out moments that were punch-outs
        cruiseAvg: avg,
        cruiseSamples: cruiseCount,
        imbalancePct: avg.map((a) => (overall > 0 ? ((a - overall) / overall) * 100 : 0)),
        jitterPct: jitter.map((j) => j * 100), // high-frequency wobble in motor commands, % of range
    };
}
function measureBattery(fl) {
    if (!fl.vbat)
        return null;
    const v = fl.vbat.subarray(fl.flying.start, fl.flying.end).filter((x) => x > 1);
    if (v.length < 10)
        return null;
    const vmax = percentile(v, 99), vmin = percentile(v, 2); // ignore the briefest dips
    // Full-cell voltage from the header (4.30 normal, 4.35 for HV packs like most 1S whoops).
    const fullCell = (Number(fl.sys.vbatmaxcellvoltage) || 430) / 100;
    const cells = Math.max(1, Math.ceil(vmax / (fullCell + 0.08)));
    return { cells, startV: vmax, minV: vmin, minCellV: vmin / cells, startCellV: vmax / cells };
}
export function measure(fl) {
    const steps = fl.hasSetpoint && fl.hasGyro
        ? [0, 1, 2].map((a) => stepResponse(fl.setpoint[a], fl.gyro[a], fl.rate, fl.flying))
        : [null, null, null];
    return {
        noise: fl.hasGyro ? measureNoise(fl) : null,
        step: { roll: steps[0], pitch: steps[1], yaw: steps[2] },
        propwash: measurePropwash(fl),
        motors: measureMotors(fl),
        battery: measureBattery(fl),
    };
}
