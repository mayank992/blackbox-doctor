import type { FirmwareInfo, Flight, ParsedLog, SysConfig } from "./types.js";
declare const AXES: readonly ["roll", "pitch", "yaw"];
export declare function firmwareInfo(sys: SysConfig): FirmwareInfo;
export declare function buildFlight(log: ParsedLog): Flight;
export { AXES };
