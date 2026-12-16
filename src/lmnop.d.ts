export type { AnnounceOptions, LmnAttrs, LmnFn, LmnMap, LmnNode, LmnTargets } from "./lmn/lmn.d.ts";
export { lmn } from "./lmn/lmn.d.ts";
export type {
  BindDispose,
  BindFn,
  ComputedSignal,
  OpBindOptions,
  OpContext,
  OpFn,
  OpOptions,
  OpSignalOptions,
  OpTask,
  Stateful,
} from "./op/op.d.ts";
export { op } from "./op/op.d.ts";
export type LmnopErrorCode = "E_ARITY" | "E_SCHEMA" | "E_BOUNDS" | "E_VIEW" | "E_BLUEPRINT";
export interface LmnopError extends Error {
  readonly code: LmnopErrorCode;
}
