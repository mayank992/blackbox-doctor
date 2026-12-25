// Small signal-processing helpers. No dependencies, works in Node and browsers.
/** In-place iterative radix-2 FFT. re/im lengths must be the same power of two. */
export function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1)
            j ^= bit;
        j ^= bit;
        if (i < j) {
            [re[i], re[j]] = [re[j], re[i]];
            [im[i], im[j]] = [im[j], im[i]];
        }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const ang = (-2 * Math.PI) / len;
        const wr = Math.cos(ang), wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
            let cr = 1, ci = 0;
            for (let k = 0; k < len / 2; k++) {
                const a = i + k, b = a + len / 2;
                const tr = re[b] * cr - im[b] * ci;
                const ti = re[b] * ci + im[b] * cr;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
                const ncr = cr * wr - ci * wi;
                ci = cr * wi + ci * wr;
                cr = ncr;
            }
        }
    }
}
export function ifft(re, im) {
    for (let i = 0; i < im.length; i++)
        im[i] = -im[i];
    fft(re, im);
    const n = re.length;
    for (let i = 0; i < n; i++) {
        re[i] /= n;
        im[i] = -im[i] / n;
    }
}
export const nextPow2 = (n) => 2 ** Math.ceil(Math.log2(Math.max(2, n)));
export function hann(n) {
    const w = new Float64Array(n);
    for (let i = 0; i < n; i++)
        w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    return w;
}
export function mean(a, from = 0, to = a.length) {
    let s = 0;
    for (let i = from; i < to; i++)
        s += a[i];
    return to > from ? s / (to - from) : 0;
}
export function rms(a) {
    let s = 0;
    for (let i = 0; i < a.length; i++)
        s += a[i] * a[i];
    return a.length ? Math.sqrt(s / a.length) : 0;
}
export function percentile(a, p) {
    if (!a.length)
        return NaN;
    const s = Float64Array.from(a).sort();
    return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))];
}
/**
 * Amplitude spectrum averaged over windows (Welch). `starts` lists window start indexes,
 * so callers can choose which parts of the flight to look at.
 * Returns amplitude in signal units (e.g. deg/s) per frequency bin.
 */
export function welch(signal, starts, size, sampleRate) {
    const w = hann(size);
    const wsum = w.reduce((s, x) => s + x, 0);
    const bins = size / 2 + 1;
    const acc = new Float64Array(bins);
    const re = new Float64Array(size), im = new Float64Array(size);
    let count = 0;
    for (const s of starts) {
        if (s + size > signal.length)
            continue;
        const m = mean(signal, s, s + size);
        for (let i = 0; i < size; i++) {
            re[i] = (signal[s + i] - m) * w[i];
            im[i] = 0;
        }
        fft(re, im);
        for (let k = 0; k < bins; k++)
            acc[k] += Math.hypot(re[k], im[k]) * (k === 0 ? 1 : 2) / wsum;
        count++;
    }
    if (count)
        for (let k = 0; k < bins; k++)
            acc[k] /= count;
    const freqs = Float64Array.from({ length: bins }, (_, k) => (k * sampleRate) / size);
    return { freqs, amp: acc, windows: count };
}
/** Simple one-pole high-pass, enough to strip slow stick movement before measuring jitter. */
export function highpass(signal, cutoffHz, sampleRate) {
    const out = new Float64Array(signal.length);
    const rc = 1 / (2 * Math.PI * cutoffHz), dt = 1 / sampleRate, a = rc / (rc + dt);
    for (let i = 1; i < signal.length; i++)
        out[i] = a * (out[i - 1] + signal[i] - signal[i - 1]);
    return out;
}
/** Band energy: RMS of amplitude-spectrum bins between lo and hi Hz. */
export function bandAmp({ freqs, amp }, lo, hi) {
    let s = 0;
    for (let k = 0; k < freqs.length; k++)
        if (freqs[k] >= lo && freqs[k] < hi)
            s += amp[k] * amp[k];
    return Math.sqrt(s);
}
/** Frequency of the tallest bin between lo and hi Hz. */
export function peakIn({ freqs, amp }, lo, hi) {
    let best = -1, f = NaN;
    for (let k = 0; k < freqs.length; k++) {
        if (freqs[k] >= lo && freqs[k] <= hi && amp[k] > best) {
            best = amp[k];
            f = freqs[k];
        }
    }
    return { freq: f, amp: best };
}
