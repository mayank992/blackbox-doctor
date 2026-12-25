import type { Charts } from "../src/core/index.js";
export declare function spectrumChart(canvas: HTMLCanvasElement, spec: NonNullable<Charts["spectrum"]>, filters: Charts["filters"]): void;
export declare function stepChart(canvas: HTMLCanvasElement, step: Charts["step"]): void;
export declare function heatmapChart(canvas: HTMLCanvasElement, hm: NonNullable<Charts["heatmap"]>): void;
