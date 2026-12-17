import type {
  BindDispose,
  BindFn,
  ComputedSignal,
  OpBindOptions,
  OpSignalOptions,
  Stateful,
} from "./op.d.ts";

export type { BindDispose, BindFn, ComputedSignal, OpBindOptions, OpSignalOptions, Stateful };

export declare function signal<T extends Record<string, any> = Record<string, any>>(
  init?: T,
  options?: OpSignalOptions,
): Stateful<T>;
export declare function computed<TVal>(
  getter: () => TVal,
  options?: OpSignalOptions,
): ComputedSignal<TVal>;
export declare const bind: BindFn;
export declare function effect(fn: () => any, opts?: OpBindOptions): BindDispose;
export declare function untrack<TResult>(fn: () => TResult): TResult;
export declare function batch<TResult>(fn: () => TResult): TResult;
export declare function createState<T extends Record<string, any>>(
  init: T,
  signal?: AbortSignal,
): Stateful<T>;
export declare function createComputed<TVal>(
  getter: () => TVal,
  options?: OpSignalOptions,
  scopeSignal?: AbortSignal,
): ComputedSignal<TVal>;
export declare function bindReactive(
  getter: () => any,
  applyOrOpts?: ((val: any) => void) | OpBindOptions,
  maybeOpts?: OpBindOptions,
  scopeSignal?: AbortSignal,
): BindDispose;
