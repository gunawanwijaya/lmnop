import type { Visual } from "../davis.d.ts";
import type { VisOptions } from "./gov.d.ts";

export declare const SERIES_PALETTE: string[];
export declare function buildLineSvg(g: any, accent: string): Element[];
export declare function paintLineCanvas(
  c: CanvasRenderingContext2D,
  g: any,
  accent: string,
  stride: number,
): void;
export declare function line(input: unknown, opts?: VisOptions): Visual;
