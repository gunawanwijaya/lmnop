import type { LmnAttrs, LmnNode } from "../../lmn/lmn.d.ts";

export interface SplitProps extends LmnAttrs<HTMLDivElement> {
  dir?: "row" | "col";
}

export declare function split(props?: SplitProps, ...children: LmnNode[]): HTMLDivElement;
export declare function sash(
  axis: "col" | "row",
  opts?: { valueNow?: number; controls?: string; label?: string },
): HTMLDivElement;
