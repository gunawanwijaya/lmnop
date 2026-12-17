import type { OpContext, OpOptions, OpTask } from "./op.d.ts";

export type { OpContext, OpOptions, OpTask };

export declare function scope(): Promise<undefined>;
export declare function scope<TState extends Record<string, any> = Record<string, any>>(
  options: OpOptions<TState>,
): Promise<undefined>;
export declare function scope<TResult, TState extends Record<string, any> = Record<string, any>>(
  options: OpOptions<TState>,
  fn: OpTask<TResult, TState>,
): Promise<Awaited<TResult> | undefined>;
export declare function scope<TResult>(fn: OpTask<TResult>): Promise<Awaited<TResult> | undefined>;
