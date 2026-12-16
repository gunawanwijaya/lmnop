import type { TemplateBlueprint } from "../../lmn/template.d.ts";
import type {
  PositionedNode,
  TopologyEdgeInput,
  TopologyLayout,
  TopologyNodeInput,
  TopologyOptions,
} from "../da/topology.d.ts";

/** Raw graph input or precomputed `TopologyLayout` accepted by `graph()`. */
export type GraphInput =
  | TopologyLayout
  | {
      readonly nodes: readonly TopologyNodeInput[];
      readonly edges: readonly TopologyEdgeInput[];
    };

/** Configuration options for `vis/graph`. */
export interface GraphOptions extends TopologyOptions {
  readonly nodeTemplate?: TemplateBlueprint<HTMLElement>;
  readonly patchNode?: (el: HTMLElement, node: PositionedNode) => void;
  /** Scale threshold below which DOM nodes switch to Canvas pill LOD (default `0.35`). */
  readonly lodScale?: number;
  /** Maximum visible DOM nodes before switching to Canvas pill LOD (default `300`). */
  readonly maxDomNodes?: number;
  readonly minScale?: number;
  readonly maxScale?: number;
  readonly signal?: AbortSignal;
}

/** Point-in-time graph telemetry snapshot returned by `el.inspect()`. */
export interface GraphSnapshot {
  readonly nodes: number;
  readonly edges: number;
  readonly scale: number;
  readonly tx: number;
  readonly ty: number;
  readonly lod: "dom" | "canvas";
  readonly activeDomNodes: number;
}

/** Plain `<div data-davis="chart graph">` host returned by `graph()`. */
export interface VisGraphElement extends HTMLDivElement {
  data: GraphInput;
  fit(): void;
  focus(nodeId: string): boolean;
  inspect(): GraphSnapshot;
  dispose(): void;
}

/** Create a hybrid SVG/Canvas + `lmn/template` pooled-DOM graph (`lmnop/davis/vis/graph`). */
export declare function graph(input: GraphInput, opts?: GraphOptions): VisGraphElement;
