import type { LayoutSnapshot, SerializedSplitNode } from "../layar.d.ts";

export type SplitTreeNode =
  | { readonly kind: "leaf"; readonly id: string }
  | {
      readonly kind: "split";
      readonly axis: "x" | "y";
      readonly ratio: number;
      readonly fixed: { readonly side: "a" | "b"; readonly size: string } | null;
      readonly a: SplitTreeNode;
      readonly b: SplitTreeNode;
    };

export declare function isValidCssSize(raw: unknown): boolean;
export declare function encodeSplitTree(node: SplitTreeNode): SerializedSplitNode;
export declare function decodeSplitTree(
  raw: unknown,
  allowedIds?: ReadonlySet<string> | null,
): SplitTreeNode | null;
export declare function serializeSnapshot(
  view: string,
  trees?: Record<string, SerializedSplitNode>,
  extra?: {
    free?: LayoutSnapshot["free"];
    minimized?: string[];
    zoomed?: string | null;
  },
): LayoutSnapshot;
export declare function hydrateSnapshot(raw: unknown): LayoutSnapshot | null;
export declare function validateSnapshot(raw: unknown): boolean;
