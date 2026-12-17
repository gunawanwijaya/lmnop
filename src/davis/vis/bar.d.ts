import type { Visual } from "../davis.d.ts";
import type { VisOptions } from "./gov.d.ts";

export declare function buildBinsSvg(
  g: any,
  colors: { accent: string; scrub: string; muted: string; grid: string },
): Element[];
export declare function paintBinsCanvas(
  c: CanvasRenderingContext2D,
  g: any,
  colors: { accent: string; scrub: string; muted: string; grid: string },
): void;
export declare function hitTestBins(h: any):
  | { clear: boolean; scrub: null }
  | {
      clear: boolean;
      scrub: {
        row?: undefined;
        col?: undefined;
        idx: number;
        dataX: number;
        dataY: null;
        label: string;
      };
    };
export declare function bar(input: unknown, opts?: VisOptions): Visual;
