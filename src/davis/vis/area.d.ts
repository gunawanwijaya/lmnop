import type { Visual } from "../davis.d.ts";
import type { VisOptions } from "./gov.d.ts";

export declare function buildAreaSvg(g: any, accent: string): Element[];
export declare function paintAreaCanvas(
  c: CanvasRenderingContext2D,
  g: any,
  accent: string,
  stride: number,
): void;
export declare function area(input: unknown, opts?: VisOptions): Visual;
