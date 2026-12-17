import type { LmnAttrs, LmnNode } from "../../lmn/lmn.d.ts";

export interface SplitProps extends LmnAttrs<HTMLDivElement> {
  dir?: "row" | "col";
}

export declare const LAY_EVT: Readonly<{
  CHANGE: "lay:change";
  COLLAPSE: "lay:collapse";
  DRAGSTART: "lay:dragstart";
  DRAGEND: "lay:dragend";
}>;

export declare function split(props?: SplitProps, ...children: LmnNode[]): HTMLDivElement;
export declare function sash(
  axis: "col" | "row",
  opts?: { valueNow?: number; controls?: string; label?: string },
): HTMLDivElement;
