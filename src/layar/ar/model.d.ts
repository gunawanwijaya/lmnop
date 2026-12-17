/** Flat 1D sash descriptor in stage pixel coordinates. */
export interface SashDescriptor {
  readonly id: string;
  /** `"x"` = vertical bar dividing left/right panes; `"y"` = horizontal bar dividing top/bottom panes. */
  readonly axis: "x" | "y";
  /** Position along the perpendicular axis (x for `axis: "x"`, y for `axis: "y"`). */
  readonly pos: number;
  /** Start coordinate along the bar's length. */
  readonly start: number;
  /** End coordinate along the bar's length. */
  readonly end: number;
  /** Minimum allowed `pos` (px). */
  readonly minPos: number;
  /** Maximum allowed `pos` (px). */
  readonly maxPos: number;
  /** Optional collapse threshold in px (snaps to `minPos` when dragged below). */
  readonly collapseThreshold?: number;
}

/** Collinear T-junction or 4-way X-junction cluster. */
export interface JunctionCluster {
  readonly id: string;
  readonly kind: "T" | "X";
  readonly x: number;
  readonly y: number;
  readonly xSashes: readonly SashDescriptor[];
  readonly ySashes: readonly SashDescriptor[];
}

/** Result of solving a 1D sash drag. */
export interface Solve1dResult {
  readonly pos: number;
  readonly snappedTo: number | null;
  readonly collapsed: boolean;
}

/** Result of solving a coupled 2D T-junction or X-junction drag. */
export interface SolveJunctionResult {
  readonly dx: number;
  readonly dy: number;
  readonly positions: Readonly<Record<string, number>>;
}

/** Snap `pos` to the nearest candidate within `snapPx` unless `altKey` is held or `snapPx <= 0`. */
export declare function snap(
  pos: number,
  candidates: readonly number[],
  opts?: { readonly snapPx?: number; readonly altKey?: boolean },
): { readonly pos: number; readonly snappedTo: number | null };

/** Solve a 1D sash drag with min/max clamping, optional magnetic snap, and collapse threshold. */
export declare function solve1d(
  sash: SashDescriptor,
  deltaPx: number,
  opts?: {
    readonly snapTargets?: readonly number[];
    readonly snapPx?: number;
    readonly altKey?: boolean;
  },
): Solve1dResult;

/** Detect T-junction (`1+1`) and collinear 4-way X-junction (`2+1` / `1+2` / `2+2`) clusters within `collinearEps` (default `1px`). */
export declare function findJunctions(
  sashes: readonly SashDescriptor[],
  collinearEps?: number,
): JunctionCluster[];

/** Solve a coupled 2D junction drag by intersecting permitted movement intervals across all coupled sashes (no shear). */
export declare function solveJunction(
  cluster: JunctionCluster,
  dx: number,
  dy: number,
): SolveJunctionResult;
