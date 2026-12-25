// Turns the raw bytes of a .bbl / .bfl / .txt blackbox file into plain arrays
// that the analyses can work on. Runs the same in Node and in the browser.
import { FlightLogParser } from "../vendor/betaflight/flightlog_parser.js";
import { ArrayDataStream } from "../vendor/betaflight/datastream.js";
import type { LogError, ParsedLog, SysConfig } from "./types.js";

// The vendored parser is untyped JavaScript; this is the small part of it we use.
interface BetaflightParser {
  frameDefs: { I: { name: string[] } };
  sysConfig: SysConfig;
  onFrameReady: ((valid: boolean, frame: number[] | null, frameType: string) => void) | null;
  parseHeader(start: number, end: number): void;
  parseLogData(raw: boolean, start?: number, end?: number): void;
}
const Parser = FlightLogParser as unknown as {
  new (bytes: Uint8Array): BetaflightParser;
  prototype: { FLIGHT_LOG_START_MARKER: number[] };
};
const Stream = ArrayDataStream as unknown as new (bytes: Uint8Array) => {
  pos: number;
  nextOffsetOf(marker: number[]): number;
};

const MARKER = Parser.prototype.FLIGHT_LOG_START_MARKER;

/** Byte offsets where each log in the file begins (a file can hold several flights). */
function findLogOffsets(bytes: Uint8Array): number[] {
  const stream = new Stream(bytes);
  const offsets: number[] = [];
  for (;;) {
    const start = stream.nextOffsetOf(MARKER);
    if (start === -1) break;
    offsets.push(start);
    stream.pos = start + MARKER.length;
  }
  offsets.push(bytes.length);
  return offsets;
}

/** Parse one log of a blackbox file. */
function parseOne(bytes: Uint8Array, start: number, end: number): Omit<ParsedLog, "index"> {
  const parser = new Parser(bytes);
  parser.parseHeader(start, end);
  const names = parser.frameDefs.I.name;
  const timeIndex = names.indexOf("time");

  // Collect into growable plain arrays first, then pack into typed arrays.
  const cols: number[][] = names.map(() => []);
  const events: Record<string, unknown>[] = [];
  let lastTime = -Infinity;
  parser.onFrameReady = (valid, frame, frameType) => {
    if (!valid || !frame) return;
    if (frameType === "I" || frameType === "P") {
      const t = frame[timeIndex];
      if (t <= lastTime) return; // drop duplicates / time going backwards after corruption
      lastTime = t;
      for (let i = 0; i < names.length; i++) cols[i].push(frame[i]);
    } else if (frameType === "E") {
      events.push({ ...(frame as unknown as Record<string, unknown>) });
    }
  };
  // Continue from where the header ended (parseHeader leaves the stream there and
  // bounds it to this log); passing offsets would re-read the header as frames.
  parser.parseLogData(false);

  const fields: Record<string, Float64Array> = {};
  names.forEach((n, i) => (fields[n] = Float64Array.from(cols[i])));
  const time = fields.time ?? new Float64Array(0); // microseconds
  const frameCount = time.length;
  const durationUs = frameCount > 1 ? time[frameCount - 1] - time[0] : 0;
  const sampleRate = durationUs > 0 ? ((frameCount - 1) * 1e6) / durationUs : 0;

  // sysConfig is created with Object.create(defaults); flatten so it's easy to inspect/serialise.
  const sysConfig: SysConfig = {};
  for (const k in parser.sysConfig) sysConfig[k] = parser.sysConfig[k];

  return { sysConfig, fields, time, sampleRate, frameCount, events };
}

/** Parse every log in a blackbox file. */
export function loadBlackbox(data: ArrayBuffer | Uint8Array): (ParsedLog | LogError)[] {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const offsets = findLogOffsets(bytes);
  const logs: (ParsedLog | LogError)[] = [];
  for (let i = 0; i < offsets.length - 1; i++) {
    try {
      logs.push({ index: i, ...parseOne(bytes, offsets[i], offsets[i + 1]) });
    } catch (err) {
      logs.push({ index: i, error: String((err as Error)?.message ?? err) });
    }
  }
  return logs;
}
