// Turns the raw bytes of a .bbl / .bfl / .txt blackbox file into plain arrays
// that the analyses can work on. Runs the same in Node and in the browser.
import { FlightLogParser } from "../vendor/betaflight/flightlog_parser.js";
import { ArrayDataStream } from "../vendor/betaflight/datastream.js";

const MARKER = FlightLogParser.prototype.FLIGHT_LOG_START_MARKER;

/** Byte offsets where each log in the file begins (a file can hold several flights). */
function findLogOffsets(bytes) {
  const stream = new ArrayDataStream(bytes);
  const offsets = [];
  for (;;) {
    const start = stream.nextOffsetOf(MARKER);
    if (start === -1) break;
    offsets.push(start);
    stream.pos = start + MARKER.length;
  }
  offsets.push(bytes.length);
  return offsets;
}

/**
 * Parse one log of a blackbox file.
 * @returns {{ sysConfig: object, fields: Record<string, Float64Array>, time: Float64Array,
 *             sampleRate: number, frameCount: number, events: object[] }}
 */
function parseOne(bytes, start, end) {
  const parser = new FlightLogParser(bytes);
  parser.parseHeader(start, end);
  const names = parser.frameDefs.I.name;
  const timeIndex = names.indexOf("time");

  // Collect into growable plain arrays first, then pack into typed arrays.
  const cols = names.map(() => []);
  const events = [];
  let lastTime = -Infinity;
  parser.onFrameReady = (valid, frame, frameType) => {
    if (!valid || !frame) return;
    if (frameType === "I" || frameType === "P") {
      const t = frame[timeIndex];
      if (t <= lastTime) return; // drop duplicates / time going backwards after corruption
      lastTime = t;
      for (let i = 0; i < names.length; i++) cols[i].push(frame[i]);
    } else if (frameType === "E") {
      events.push({ ...frame });
    }
  };
  // Continue from where the header ended (parseHeader leaves the stream there and
  // bounds it to this log); passing offsets would re-read the header as frames.
  parser.parseLogData(false);

  const fields = {};
  names.forEach((n, i) => (fields[n] = Float64Array.from(cols[i])));
  const time = fields.time ?? new Float64Array(0); // microseconds
  const frameCount = time.length;
  const durationUs = frameCount > 1 ? time[frameCount - 1] - time[0] : 0;
  const sampleRate = durationUs > 0 ? ((frameCount - 1) * 1e6) / durationUs : 0;

  // sysConfig is created with Object.create(defaults); flatten so it's easy to inspect/serialise.
  const sysConfig = {};
  for (const k in parser.sysConfig) sysConfig[k] = parser.sysConfig[k];

  return { sysConfig, fields, time, sampleRate, frameCount, events };
}

/**
 * Parse every log in a blackbox file.
 * @param {ArrayBuffer|Uint8Array} data
 * @returns {Array<ReturnType<typeof parseOne> & { index: number } | { index: number, error: string }>}
 */
export function loadBlackbox(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const offsets = findLogOffsets(bytes);
  const logs = [];
  for (let i = 0; i < offsets.length - 1; i++) {
    try {
      logs.push({ index: i, ...parseOne(bytes, offsets[i], offsets[i + 1]) });
    } catch (err) {
      logs.push({ index: i, error: String(err?.message ?? err) });
    }
  }
  return logs;
}
