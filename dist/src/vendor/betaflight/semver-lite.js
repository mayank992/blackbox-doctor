// Minimal stand-in for the `semver` package: the vendored parser only needs
// gte / lt / lte / gt on firmware versions like "4.5.1" or "2025.12.0".
function parts(v) {
  const m = String(v ?? "0.0.0").match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : [0, 0, 0];
}
function cmp(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
const semver = {
  gte: (a, b) => cmp(a, b) >= 0,
  gt: (a, b) => cmp(a, b) > 0,
  lte: (a, b) => cmp(a, b) <= 0,
  lt: (a, b) => cmp(a, b) < 0,
  compare: cmp,
};
export default semver;
