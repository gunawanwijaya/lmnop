export type * from "../davis.d.ts";
export { FRAME_TAG, OPEN_TAG, QUOTA_TAG, vis } from "../davis.d.ts";
export declare function infer(
  frame: import("../davis.d.ts").Frame,
  optLabels?: readonly string[],
): Exclude<import("../davis.d.ts").VisMode, "auto">;
