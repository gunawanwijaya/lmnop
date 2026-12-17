export * from "../layar.d.ts";
export { lay as stage } from "../layar.d.ts";
export declare const LAY_EVT: Readonly<{
  CHANGE: "lay:change";
  COLLAPSE: "lay:collapse";
  DRAGSTART: "lay:dragstart";
  DRAGEND: "lay:dragend";
}>;
export declare function ensureLayarCss(root?: Document | ShadowRoot): void;
export declare function setToken(el: Element, attr: string, token: string, active: boolean): void;
