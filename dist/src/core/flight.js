// Pulls the signals the checks need out of a parsed log, in real units,
// and works out which part of the log was actual flying.
const AXES = ["roll", "pitch", "yaw"];
const DEBUG_GYRO_SCALED = 6; // Betaflight debug mode that logs unfiltered gyro in debug[0..2]
function field(log, name) {
    return log.fields[name] ?? null;
}
export function firmwareInfo(sys) {
    const rev = sys["Firmware revision"] ?? "";
    const kind = /betaflight/i.test(rev) ? "Betaflight"
        : /inav/i.test(rev) ? "INAV"
            : /emuflight/i.test(rev) ? "EmuFlight"
                : /rotorflight/i.test(rev) ? "Rotorflight"
                    : "Unknown";
    return {
        kind,
        // The parser only fills firmwareVersion for Betaflight/INAV; read others from the revision string.
        version: sys.firmwareVersion && sys.firmwareVersion !== "0.0.0"
            ? sys.firmwareVersion : (rev.match(/\s(\d+\.\d+\.\d+[\w.-]*)/)?.[1] ?? ""),
        revision: rev,
        board: (sys["Board information"] ?? "").trim(),
        craft: (sys["Craft name"] ?? "").trim(),
    };
}
export function buildFlight(log) {
    const sys = log.sysConfig;
    const fw = firmwareInfo(sys);
    const n = log.frameCount;
    const rate = log.sampleRate;
    const gyro = AXES.map((_, a) => field(log, `gyroADC[${a}]`));
    const setpoint = AXES.map((_, a) => field(log, `setpoint[${a}]`));
    // Unfiltered gyro: newer firmware can log it as its own field; older logs carry it
    // in debug[0..2] when debug_mode = GYRO_SCALED.
    let raw = AXES.map((_, a) => field(log, `gyroUnfilt[${a}]`));
    let gyroRawSource = raw.every(Boolean) ? "gyroUnfilt" : null;
    if (!gyroRawSource && fw.kind === "Betaflight" && Number(sys.debug_mode) === DEBUG_GYRO_SCALED) {
        raw = AXES.map((_, a) => field(log, `debug[${a}]`));
        gyroRawSource = raw.every(Boolean) ? "debug" : null;
    }
    const gyroRaw = gyroRawSource ? raw : null;
    // Throttle as 0..100 %.
    const rcThr = field(log, "rcCommand[3]");
    const throttle = new Float64Array(n);
    if (rcThr) {
        const lo = 1000, hi = 2000;
        for (let i = 0; i < n; i++)
            throttle[i] = Math.max(0, Math.min(100, ((rcThr[i] - lo) / (hi - lo)) * 100));
    }
    // Motors as 0..1 of the usable output range.
    const motorNames = Object.keys(log.fields).filter((k) => /^motor\[\d+\]$/.test(k));
    const [mMin, mMax] = Array.isArray(sys.motorOutput) && sys.motorOutput[1] > sys.motorOutput[0]
        ? sys.motorOutput : [1000, 2000];
    const motors = motorNames.map((name) => {
        const src = log.fields[name], out = new Float64Array(n);
        for (let i = 0; i < n; i++)
            out[i] = (src[i] - mMin) / (mMax - mMin);
        return out;
    });
    // Battery voltage in volts (Betaflight 4.x logs hundredths of a volt).
    const vbatRaw = field(log, "vbatLatest");
    const vbat = vbatRaw ? Float64Array.from(vbatRaw, (v) => v / 100) : null;
    // Flying window: from the first to the last moment throttle went above 15 %.
    // This skips the idle on the ground before take-off and after landing.
    let first = -1, last = -1;
    for (let i = 0; i < n; i++)
        if (throttle[i] > 15) {
            if (first < 0)
                first = i;
            last = i;
        }
    const flying = first >= 0 && last > first ? { start: first, end: last + 1 } : { start: 0, end: n };
    const flyingSeconds = (flying.end - flying.start) / (rate || 1);
    return {
        sys, fw, n, rate, time: log.time,
        // Checks only read gyro/setpoint when hasGyro/hasSetpoint say they exist.
        gyro: gyro, setpoint: setpoint, gyroRaw, gyroRawSource, throttle, motors, vbat, flying, flyingSeconds,
        hasGyro: gyro.every(Boolean),
        hasSetpoint: setpoint.every(Boolean),
    };
}
export { AXES };
