// @ts-check
import { scope } from "./scope.js";
import { bind, computed, signal as state, untrack } from "./signal.js";

/** @type {import("./op.d.ts").OpFn} */
export const op = /** @type {any} */ (Object.assign(scope, { state, bind, computed, untrack }));
