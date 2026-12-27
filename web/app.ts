import { analyze, VERSION, isError } from "../src/core/index.js";
import type { Finding, Report, ReportOrError } from "../src/core/index.js";
import { spectrumChart, stepChart, heatmapChart } from "./charts.js";

console.debug = () => {};
const $ = <T extends HTMLElement = HTMLElement>(s: string): T => document.querySelector<T>(s)!;
const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"]/g, (ch) => ESC[ch]);

const SHORT_FLIGHT_S = 10;
const TOP_FIXES = 3;
// Findings about how the log was recorded, not about the quad.
const LOG_SETUP = new Set(["log-rate", "no-raw-gyro", "short-log", "step-data"]);
const isFix = (f: Finding): boolean => (f.severity === "problem" || f.severity === "warn") && !LOG_SETUP.has(f.id);

let reports: ReportOrError[] = [];
let current = 0;
const okReports = (): Report[] => reports.filter((r): r is Report => !isError(r));
const usable = (): Report[] => okReports().filter((r) => r.flight.flyingS >= SHORT_FLIGHT_S);

$("#version").textContent = `v${VERSION}`;

type View = "start" | "loading" | "error" | "report";
function show(view: View): void {
  for (const id of ["start", "loading", "error", "report"]) $(`#${id}`).hidden = id !== view;
  window.scrollTo?.({ top: 0 });
}

const SEV_LABEL: Record<Finding["severity"], string> = { problem: "Problem", warn: "Check", good: "Good", info: "Tip" };
const sev = (f: Pick<Finding, "severity">): string => `<span class="sev ${f.severity}">${SEV_LABEL[f.severity]}</span>`;

const verdict = (s: number): string => (s >= 85 ? "In good shape" : s >= 60 ? "A few things to fix" : "Needs attention");

async function run(name: string, getBytes: () => Promise<ArrayBuffer>): Promise<void> {
  show("loading");
  $("#loading-text").textContent = `Reading ${name}…`;
  await new Promise((r) => setTimeout(r, 40)); // let the spinner paint first
  try {
    reports = analyze(await getBytes());
    const ok = okReports();
    const first = reports[0];
    if (!ok.length) throw new Error((first && isError(first) && first.error) || "No flights found in it.");
    const pool = usable().length ? usable() : ok;
    current = pool.reduce((a, b) => (b.flight.flyingS > a.flight.flyingS ? b : a)).index; // longest flight
    $<HTMLDetailsElement>("#more").open = false;
    show("report");
    render();
  } catch (err) {
    const msg = String((err as Error)?.message || err);
    // The parser's own wording is technical; say what it means for the pilot.
    $("#error-text").textContent = /header|definitions|corrupt/i.test(msg)
      ? "The file looks cut off or damaged, so the start of the log can't be read."
      : msg;
    show("error");
  }
}

/** Problems seen in two or more flights of the file: they point to a real fault. */
function recurring(): { id: string; title: string; fix: string; n: number }[] {
  const list = usable();
  if (list.length < 2) return [];
  const seen = new Map<string, { id: string; title: string; fix: string; n: number }>();
  for (const r of list) for (const f of r.findings.filter(isFix)) {
    const e = seen.get(f.id) ?? { id: f.id, title: f.title.replace(/ \d+(\.\d+)?%/g, ""), fix: f.fix[0] ?? f.summary, n: 0 };
    e.n++;
    seen.set(f.id, e);
  }
  return [...seen.values()].filter((e) => e.n >= 2).sort((a, b) => b.n - a.n);
}

function render(): void {
  const r = reports[current];
  if (!r || isError(r)) return;
  const fl = r.flight;
  const fixes = r.findings.filter(isFix);

  $("#summary").innerHTML = `
    <div class="score">${r.score}<small> / 100</small></div>
    <p class="verdict">${fl.flyingS < SHORT_FLIGHT_S ? "Too short to judge well" : verdict(r.score)}</p>
    <p class="small">${esc(fl.craft || "Your quad")}${reports.length > 1 ? `, flight ${r.index + 1}` : ""} · ${Math.round(fl.flyingS)} s of flying</p>`;

  // Score and fixes both describe the selected flight.
  const top = fixes.slice(0, TOP_FIXES);
  $("#fix").innerHTML = top.length
    ? top.map((f) => `<li><b>${sev(f)}${esc(f.title)}</b><p>${esc(f.fix[0] ?? f.summary)}</p></li>`).join("")
      + (fixes.length > TOP_FIXES ? `<li class="ok">${fixes.length - TOP_FIXES} more under More details.</li>` : "")
    : `<li class="ok">${sev({ severity: "good" } as Finding)}Nothing to fix in this flight.</li>`;
  $("#fix").style.listStyle = top.length ? "" : "none";

  // Problems that repeat in other flights get their own line, clearly labelled as such.
  const n = usable().length;
  const others = recurring().filter((e) => !fixes.some((f) => f.id === e.id));
  $("#across").innerHTML = others.length
    ? `Across your ${n} flights: ${others.map((e) => `${esc(e.title)} in ${e.n} of them`).join("; ")}. Pick a flight above to see it.`
    : "";

  renderFlights();
  renderDetails(r, fixes);
  const ch = r.charts;
  $("#chart-step").hidden = !Object.keys(ch.step).length;
  $("#chart-noise").hidden = !ch.spectrum;
  $("#chart-heat").hidden = !ch.heatmap;
  drawQuick();
  drawCharts();
}

function renderFlights(): void {
  const list = usable();
  if (reports.length < 2 || list.length < 2) { $("#flights").innerHTML = ""; return; }
  $("#flights").innerHTML = `
    <p class="small">This log has ${list.length} flights${reports.length > list.length ? ` (plus ${reports.length - list.length} very short ones)` : ""}. Showing flight ${current + 1}.</p>
    <div class="chips">${list.map((r) => `<button class="chip ${r.index === current ? "on" : ""}" data-i="${r.index}" aria-pressed="${r.index === current}">Flight ${r.index + 1} · ${r.score}</button>`).join("")}</div>`;
}

function renderDetails(r: Report, fixes: Finding[]): void {
  const item = (f: Finding, tag = "") => `<div class="item">
    <h3>${sev(f)}${esc(f.title)}${tag ? `<span class="tag">${tag}</span>` : ""}</h3>
    <p>${esc(f.summary)}${f.why ? ` ${esc(f.why)}` : ""}</p>
    ${f.fix.length ? `<ol>${f.fix.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
    ${f.cli.length ? `<pre>${esc(f.cli.join("\n"))}</pre>` : ""}
  </div>`;
  const good = r.findings.filter((f) => f.severity === "good");
  const tips = r.findings.filter((f) => !isFix(f) && f.severity !== "good");
  $("#details").innerHTML =
    fixes.map((f) => item(f)).join("") +
    good.map((f) => item(f)).join("") +
    tips.map((f) => item(f, "logging tip")).join("") +
    `<p class="small">${esc(r.flight.firmware)} · logged at ${r.flight.sampleRateHz} Hz</p>`;
}

/** One small chart next to the fixes: the step response if there's enough stick movement, else vibration. */
function drawQuick(): void {
  const r = reports[current];
  if (!r || isError(r)) return;
  const ch = r.charts;
  const hasStep = Object.keys(ch.step).length > 0;
  $("#quick").hidden = !hasStep && !ch.spectrum;
  $("#quick-cap").textContent = hasStep
    ? "How the quad follows your sticks. Good: rises fast and sits on the dashed line."
    : "Vibration after filtering. Good: low and flat.";
  requestAnimationFrame(() => {
    if (hasStep) stepChart($("#c-quick"), ch.step);
    else if (ch.spectrum) spectrumChart($("#c-quick"), ch.spectrum, ch.filters);
  });
}

function drawCharts(): void {
  if (!$<HTMLDetailsElement>("#more").open) return; // canvases have no size while closed
  const r = reports[current];
  if (!r || isError(r)) return;
  const ch = r.charts;
  requestAnimationFrame(() => {
    if (Object.keys(ch.step).length) stepChart($("#c-step"), ch.step);
    if (ch.spectrum) spectrumChart($("#c-spectrum"), ch.spectrum, ch.filters);
    if (ch.heatmap) { heatmapChart($("#c-heat"), ch.heatmap); $("#heat-src").textContent = ch.heatmap.source; }
  });
}

function markdown(r: Report): string {
  const fl = r.flight;
  const fixes = r.findings.filter(isFix);
  return [
    `**Blackbox Doctor** · ${fl.craft ? `${fl.craft} · ` : ""}${fl.firmware} · score ${r.score}/100`,
    ...(fixes.length ? fixes.map((f) => `- ${SEV_LABEL[f.severity]}: ${f.title}. ${f.summary}`) : ["- Nothing to fix."]),
    "",
    `_Free log reader: ${location.origin}${location.pathname}_`,
  ].join("\n");
}

// ---- Events ---------------------------------------------------------------
$("#flights").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("button[data-i]");
  if (b) { current = Number(b.dataset.i); render(); }
});
document.addEventListener("click", (e) => {
  if ((e.target as HTMLElement).closest("[data-restart]")) { $<HTMLInputElement>("#file").value = ""; show("start"); }
});
$("#share").addEventListener("click", async (e) => {
  const r = reports[current];
  const btn = e.currentTarget as HTMLElement;
  if (!r || isError(r)) return;
  try { await navigator.clipboard.writeText(markdown(r)); btn.textContent = "Copied"; }
  catch { btn.textContent = "Couldn't copy"; }
  setTimeout(() => (btn.textContent = "Copy this report"), 2000);
});
$("#more").addEventListener("toggle", drawCharts);

const drop = $("#drop");
const pick = (file: File | undefined | null) => file && run(file.name, () => file.arrayBuffer());
$("#file").addEventListener("change", (e) => pick((e.target as HTMLInputElement).files?.[0]));
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  if (!$("#start").hidden) pick(e.dataTransfer?.files[0]);
});
$("#sample").addEventListener("click", () =>
  run("a sample flight", async () => {
    const res = await fetch("samples/sample-betaflight-4.3.bfl");
    if (!res.ok) throw new Error("The sample log couldn't be loaded.");
    return res.arrayBuffer();
  }));
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { drawQuick(); drawCharts(); }, 150); });
