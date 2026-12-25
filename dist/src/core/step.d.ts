import type { Range, StepResult } from "./types.js";
export declare function stepResponse(setpoint: Float64Array, gyro: Float64Array, rate: number, range: Range): StepResult | null;
