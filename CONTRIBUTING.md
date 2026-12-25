# Contributing

Thanks for helping pilots fix their quads.

## Share a log (most useful)

Open an issue titled after the problem, for example "Bent prop on rear left, 5 inch, BF 4.5", and attach:

- the `.bbl` / `.bfl` file (zip it if GitHub refuses the extension),
- what was physically wrong, or what you changed between two logs,
- frame size, motors, props, battery cell count.

Logs where you know the answer let us check the doctor's verdict and tune its thresholds.
Only share logs you're happy to make public.

## Code

- No build step and no runtime dependencies: plain ES modules that run in Node 18+ and browsers.
- `src/core/measure.js` turns a flight into numbers; `src/core/diagnose.js` turns numbers into findings.
  Keep that split: measurements stay neutral, judgement lives in the rules.
- New thresholds go in `THRESHOLDS` with a comment saying what the number means.
- Findings speak to the pilot: plain words, the likely cause, and one concrete next step.
  Prefer slider moves pilots know from the Betaflight app over raw CLI, and only give CLI you're sure of.
- Run `npm test` before opening a pull request, and add a test for new checks.
- Don't edit files in `src/vendor/betaflight/` except to update them from upstream (see its README).
