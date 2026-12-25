import type { Finding, Flight, Measurements, ThrottleBin } from "./types.js";
export declare const THRESHOLDS: {
    minRateForNoise: number;
    goodLogRate: number;
    filteredNoiseWarn: number;
    filteredNoiseBad: number;
    rawNoiseWarn: number;
    rawNoiseBad: number;
    peakProminence: number;
    overshootWarn: number;
    overshootBad: number;
    slowT50: number;
    minStepWindows: number;
    propwashWarn: number;
    propwashBad: number;
    minPropwashEvents: number;
    saturationWarn: number;
    saturationBad: number;
    imbalanceWarn: number;
    imbalanceBad: number;
    jitterWarn: number;
    jitterBad: number;
    cellSagWarn: number;
    cellSagBad: number;
};
export declare const MICRO_THRESHOLDS: {
    filteredNoiseWarn: number;
    filteredNoiseBad: number;
    rawNoiseWarn: number;
    rawNoiseBad: number;
    jitterWarn: number;
    jitterBad: number;
    cellSagWarn: number;
    cellSagBad: number;
    goodLogRate: number;
};
export type PeakClass = {
    kind: "none";
    points: number;
} | {
    kind: "motor";
    slope: number;
    from: number;
    to: number;
    points: number;
} | {
    kind: "fixed";
    freq: number;
    points: number;
} | {
    kind: "mixed";
    from: number;
    to: number;
    points: number;
};
/** Classify throttle-binned spectrum peaks: do they follow throttle (motors) or stay put (frame)? */
export declare function classifyPeaks(bins: Pick<ThrottleBin, "throttle" | "windows" | "spec" | "peak">[]): PeakClass;
export declare function diagnose(fl: Flight, m: Measurements): Finding[];
export declare function sortFindings(list: Finding[]): Finding[];
/** A rough 0-100 health score so pilots can compare flights at a glance. */
export declare function score(findings: Finding[]): number;
