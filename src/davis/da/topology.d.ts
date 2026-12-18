export type EdgeArrow = "forward" | "reverse" | "both" | "none";

/** Graph node input for `topology()`. */
export interface TopologyNodeInput {
  readonly id: string;
  readonly width?: number;
  readonly height?: number;
  readonly label?: string;
  readonly class?: string;
  readonly attrs?: Readonly<Record<string, string | number | boolean | null>>;
}

/** Directed graph edge input for `topology()`. */
export interface TopologyEdgeInput {
  readonly from: string;
  readonly to: string;
  readonly id?: string;
  readonly label?: string;
  readonly arrow?: EdgeArrow;
  readonly class?: string;
  readonly attrs?: Readonly<Record<string, string | number | boolean | null>>;
}

/** Positioned node output from `topology()`. */
export interface PositionedNode {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rank: number;
  readonly order: number;
  readonly label?: string;
  readonly class?: string;
  readonly attrs?: Readonly<Record<string, string | number | boolean | null>>;
}

/** Routed edge output from `topology()`. */
export interface RoutedEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly backEdge: boolean;
  readonly selfLoop: boolean;
  readonly points: ReadonlyArray<readonly [number, number]>;
  readonly label?: string;
  readonly arrow?: EdgeArrow;
  readonly class?: string;
  readonly attrs?: Readonly<Record<string, string | number | boolean | null>>;
}

/** Spatial hash grid for O(1) hit-testing against positioned graph nodes. */
export interface HitGrid {
  query(x: number, y: number): PositionedNode | null;
}

/** Options for `topology()`. */
export interface TopologyOptions {
  readonly direction?: "LR" | "TB";
  readonly nodeWidth?: number;
  readonly nodeHeight?: number;
  readonly rankGap?: number;
  readonly nodeGap?: number;
}

/** Layout result returned by `topology()`. */
export interface TopologyLayout {
  readonly nodes: readonly PositionedNode[];
  readonly edges: readonly RoutedEdge[];
  readonly bounds: { readonly width: number; readonly height: number };
  readonly hitGrid: HitGrid;
  readonly direction?: "LR" | "TB";
}

/** Cyclic-safe Sugiyama-lite DAG/FSA layout solver + spatial `HitGrid` (`lmnop/davis/da/topology`). */
export declare function topology(
  input: {
    readonly nodes: readonly TopologyNodeInput[];
    readonly edges: readonly TopologyEdgeInput[];
  },
  opts?: TopologyOptions,
): TopologyLayout;
