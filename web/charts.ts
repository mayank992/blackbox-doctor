import type { Charts } from "../src/core/index.js";

// Tiny canvas charts, no dependencies. Enough for spectra, step responses and a heatmap.

const COLORS = { roll: "#ef4444", pitch: "#3b82f6", yaw: "#d4a00c", raw: "#9ca3af", grid: "#2b2f36", text: "#9aa4b2", mark: "#adb5bd" };

interface Ctx { ctx: CanvasRenderingContext2D; w: number; h: number; pad: { l: number; r: number; t: number; b: number } }
type Scale = (v: number) => number;

function setup(canvas: HTMLCanvasElement): Ctx | null {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return null; // hidden (e.g. inside a closed <details>): nothing to draw on
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  // Grid and label colours follow the page theme (set by CSS on the canvas).
  const cs = getComputedStyle(canvas);
  COLORS.text = cs.color || COLORS.text;
  COLORS.grid = cs.borderTopColor || COLORS.grid;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.font = "11px system-ui, sans-serif";
  return { ctx, w, h, pad: { l: 40, r: 16, t: 22, b: 30 } };
}

/** Round tick spacing (1, 2, 2.5 or 5 times a power of ten) giving about `target` ticks. */
function niceStep(range: number, target: number): number {
  const raw = range / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
}
const fmt = (v: number) => (Math.abs(v) >= 10 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1));

function axes(c: Ctx, xMax: number, yMax: number, xUnit: string, yLabel: string): { X: Scale; Y: Scale } {
  const { ctx, w, h, pad } = c;
  const X: Scale = (x) => pad.l + (x / xMax) * (w - pad.l - pad.r);
  const Y: Scale = (y) => h - pad.b - (y / yMax) * (h - pad.t - pad.b);
  ctx.strokeStyle = COLORS.grid; ctx.fillStyle = COLORS.text; ctx.lineWidth = 1;
  const xs = niceStep(xMax, Math.max(2, Math.floor((w - pad.l - pad.r) / 70)));
  for (let v = 0; v <= xMax + 1e-9; v += xs) {
    ctx.beginPath(); ctx.moveTo(X(v), pad.t); ctx.lineTo(X(v), h - pad.b); ctx.stroke();
    const label = fmt(v), lw = ctx.measureText(label).width;
    ctx.fillText(label, Math.min(w - lw - 2, X(v) - lw / 2), h - pad.b + 14);
  }
  const ys = niceStep(yMax, 4);
  for (let v = 0; v <= yMax + 1e-9; v += ys) {
    ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(w - pad.r, Y(v)); ctx.stroke();
    const label = fmt(v);
    ctx.fillText(label, pad.l - 6 - ctx.measureText(label).width, Y(v) + 4);
  }
  ctx.fillText(xUnit, w - pad.r - ctx.measureText(xUnit).width, h - 2);
  if (yLabel) ctx.fillText(yLabel, pad.l, 13);
  return { X, Y };
}

/** Draw a line, clipped to the plot area so nothing spills over the labels. */
function line(c: Ctx, xs: number[], ys: number[], X: Scale, Y: Scale, color: string, width = 1.5, dash: number[] = []): void {
  const { ctx, w, h, pad } = c;
  ctx.save();
  ctx.beginPath(); ctx.rect(pad.l, pad.t, w - pad.l - pad.r, h - pad.t - pad.b); ctx.clip();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
  ctx.beginPath();
  xs.forEach((x, i) => (i ? ctx.lineTo(X(x), Y(ys[i])) : ctx.moveTo(X(x), Y(ys[i]))));
  ctx.stroke();
  ctx.restore();
}

export function spectrumChart(canvas: HTMLCanvasElement, spec: NonNullable<Charts["spectrum"]>, filters: Charts["filters"]): void {
  const c = setup(canvas);
  if (!c) return;
  // Below about 20 Hz the spectrum is just stick movement, which would dwarf the noise.
  const keep = spec.freqs.map((f, i) => (f >= 20 ? i : -1)).filter((i) => i >= 0);
  if (!keep.length) return;
  const pick = (s: number[]) => keep.map((i) => s[i]);
  const freqs = pick(spec.freqs);
  const series = [spec.roll, spec.pitch, spec.yaw, spec.rollPitchRaw].filter((s): s is number[] => Boolean(s)).map(pick);
  const xMax = freqs[freqs.length - 1];
  const yMax = Math.max(...series.flat()) * 1.1 || 1;
  const { X, Y } = axes(c, xMax, yMax, "Hz", "amplitude (deg/s)");
  if (spec.rollPitchRaw) line(c, freqs, pick(spec.rollPitchRaw), X, Y, COLORS.raw, 1.2);
  line(c, freqs, pick(spec.yaw), X, Y, COLORS.yaw, 1);
  line(c, freqs, pick(spec.pitch), X, Y, COLORS.pitch);
  line(c, freqs, pick(spec.roll), X, Y, COLORS.roll);
  const cutoffs: [string, number | null | undefined][] = [["LPF1", filters?.gyroLpf1], ["LPF2", filters?.gyroLpf2]];
  for (const [label, hz] of cutoffs) {
    if (!hz || hz > xMax) continue;
    line(c, [hz, hz], [0, yMax], X, Y, COLORS.mark, 1, [4, 4]);
    c.ctx.fillStyle = COLORS.mark; c.ctx.fillText(label, X(hz) + 3, c.pad.t + 12);
  }
}

export function stepChart(canvas: HTMLCanvasElement, step: Charts["step"]): void {
  const c = setup(canvas);
  if (!c) return;
  const all = Object.values(step).filter((s): s is NonNullable<typeof s> => Boolean(s));
  if (!all.length) return;
  const xMax = Math.max(...all.map((s) => s.x[s.x.length - 1]));
  const yMax = Math.max(1.6, ...all.map((s) => Math.max(...s.y))) * 1.05;
  const { X, Y } = axes(c, xMax, yMax, "ms", "1 = your stick input");
  line(c, [0, xMax], [1, 1], X, Y, COLORS.mark, 1, [4, 4]);
  for (const axis of ["yaw", "pitch", "roll"] as const) { const s = step[axis]; if (s) line(c, s.x, s.y, X, Y, COLORS[axis], 2); }
}

export function heatmapChart(canvas: HTMLCanvasElement, hm: NonNullable<Charts["heatmap"]>): void {
  const c = setup(canvas);
  if (!c) return;
  const { ctx, w, h, pad } = c;
  const rows = hm.rows;
  const xMax = hm.freqs[hm.freqs.length - 1];
  const logs = rows.flat().filter((v): v is number => v != null && v > 0).map(Math.log10).sort((a, b) => a - b);
  if (!logs.length) return;
  // Colour range from the 5th to the 99th percentile, so one odd bin can't wash the rest out.
  const lo = logs[Math.floor(logs.length * 0.05)], hi = logs[Math.min(logs.length - 1, Math.floor(logs.length * 0.99))];
  const cw = (w - pad.l - pad.r) / hm.freqs.length, rh = (h - pad.t - pad.b) / rows.length;
  rows.forEach((row, r) => {
    if (!row) return;
    row.forEach((v, i) => {
      const t = Math.max(0, Math.min(1, (Math.log10(Math.max(v, 1e-9)) - lo) / (hi - lo || 1)));
      ctx.fillStyle = `hsl(${260 - 230 * t}, 85%, ${18 + 45 * t}%)`;
      ctx.fillRect(pad.l + i * cw, h - pad.b - (r + 1) * rh, cw + 0.5, rh + 0.5);
    });
  });
  ctx.strokeStyle = COLORS.grid; ctx.strokeRect(pad.l, pad.t, w - pad.l - pad.r, h - pad.t - pad.b);
  ctx.fillStyle = COLORS.text;
  const X = (x: number) => pad.l + (x / xMax) * (w - pad.l - pad.r);
  const xs = niceStep(xMax, Math.max(2, Math.floor((w - pad.l - pad.r) / 70)));
  for (let v = 0; v <= xMax + 1e-9; v += xs) {
    const label = fmt(v), lw = ctx.measureText(label).width;
    ctx.fillText(label, Math.min(w - lw - 2, X(v) - lw / 2), h - pad.b + 14);
  }
  for (const p of [0, 50, 100]) {
    const label = `${p}%`;
    ctx.fillText(label, pad.l - 6 - ctx.measureText(label).width, h - pad.b - (p / 100) * (h - pad.t - pad.b) + 4);
  }
  ctx.fillText("Hz", w - pad.r - ctx.measureText("Hz").width, h - 2);
  ctx.fillText("throttle", 4, 13);
}
