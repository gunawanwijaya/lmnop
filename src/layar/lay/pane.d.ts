import type { LmnAttrs, LmnNode } from "../../lmn/lmn.d.ts";

export interface PaneProps extends LmnAttrs<HTMLDivElement> {
  id?: string;
  size?: number | string;
  min?: number;
  collapsible?: boolean;
  collapsed?: boolean;
}

export declare const LAY_EVT: Readonly<{
  CHANGE: "lay:change";
  COLLAPSE: "lay:collapse";
  DRAGSTART: "lay:dragstart";
  DRAGEND: "lay:dragend";
}>;

export declare function pane(props?: PaneProps, ...children: LmnNode[]): HTMLDivElement;
