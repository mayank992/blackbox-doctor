/** Header settings of a log, as Betaflight's parser exposes them (names vary by firmware). */
export type SysConfig = Record<string, any>;
export interface ParsedLog {
    index: number;
    sysConfig: SysConfig;
    /** One column per logged field, e.g. "gyroADC[0]". */
    fields: Record<string, Float64Array>;
    /** Frame time in microseconds. */
    time: Float64Array;
    sampleRate: number;
    frameCount: number;
    events: Record<string, unknown>[];
}
export interface LogError {
    index: number;
    error: string;
}
export interface Range {
    start: number;
    end: number;
}
export interface FirmwareInfo {
    kind: "Betaflight" | "INAV" | "EmuFlight" | "Rotorflight" | "Unknown";
    version: string;
    revision: string;
    board: string;
    craft: string;
}
export type Axes3 = [Float64Array, Float64Array, Float64Array];
export interface Flight {
    sys: SysConfig;
    fw: FirmwareInfo;
    n: number;
    rate: number;
    time: Float64Array;
    gyro: Axes3;
    setpoint: Axes3;
    gyroRaw: Axes3 | null;
    gyroRawSource: "gyroUnfilt" | "debug" | null;
    /** 0..100 %. */
    throttle: Float64Array;
    /** Each motor as 0..1 of its output range. */
    motors: Float64Array[];
    /** Volts. */
    vbat: Float64Array | null;
    flying: Range;
    flyingSeconds: number;
    hasGyro: boolean;
    hasSetpoint: boolean;
}
export interface Spectrum {
    freqs: Float64Array;
    amp: Float64Array;
}
export interface Peak {
    freq: number;
    amp: number;
    prominence: number;
}
export interface ThrottleBin {
    throttle: number;
    windows: number;
    spec: Spectrum | null;
    peak?: Peak;
}
export interface NoiseMeasure {
    size: number;
    windows: number;
    nyquist: number;
    spectra: {
        freqs: number[];
        roll: number[];
        pitch: number[];
        yaw: number[];
        rollPitchRaw: number[] | null;
    };
    filteredHigh: number;
    filteredMid: number;
    rawHigh: number | null;
    filteredPeak: Peak;
    rawPeak: Peak | null;
    yawHigh: number;
    bins: ThrottleBin[];
}
export interface StepResult {
    t: number[];
    step: number[];
    peak: number;
    peakMs: number;
    steady: number;
    t50: number;
    overshootPct: number;
    windows: number;
}
export interface PropwashMeasure {
    events: number;
    eventRms: number | null;
    baselineRms: number;
    ratio: number | null;
}
export interface MotorMeasure {
    saturationPct: number;
    saturationAtFullThrottlePct: number;
    cruiseAvg: number[];
    cruiseSamples: number;
    imbalancePct: number[];
    jitterPct: number[];
}
export interface BatteryMeasure {
    cells: number;
    startV: number;
    minV: number;
    minCellV: number;
    startCellV: number;
}
export interface Measurements {
    noise: NoiseMeasure | null;
    step: {
        roll: StepResult | null;
        pitch: StepResult | null;
        yaw: StepResult | null;
    };
    propwash: PropwashMeasure | null;
    motors: MotorMeasure | null;
    battery: BatteryMeasure | null;
}
export type Severity = "problem" | "warn" | "info" | "good";
export interface Finding {
    id: string;
    severity: Severity;
    title: string;
    summary: string;
    why?: string;
    fix: string[];
    cli: string[];
    evidence: Record<string, unknown>;
}
export interface Curve {
    x: number[];
    y: number[];
}
export interface Charts {
    spectrum?: {
        freqs: number[];
        roll: number[];
        pitch: number[];
        yaw: number[];
        rollPitchRaw: number[] | null;
    };
    heatmap?: {
        source: string;
        freqs: number[];
        throttle: number[];
        rows: (number[] | null)[];
    };
    filters?: {
        gyroLpf1: number | null;
        gyroLpf2: number | null;
        dynNotch: [number, number] | null;
    };
    step: Partial<Record<"roll" | "pitch" | "yaw", Curve & {
        overshootPct: number;
        t50: number;
        windows: number;
    }>>;
    motors?: {
        cruiseAvg: number[];
        imbalancePct: number[];
    };
}
export interface FlightSummary {
    firmware: string;
    board: string;
    craft: string;
    sampleRateHz: number;
    durationS: number;
    flyingS: number;
    unfilteredGyro: boolean;
    rpmFilter: boolean;
    pids: {
        roll: unknown;
        pitch: unknown;
        yaw: unknown;
    };
}
export interface Report {
    index: number;
    flight: FlightSummary;
    score: number;
    findings: Finding[];
    charts: Charts;
}
export type ReportOrError = Report | LogError;
export declare const isError: (r: ReportOrError) => r is LogError;
