import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyze, isError } from "../src/core/index.js";
import { stepResponse } from "../src/core/step.js";
import { classifyPeaks } from "../src/core/diagnose.js";
console.debug = () => { };
test("reads the sample log and produces findings", () => {
    const reports = analyze(readFileSync(new URL("../../samples/sample-betaflight-4.3.bfl", import.meta.url) /* runs from dist/test */));
    assert.equal(reports.length, 1);
    const r = reports[0];
    if (isError(r))
        throw new Error(r.error);
    assert.match(r.flight.firmware, /Betaflight 4\.3/);
    assert.ok(r.flight.flyingS > 200);
    assert.ok(r.findings.length > 0);
    assert.ok(r.score >= 0 && r.score <= 100);
    for (const f of r.findings) {
        assert.ok(["problem", "warn", "info", "good"].includes(f.severity));
        assert.ok(f.title && f.summary);
    }
    assert.ok(r.charts.spectrum && r.charts.heatmap && r.charts.step.roll);
});
test("garbage input gives no flights instead of throwing", () => {
    assert.deepEqual(analyze(new Uint8Array(1000)), []);
});
// Known second-order systems: the step response should recover their overshoot.
function simulate(zeta, rate = 2000, n = 120000) {
    const sp = new Float64Array(n), g = new Float64Array(n);
    let v = 0, t = 0, seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
        if (i % 300 === 0)
            t = (rand() - 0.5) * 700;
        v += (t - v) * 0.05;
        sp[i] = v;
    }
    const wn = 2 * Math.PI * 30, dt = 1 / rate;
    let x = 0, dx = 0;
    for (let i = 0; i < n; i++) {
        dx += (wn * wn * (sp[i] - x) - 2 * zeta * wn * dx) * dt;
        x += dx * dt;
        g[i] = x;
    }
    const r = stepResponse(sp, g, rate, { start: 0, end: n });
    assert.ok(r, "no step response");
    return r;
}
test("step response measures overshoot of a known system", () => {
    const damped = simulate(1.0), bouncy = simulate(0.4);
    assert.ok(damped.overshootPct < 8, `critically damped gave ${damped.overshootPct}%`);
    assert.ok(bouncy.overshootPct > 18 && bouncy.overshootPct < 35, `zeta 0.4 (25% true) gave ${bouncy.overshootPct}%`);
});
test("peak classifier tells motor noise from frame resonance", () => {
    const spec = { freqs: new Float64Array(0), amp: new Float64Array(0) };
    const bin = (throttle, freq) => ({ throttle, windows: 10, spec, peak: { freq, amp: 1, prominence: 10 } });
    assert.equal(classifyPeaks([bin(20, 150), bin(40, 220), bin(60, 300), bin(80, 380)]).kind, "motor");
    assert.equal(classifyPeaks([bin(20, 410), bin(40, 400), bin(60, 405), bin(80, 412)]).kind, "fixed");
});
