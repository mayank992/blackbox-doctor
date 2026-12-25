# Blackbox Doctor

**Drop in a Betaflight blackbox log. Get told what's wrong with your quad, in plain words, and what to change.**

<!-- TODO before launch: replace with a 10-second GIF of dragging a log in and the report appearing -->
![Blackbox Doctor report for a real Betaflight 4.3 flight](docs/demo.svg)

Blackbox logs hold everything you need to fix a quad that's noisy, bouncy or running hot motors.
The hard part is reading them. Blackbox Explorer and PIDtoolbox draw great graphs, but you still
have to know what a "noisy spectrum" or "step response overshoot" means and what to do about it.

Blackbox Doctor reads the log for you and answers three questions:

1. **What's wrong?** Each problem is a finding in plain words, with how bad it is.
2. **Why?** The likely cause, so you learn as you fix.
3. **What do I change?** One concrete step at a time: a slider to move, a part to check, or a CLI line to paste.

It runs entirely in your browser. Your log is never uploaded.

**[Try it in your browser →](https://mayank992.github.io/blackbox-doctor/)** · No log handy? There's a sample flight on the page.

## What it checks

| Check | What you'd notice | How it's measured |
| --- | --- | --- |
| **Overshoot / bounce** | Wobble at the end of flips and rolls | Step response by deconvolution of setpoint → gyro, the method PID-Analyzer and PIDtoolbox use |
| **Slow response** | Floaty, vague sticks | Time to reach half a stick move |
| **Noise after filters** | Hot motors, grainy video | Gyro spectrum above 100 Hz |
| **Noise before filters** | Needs heavy filtering, soft feel | Unfiltered gyro (when logged) |
| **Frame resonance vs motor noise** | A buzz that won't filter out | Throttle-by-frequency map: peaks that move with throttle are motors, peaks that stay put are the frame |
| **RPM filter off** | Motor noise everywhere | Log headers |
| **Prop wash** | Shaking after throttle chops and dives | Tracking error after each chop vs normal flight |
| **Motors maxed out** | Loses its line, desyncs | Time with a motor at 100 %, and whether it was just punch-outs |
| **Motor imbalance** | Drifts, one hot motor | Average output per motor in steady flight |
| **Shaky motor commands** | Hot motors | High-frequency wobble in motor outputs |
| **Battery sag** | Short flights, puffed packs | Lowest voltage per cell under load |
| **Log setup** | Missing answers | Logging rate, unfiltered gyro, flight length |

Every finding includes the numbers behind it, and every threshold lives in one place
([`src/core/diagnose.ts`](src/core/diagnose.ts)) so you can see exactly why it said what it said.

## Getting a good log

1. Betaflight app → **Blackbox** tab: logging rate **1.6 kHz or 2 kHz**.
2. Set **debug mode to `GYRO_SCALED`** so the doctor can see noise before your filters (`set debug_mode = GYRO_SCALED`).
3. Fly one full pack with a mix of cruising, flips and rolls, punch-outs and throttle chops.
4. Download the log from the flight controller or SD card and drop it on the page.

## Command line and scripting

```bash
node dist/bin/blackbox-doctor.js LOG00001.BFL          # readable report
node dist/bin/blackbox-doctor.js LOG00001.BFL --json   # full report as JSON, for scripts, bots or AI assistants
```

(Once it's on npm this becomes `npx blackbox-doctor LOG00001.BFL`.)

Or use it as a library (Node 18+ or any modern browser, no runtime dependencies, TypeScript types included):

```js
import { analyze } from "blackbox-doctor";
const [report] = analyze(await file.arrayBuffer());
console.log(report.score, report.findings.map((f) => f.title));
```

## How it works

- **Parsing** uses [Betaflight's own blackbox parser](src/vendor/betaflight/), vendored from
  the official viewer, so it reads every log the official Blackbox Viewer reads, including 2025.12
  and 2026.x firmware. INAV, EmuFlight and Rotorflight logs mostly load too; the advice is written for Betaflight.
- **Analysis** is TypeScript in [`src/core/`](src/core/): FFT spectra, Wiener-style
  deconvolution for the step response, and a set of readable rules. No runtime dependencies.
- **The web page** is static HTML ([`index.html`](index.html), [`web/`](web/)). The compiled JavaScript is committed in `dist/`,
  so GitHub Pages serves it straight from the repo with no build step.

Run it locally:

```bash
git clone https://github.com/mayank992/blackbox-doctor && cd blackbox-doctor
npm install       # TypeScript, for development only
npm run build     # compiles src/ and web/ into dist/
npm run serve     # http://localhost:8080
npm test
```

## Honest limits

- The thresholds are starting points tuned on a handful of public logs. They will get better with
  more real logs, which is the best way to help (see below).
- It can't tell you the "right" PIDs. It tells you what's wrong and which direction to move, one change at a time.
- Below about 1 kHz logging it can't see most motor noise, and it will tell you so.
- Always check motor temperature after a change. If a motor is too hot to touch, stop and fix that first.

## Contributing

The most valuable contribution is **a log with a known problem**: a bent prop, a loose arm, a tune you know bounces.
Open an issue with the log attached and what was wrong, and it becomes a test case. Code, wording fixes and
translations are very welcome too: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits and license

GPL-3.0-or-later. The log parser comes from [betaflight/blackbox-log-viewer](https://github.com/betaflight/blackbox-log-viewer)
(GPL-3.0). The step response method follows [PID-Analyzer](https://github.com/Plasmatree/PID-Analyzer) and
[PIDtoolbox](https://github.com/bw1129/PIDtoolbox). The sample log comes from
[gimbal-ghost](https://github.com/gimbal-ghost/gimbal-ghost)'s test data.
