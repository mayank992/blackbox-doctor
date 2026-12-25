import { analyze, VERSION, isError } from "../src/core/index.js";
import type { Finding, Report, ReportOrError } from "../src/core/index.js";
import { spectrumChart, stepChart, heatmapChart } from "./charts.js";

console.debug = () => {};
const $ = <T extends HTMLElement = HTMLElement>(s: string): T => document.querySelector<T>(s)!;
const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"]/g, (ch) => ESC[ch]);
const SHORT_FLIGHT_S = 10;
// Findings about how the log was recorded, not about the quad: shown as tips.
const LOG_SETUP = new Set(["log-rate", "no-raw-gyro", "short-log", "step-data"]);
const isFix = (f: Finding): boolean => (f.severity === "problem" || f.severity === "warn") && !LOG_SETUP.has(f.id);

let reports: ReportOrError[] = [], current = 0, showShort = false;
const okReports = (): Report[] => reports.filter((r): r is Report => !isError(r));

$("#version").textContent = `Blackbox Doctor v${VERSION}`;

type View = "start" | "loading" | "error" | "report";
function show(view: View): void {
  for (const id of ["start", "loading", "error", "report"]) $(`#${id}`).hidden = id !== view;
  $("#again").hidden = view === "start" || view === "loading";
  window.scrollTo({ top: 0 });
}

const verdict = (s: number): ["good" | "mid" | "bad", string] => (s >= 85 ? ["good", "In good shape"] : s >= 60 ? ["mid", "A few things to look at"] : ["bad", "Needs attention"]);
const usable = (): Report[] => okReports().filter((r) => r.flight.flyingS >= SHORT_FLIGHT_S);

async function run(name: string, getBytes: () => Promise<ArrayBuffer>): Promise<void> {
  show("loading");
  $("#loading-text").textContent = `Reading ${name}…`;
  await new Promise((r) => setTimeout(r, 40)); // let the spinner paint before the heavy work
  try {
    const bytes = await getBytes();
    $("#loading-text").textContent = "Checking each flight…";
    await new Promise((r) => setTimeout(r, 20));
    reports = analyze(bytes);
    const ok = okReports();
    const first = reports[0];
    if (!ok.length) throw new Error((first && isError(first) && first.error) || "There are no flights in it. Is it a Betaflight blackbox log?");
    const pool = usable().length ? usable() : ok;
    // Start on the longest real flight: it has the most to say.
    current = pool.reduce((a, b) => (b.flight.flyingS > a.flight.flyingS ? b : a)).index;
    showShort = false;
    show("report");
    render();
  } catch (err) {
    $("#error-text").textContent = String((err as Error)?.message || err);
    show("error");
  }
}

/** Issues that keep coming back across the flights in one file. */
function overview(): string {
  const flights = usable();
  if (flights.length < 2) return "";
  const seen = new Map<string, { title: string; flights: number[] }>();
  for (const r of flights) {
    for (const f of r.findings) {
      if (!isFix(f)) continue;
      // Drop the per-flight numbers so the same problem reads the same across flights.
      const e = seen.get(f.id) ?? { title: f.title.replace(/ \d+(\.\d+)?%/g, ""), flights: [] };
      e.flights.push(r.index + 1);
      seen.set(f.id, e);
    }
  }
  const recurring = [...seen.values()].filter((e) => e.flights.length >= 2).sort((a, b) => b.flights.length - a.flights.length);
  const body = recurring.length
    ? `<ul>${recurring.map((e) => `<li><b>${esc(e.title)}</b>: ${e.flights.length} of ${flights.length} flights (${e.flights.map((n) => `#${n}`).join(", ")})</li>`).join("")}</ul>`
    : "<p>No problem shows up in more than one flight, so nothing points to a lasting fault.</p>";
  return `<div class="overview"><h2>Across your ${flights.length} flights</h2>${body}</div>`;
}

function card(f: Finding): string {
  const details = f.why || Object.keys(f.evidence || {}).length;
  return `<article class="finding ${f.severity}">
    <h3><span class="dot" aria-hidden="true"></span>${esc(f.title)}</h3>
    <p>${esc(f.summary)}</p>
    ${f.fix.length ? `<p class="try">What to try</p><ol>${f.fix.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
    ${f.cli.length ? `<div class="cli"><pre>${esc(f.cli.join("\n"))}</pre><button class="ghost small" data-copy="${esc(f.cli.join("\n"))}">Copy</button></div>` : ""}
    ${details ? `<details class="more"><summary>Why, and the numbers</summary>${f.why ? `<p>${esc(f.why)}</p>` : ""}<pre class="nums">${esc(JSON.stringify(f.evidence, (k, v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v), 1))}</pre></details>` : ""}
  </article>`;
}

function renderFlights(): void {
  if (reports.length < 2) { $("#flights").innerHTML = ""; return; }
  const short = okReports().filter((r) => r.flight.flyingS < SHORT_FLIGHT_S && r.index !== current);
  const list = okReports().filter((r) => (showShort || r.flight.flyingS >= SHORT_FLIGHT_S || r.index === current));
  $("#flights").innerHTML = `<p class="hint">This log has ${reports.length} flights. Pick one:</p><div class="chips">${list.map((r) => {
    const [cls] = verdict(r.score);
    return `<button class="chip ${r.index === current ? "on" : ""}" data-i="${r.index}" aria-pressed="${r.index === current}">
      <span class="dot ${cls}"></span>Flight ${r.index + 1}<small>${Math.round(r.flight.flyingS)} s · ${r.score}</small></button>`;
  }).join("")}${!showShort && short.length ? `<button class="chip more-chip" data-short>+${short.length} short</button>` : ""}</div>`;
}

function render(): void {
  const r = reports[current];
  if (!r || isError(r)) return;
  $("#overview").innerHTML = overview();
  renderFlights();
  const fl = r.flight;
  const [cls, word] = verdict(r.score);
  $("#summary").innerHTML = `
    <div class="score ${cls}"><b>${r.score}</b><span>/ 100</span></div>
    <div>
      <p class="verdict ${cls}">${word}</p>
      <h1>${esc(fl.craft || "Your quad")}<span class="which">${reports.length > 1 ? ` · flight ${r.index + 1}` : ""}</span></h1>
      <p class="meta">${esc(fl.firmware)} · ${Math.round(fl.flyingS)} s of flying · logged at ${fl.sampleRateHz} Hz</p>
    </div>`;

  const fix = r.findings.filter(isFix);
  const good = r.findings.filter((f) => f.severity === "good");
  const tips = r.findings.filter((f) => !isFix(f) && f.severity !== "good");
  $("#fix-title").textContent = fix.length ? `What to fix (${fix.length})` : "Nothing to fix";
  $("#fix").innerHTML = fix.length ? fix.map(card).join("") : `<p class="none">No problems found in this flight. Nice.</p>`;
  $("#good-block").hidden = !good.length;
  $("#good").innerHTML = good.map((f) => `<li><b>${esc(f.title)}.</b> ${esc(f.summary)}</li>`).join("");
  $("#tips-block").hidden = !tips.length;
  $("#tips").innerHTML = tips.map(card).join("");

  const ch = r.charts;
  const hasStep = Object.keys(ch.step || {}).length > 0;
  $("#chart-noise").hidden = !ch.spectrum;
  $("#chart-heat").hidden = !ch.heatmap;
  $("#chart-step").hidden = !hasStep;
  $("#evidence").hidden = !ch.spectrum && !hasStep;
  drawCharts();
}

function drawCharts(): void {
  if (!$<HTMLDetailsElement>("#evidence").open) return; // canvases have no size while closed
  const r = reports[current];
  if (!r || isError(r)) return;
  const ch = r.charts;
  requestAnimationFrame(() => {
    if (ch.spectrum) spectrumChart($("#c-spectrum"), ch.spectrum, ch.filters);
    if (ch.heatmap) { heatmapChart($("#c-heat"), ch.heatmap); $("#heat-src").textContent = ch.heatmap.source; }
    if (Object.keys(ch.step || {}).length) stepChart($("#c-step"), ch.step);
  });
}

function markdown(r: Report): string {
  const fl = r.flight;
  const lines = [`**Blackbox Doctor report** · ${fl.craft ? `${fl.craft} · ` : ""}${fl.firmware} · ${Math.round(fl.flyingS)} s · logged at ${fl.sampleRateHz} Hz · score ${r.score}/100`, ""];
  const fix = r.findings.filter(isFix);
  if (fix.length) { lines.push("**To fix:**"); for (const f of fix) lines.push(`- ${f.title}. ${f.summary}`); lines.push(""); }
  const good = r.findings.filter((f) => f.severity === "good");
  if (good.length) { lines.push("**Looks good:** " + good.map((f) => f.title).join("; ")); lines.push(""); }
  lines.push(`_Made with Blackbox Doctor, a free open-source log reader: ${location.origin}${location.pathname}_`);
  return lines.join("\n");
}

async function copy(text: string, btn: HTMLElement, done: string): Promise<void> {
  const label = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = done; }
  catch { btn.textContent = "Couldn't copy"; }
  setTimeout(() => (btn.textContent = label), 2000);
}

// ---- Events ---------------------------------------------------------------
$("#flights").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("[data-short]")) { showShort = true; renderFlights(); return; }
  const b = t.closest<HTMLElement>("button[data-i]");
  if (b) { current = Number(b.dataset.i); render(); $("#summary").scrollIntoView?.({ behavior: "smooth", block: "start" }); }
});
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const c = t.closest<HTMLElement>("[data-copy]");
  if (c) copy(c.dataset.copy ?? "", c, "Copied");
  if (t.closest("[data-restart]")) { $<HTMLInputElement>("#file").value = ""; show("start"); }
});
$("#again").addEventListener("click", () => { $<HTMLInputElement>("#file").value = ""; show("start"); });
$("#share").addEventListener("click", (e) => {
  const r = reports[current];
  if (r && !isError(r)) copy(markdown(r), e.currentTarget as HTMLElement, "Copied, ready to paste");
});
$("#evidence").addEventListener("toggle", drawCharts);

const drop = $("#drop");
const pick = (file: File | undefined | null) => file && run(file.name, () => file.arrayBuffer());
$("#file").addEventListener("change", (e) => pick((e.target as HTMLInputElement).files?.[0]));
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove("over"); pick(e.dataTransfer?.files[0]); });
// Dropping anywhere on the start screen works too.
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => { e.preventDefault(); if (!$("#start").hidden) pick(e.dataTransfer?.files[0]); });
$("#sample").addEventListener("click", () =>
  run("sample flight (Betaflight 4.3, 5 inch)", async () => {
    const res = await fetch("samples/sample-betaflight-4.3.bfl");
    if (!res.ok) throw new Error("The sample log couldn't be loaded.");
    return res.arrayBuffer();
  }));
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => reports.length && drawCharts(), 150); });
