import type { Visual } from "../davis.d.ts";
import type { VisOptions } from "./gov.d.ts";

export declare function candleLayout(g: any): { stepPx: number; bw: number };
export declare function buildCandleSvg(g: any, th: any, ink: string): Element[];
export declare function paintCandleCanvas(
  c: CanvasRenderingContext2D,
  g: any,
  th: any,
  ink: string,
  stride: number,
): void;
export declare function candle(input: unknown, opts?: VisOptions): Visual;
