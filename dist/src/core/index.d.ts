import { THRESHOLDS } from "./diagnose.js";
import type { ReportOrError } from "./types.js";
export type * from "./types.js";
export { isError } from "./types.js";
export { THRESHOLDS };
export declare const VERSION = "0.1.0";
/**
 * Analyse a blackbox file.
 * @param {ArrayBuffer|Uint8Array} data  raw .bbl/.bfl/.txt bytes
 * @returns {object[]} one report per flight in the file
 */
export declare function analyze(data: ArrayBuffer | Uint8Array): ReportOrError[];
