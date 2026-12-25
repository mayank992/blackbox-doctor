import type { LogError, ParsedLog } from "./types.js";
/** Parse every log in a blackbox file. */
export declare function loadBlackbox(data: ArrayBuffer | Uint8Array): (ParsedLog | LogError)[];
