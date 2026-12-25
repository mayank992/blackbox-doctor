import type { Charts } from "../src/core/index.js";

// Tiny canvas charts, no dependencies. Enough for spectra, step responses and a heatmap.

const COLORS = { roll: "#ef4444", pitch: "#3b82f6", yaw: "#d4a00c", raw: "#9ca3af", grid: "#2b2f36", text: "#9aa4b2" };

interface Ctx { ctx: CanvasRenderingContext2D; w: number; h: number; pad: { l: number; r: number; t: number; b: number } }
type Scale = (v: number) => number;

function setup(canvas: HTMLCanvasElement): Ctx {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr; canvas.height = h * dpr;
  // Grid and label colours follow the page theme (set by CSS on the canvas).
  const cs = getComputedStyle(canvas);
  COLORS.text = cs.color || COLORS.text;
  COLORS.grid = cs.borderTopColor || COLORS.grid;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  ctx.font = "11px system-ui, sans-serif";
  return { ctx, w, h, pad: { l: 42, r: 10, t: 10, b: 28 } };
}

function axes(c: Ctx, xMax: number, yMax: number, xLabel: string, yLabel: string, yMin = 0): { X: Scale; Y: Scale } {
  const { ctx, w, h, pad } = c;
  const X: Scale = (x) => pad.l + (x / xMax) * (w - pad.l - pad.r);
  const Y: Scale = (y) => h - pad.b - ((y - yMin) / (yMax - yMin)) * (h - pad.t - pad.b);
  ctx.strokeStyle = COLORS.grid; ctx.fillStyle = COLORS.text; ctx.lineWidth = 1;
  for (let i = 0; i <= 5; i++) {
    const xv = (xMax / 5) * i, yv = yMin + ((yMax - yMin) / 4) * Math.min(i, 4);
    ctx.beginPath(); ctx.moveTo(X(xv), pad.t); ctx.lineTo(X(xv), h - pad.b); ctx.stroke();
    ctx.fillText(String(Math.round(xv)), X(xv) - 8, h - pad.b + 14);
    if (i <= 4) {
      ctx.beginPath(); ctx.moveTo(pad.l, Y(yv)); ctx.lineTo(w - pad.r, Y(yv)); ctx.stroke();
      ctx.fillText(yv >= 10 ? String(Math.round(yv)) : yv.toFixed(1), 4, Y(yv) + 4);
    }
  }
  ctx.fillText(xLabel, w - pad.r - ctx.measureText(xLabel).width, h - 2);
  ctx.save(); ctx.translate(10, pad.t + 40); ctx.restore();
  if (yLabel) ctx.fillText(yLabel, pad.l + 4, pad.t + 10);
  return { X, Y };
}

function line(ctx: CanvasRenderingContext2D, xs: number[], ys: number[], X: Scale, Y: Scale, color: string, width = 1.5, dash: number[] = []): void {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
  ctx.beginPath();
  xs.forEach((x, i) => (i ? ctx.lineTo(X(x), Y(ys[i])) : ctx.moveTo(X(x), Y(ys[i]))));
  ctx.stroke(); ctx.setLineDash([]);
}

export function spectrumChart(canvas: HTMLCanvasElement, spec: NonNullable<Charts["spectrum"]>, filters: Charts["filters"]): void {
  const c = setup(canvas);
  const xMax = spec.freqs[spec.freqs.length - 1];
  const series = [spec.roll, spec.pitch, spec.yaw, spec.rollPitchRaw].filter((s): s is number[] => Boolean(s));
  const yMax = Math.max(...series.flatMap((s) => s.filter((_, i) => spec.freqs[i] > 20))) * 1.1 || 1;
  const { X, Y } = axes(c, xMax, yMax, "Hz", "amplitude (deg/s)");
  if (spec.rollPitchRaw) line(c.ctx, spec.freqs, spec.rollPitchRaw, X, (v) => Y(Math.min(v, yMax)), COLORS.raw, 1.2);
  line(c.ctx, spec.freqs, spec.yaw, X, (v) => Y(Math.min(v, yMax)), COLORS.yaw, 1);
  line(c.ctx, spec.freqs, spec.pitch, X, (v) => Y(Math.min(v, yMax)), COLORS.pitch);
  line(c.ctx, spec.freqs, spec.roll, X, (v) => Y(Math.min(v, yMax)), COLORS.roll);
  const cutoffs: [string, number | null | undefined][] = [["LPF1", filters?.gyroLpf1], ["LPF2", filters?.gyroLpf2]];
  for (const [label, hz] of cutoffs) {
    if (!hz || hz > xMax) continue;
    line(c.ctx, [hz, hz], [0, yMax], X, Y, "#adb5bd", 1, [4, 4]);
    c.ctx.fillStyle = "#adb5bd"; c.ctx.fillText(label, X(hz) + 3, c.pad.t + 22);
  }
}

export function stepChart(canvas: HTMLCanvasElement, step: Charts["step"]): void {
  const c = setup(canvas);
  const all = Object.values(step).filter((s): s is NonNullable<typeof s> => Boolean(s));
  if (!all.length) return;
  const xMax = Math.max(...all.map((s) => s.x[s.x.length - 1]));
  const yMax = Math.max(1.6, ...all.map((s) => Math.max(...s.y))) ;
  const { X, Y } = axes(c, xMax, yMax, "ms", "response (1 = your stick input)");
  line(c.ctx, [0, xMax], [1, 1], X, Y, "#adb5bd", 1, [4, 4]);
  for (const axis of ["yaw", "pitch", "roll"] as const) { const s = step[axis]; if (s) line(c.ctx, s.x, s.y, X, Y, COLORS[axis], 2); }
}

export function heatmapChart(canvas: HTMLCanvasElement, hm: NonNullable<Charts["heatmap"]>): void {
  const c = setup(canvas);
  const { ctx, w, h, pad } = c;
  const rows = hm.rows;
  const xMax = hm.freqs[hm.freqs.length - 1];
  const vals = rows.flat().filter((v): v is number => v != null && v > 0);
  if (!vals.length) return;
  const lo = Math.log10(Math.min(...vals)), hi = Math.log10(Math.max(...vals));
  const cw = (w - pad.l - pad.r) / hm.freqs.length, rh = (h - pad.t - pad.b) / rows.length;
  rows.forEach((row, r) => {
    if (!row) return;
    row.forEach((v, i) => {
      const t = Math.max(0, Math.min(1, (Math.log10(Math.max(v, 1e-9)) - lo) / (hi - lo || 1)));
      ctx.fillStyle = `hsl(${260 - 230 * t}, 85%, ${12 + 50 * t}%)`;
      ctx.fillRect(pad.l + i * cw, h - pad.b - (r + 1) * rh, cw + 0.5, rh + 0.5);
    });
  });
  ctx.fillStyle = COLORS.text;
  for (let i = 0; i <= 5; i++) ctx.fillText(String(Math.round((xMax / 5) * i)), pad.l + ((w - pad.l - pad.r) / 5) * i - 8, h - pad.b + 14);
  for (const p of [0, 50, 100]) ctx.fillText(`${p}%`, 6, h - pad.b - (p / 100) * (h - pad.t - pad.b) + 4);
  ctx.fillText("Hz", w - pad.r - 14, h - 2);
  ctx.fillText("throttle", 4, pad.t + 8);
}
