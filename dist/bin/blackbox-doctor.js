#!/usr/bin/env node
// Command line: blackbox-doctor <log.bbl> [--json] [--flight N]
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { analyze, VERSION, isError } from "../src/core/index.js";
const args = process.argv.slice(2);
const json = args.includes("--json");
const fi = args.indexOf("--flight");
const only = fi >= 0 ? Number(args[fi + 1]) : null;
const files = args.filter((a, i) => !a.startsWith("--") && (fi < 0 || i !== fi + 1));
if (!files.length || args.includes("--help")) {
    console.log(`blackbox-doctor ${VERSION}
Explains a Betaflight blackbox log in plain words.

Usage: blackbox-doctor <log.bbl|.bfl|.txt> [--json] [--flight N]
  --json       print the full report as JSON (for scripts and AI tools)
  --flight N   only the Nth flight in the file (starting at 1)`);
    process.exit(files.length ? 0 : 1);
}
if (!args.includes("--verbose"))
    console.debug = () => { };
const color = process.stdout.isTTY && !json;
const c = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const ICON = { problem: c("31", "✖ problem"), warn: c("33", "▲ check  "), info: c("36", "ℹ info   "), good: c("32", "✔ good   ") };
const all = [];
for (const file of files) {
    let reports = analyze(readFileSync(file));
    if (only)
        reports = reports.filter((r) => r.index === only - 1);
    all.push({ file: basename(file), reports });
}
if (json) {
    console.log(JSON.stringify(all.length === 1 ? all[0] : all, null, 2));
}
else {
    for (const { file, reports } of all) {
        for (const r of reports) {
            console.log(c("1", `\n${file} · flight ${r.index + 1}`));
            if (isError(r)) {
                console.log(`  Couldn't read this flight: ${r.error}`);
                continue;
            }
            const fl = r.flight;
            console.log(c("2", `  ${fl.firmware}${fl.craft ? ` · ${fl.craft}` : ""} · ${fl.flyingS}s flying · logged at ${fl.sampleRateHz} Hz`));
            console.log(`  Health score: ${c("1", r.score)}/100\n`);
            for (const f of r.findings) {
                console.log(`  ${ICON[f.severity]}  ${c("1", f.title)}`);
                console.log(`             ${f.summary}`);
                if (f.why)
                    console.log(c("2", `             Why: ${f.why}`));
                for (const step of f.fix)
                    console.log(`             → ${step}`);
                if (f.cli.length)
                    console.log(c("2", `             CLI: ${f.cli.join(" ; ")}`));
                console.log("");
            }
        }
    }
    console.log(c("2", "Suggestions are starting points. Change one thing at a time, and check motor temperature after each change."));
}
