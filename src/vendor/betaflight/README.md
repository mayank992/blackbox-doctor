# Vendored Betaflight parser

These files come from [betaflight/blackbox-log-viewer](https://github.com/betaflight/blackbox-log-viewer)
(GPL-3.0), unchanged except for:

- import paths now end in `.js` so they load as plain ES modules in browsers and Node;
- `semver` is replaced by `semver-lite.js` (only `gte`/`lt`/`lte`/`gt` are used);
- `flightlog_fields_presenter` is replaced by `presenter-shim.js` (display-only code).
- two `console.log` calls about unknown headers are now `console.debug`, so CLI output stays clean.

Using Betaflight's own parser means Blackbox Doctor reads every log the official
Blackbox Viewer reads, including 2025.12 and 2026.x firmware. To update, copy the
same files from upstream and re-apply the three changes above.
