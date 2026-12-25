// Renders docs/demo.svg from a real analysis of the sample log, for the README.
// Usage: node scripts/demo-svg.js [log] > docs/demo.svg
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { analyze } from "../dist/src/core/index.js";

console.debug = () => {};
const path = process.argv[2] ?? fileURLToPath(new URL("../samples/sample-betaflight-4.3.bfl", import.meta.url));
const r = analyze(readFileSync(path)).filter((x) => !x.error).sort((a, b) => b.flight.flyingS - a.flight.flyingS)[0];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const COL = { problem: "#ff6b6b", warn: "#ffb84d", info: "#4dabf7", good: "#51cf66", roll: "#ff6b6b", pitch: "#4dabf7", yaw: "#ffd43b" };
const LABEL = { problem: "PROBLEM", warn: "CHECK", info: "INFO", good: "GOOD" };

const W = 900, H = 470;
const out = [];
out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui,-apple-system,Segoe UI,sans-serif">`);
out.push(`<rect width="${W}" height="${H}" rx="14" fill="#0f1115"/>`);
out.push(`<text x="28" y="44" fill="#e9ecef" font-size="22" font-weight="700">Blackbox Doctor</text>`);
out.push(`<text x="28" y="68" fill="#9aa4b2" font-size="13">${esc(r.flight.firmware)} · ${r.flight.flyingS}s flying · ${r.flight.sampleRateHz} Hz · analysed in the browser</text>`);
const scol = r.score >= 85 ? COL.good : r.score >= 60 ? COL.warn : COL.problem;
out.push(`<circle cx="${W - 64}" cy="52" r="32" fill="none" stroke="${scol}" stroke-width="5"/>`);
out.push(`<text x="${W - 64}" y="60" fill="#e9ecef" font-size="24" font-weight="700" text-anchor="middle">${r.score}</text>`);

// Findings on the left.
let y = 104;
for (const f of r.findings.slice(0, 5)) {
  out.push(`<rect x="28" y="${y}" width="470" height="62" rx="8" fill="#171a21" stroke="#2b2f36"/>`);
  out.push(`<rect x="28" y="${y}" width="4" height="62" rx="2" fill="${COL[f.severity]}"/>`);
  out.push(`<text x="44" y="${y + 22}" fill="${COL[f.severity]}" font-size="11" font-weight="700">${LABEL[f.severity]}</text>`);
  out.push(`<text x="${44 + LABEL[f.severity].length * 8 + 8}" y="${y + 22}" fill="#e9ecef" font-size="14" font-weight="600">${esc(f.title)}</text>`);
  const words = f.summary.split(" ");
  let lineText = "", lines = [];
  for (const w of words) { if ((lineText + " " + w).length > 64) { lines.push(lineText); lineText = w; } else lineText = lineText ? `${lineText} ${w}` : w; }
  lines.push(lineText);
  out.push(`<text x="44" y="${y + 42}" fill="#9aa4b2" font-size="12">${esc(lines[0])}${lines.length > 1 ? "…" : ""}</text>`);
  y += 70;
}

// Step response on the right.
const cx = 528, cy = 104, cw = 344, ch = 230;
out.push(`<rect x="${cx}" y="${cy}" width="${cw}" height="${ch + 40}" rx="8" fill="#171a21" stroke="#2b2f36"/>`);
out.push(`<text x="${cx + 14}" y="${cy + 22}" fill="#e9ecef" font-size="13" font-weight="600">How the quad follows your sticks</text>`);
const steps = r.charts.step;
const xMax = 300, yMax = Math.max(1.6, ...Object.values(steps).map((s) => Math.max(...s.y)));
const X = (t) => cx + 14 + (t / xMax) * (cw - 28), Y = (v) => cy + ch + 20 - (v / yMax) * (ch - 30);
out.push(`<line x1="${X(0)}" x2="${X(xMax)}" y1="${Y(1)}" y2="${Y(1)}" stroke="#868e96" stroke-dasharray="4 4"/>`);
out.push(`<text x="${X(xMax) - 70}" y="${Y(1) - 6}" fill="#868e96" font-size="11">your stick input</text>`);
for (const axis of ["yaw", "pitch", "roll"]) {
  const s = steps[axis];
  if (!s) continue;
  const pts = s.x.map((t, i) => [t, s.y[i]]).filter(([t]) => t <= xMax).map(([t, v]) => `${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  out.push(`<polyline points="${pts}" fill="none" stroke="${COL[axis]}" stroke-width="2.2"/>`);
}
["roll", "pitch", "yaw"].forEach((a, i) => out.push(`<text x="${cx + 14 + i * 60}" y="${cy + ch + 34}" fill="${COL[a]}" font-size="12">■ ${a}</text>`));
out.push(`<text x="${cx + cw - 14}" y="${cy + ch + 34}" fill="#9aa4b2" font-size="11" text-anchor="end">0-300 ms</text>`);
out.push(`<text x="28" y="${H - 18}" fill="#9aa4b2" font-size="12">Drop a .bbl → plain-language diagnosis with the fix for each problem. Nothing is uploaded.</text>`);
out.push("</svg>");
console.log(out.join("\n"));
