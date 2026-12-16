/** @param {number} r0 @param {number} r1 @param {number} a0 @param {number} a1 */
export declare function arcPath(r0: number, r1: number, a0: number, a1: number): string;
/** @param {any} g @returns {Element[]} */
export declare function buildPartSvg(g: any): Element[];
/** @param {CanvasRenderingContext2D} c @param {any} g */
export declare function paintPartCanvas(c: CanvasRenderingContext2D, g: any): void;
/**
 * Hit-test partition / span / grid targets; returns `null` when mode is Cartesian XY/candle.
 * @param {any} h
 */
export declare function hitTestPart(h: any):
  | {
      clear: boolean;
      scrub: null;
    }
  | {
      clear: boolean;
      scrub: {
        idx: number;
        row: number;
        col: number;
        dataX: number;
        dataY: null;
        label: string;
      };
    }
  | {
      clear: boolean;
      scrub: {
        row?: undefined;
        col?: undefined;
        idx: number;
        dataX: any;
        dataY: null;
        label: string;
      };
    }
  | null;
