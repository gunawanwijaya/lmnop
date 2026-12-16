/**
 * Deterministic 1-pass DAG & expression AST validator.
 * @param {unknown} planTextOrObj
 */
export declare function validate(planTextOrObj: unknown): {
  ok: boolean;
  order: string[];
  fanOut: Record<string, number>;
  spec: any;
  diagnostics: {
    severity: "error" | "warning" | "hint";
    stage: string;
    pointer: string;
    nodeId?: string;
    message: string;
    span?: any;
  }[];
};
/**
 * Evaluate a zero-`eval` prefix `Expr` over a `DaBatch` into a fresh `DaCol`.
 * @param {any} expr
 * @param {import("./col.js").DaBatch} batch
 * @param {Record<string, any>} params
 * @returns {import("./col.js").DaCol}
 */
export declare function evalExpr(
  expr: any,
  batch: import("./col.js").DaBatch,
  params: Record<string, any>,
): import("./col.js").DaCol;
