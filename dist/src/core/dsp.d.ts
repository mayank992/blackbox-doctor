import type { Spectrum } from "./types.js";
/** In-place iterative radix-2 FFT. re/im lengths must be the same power of two. */
export declare function fft(re: Float64Array, im: Float64Array): void;
export declare function ifft(re: Float64Array, im: Float64Array): void;
export declare const nextPow2: (n: number) => number;
export declare function hann(n: number): Float64Array;
export declare function mean(a: ArrayLike<number>, from?: number, to?: number): number;
export declare function rms(a: ArrayLike<number>): number;
export declare function percentile(a: ArrayLike<number>, p: number): number;
/**
 * Amplitude spectrum averaged over windows (Welch). `starts` lists window start indexes,
 * so callers can choose which parts of the flight to look at.
 * Returns amplitude in signal units (e.g. deg/s) per frequency bin.
 */
export declare function welch(signal: Float64Array, starts: number[], size: number, sampleRate: number): Spectrum & {
    windows: number;
};
/** Simple one-pole high-pass, enough to strip slow stick movement before measuring jitter. */
export declare function highpass(signal: ArrayLike<number>, cutoffHz: number, sampleRate: number): Float64Array;
/** Band energy: RMS of amplitude-spectrum bins between lo and hi Hz. */
export declare function bandAmp({ freqs, amp }: Spectrum, lo: number, hi: number): number;
/** Frequency of the tallest bin between lo and hi Hz. */
export declare function peakIn({ freqs, amp }: Spectrum, lo: number, hi: number): {
    freq: number;
    amp: number;
};
