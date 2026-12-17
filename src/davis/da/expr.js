// @ts-check

import { UNSAFE_KEYS } from "../../_shared.js";
import { POW10_BIG } from "./_shared.js";
import {
  allocCol,
  ensureValidityMask,
  formatFixed,
  isValidAt,
  parseDType,
  readAsNumber,
  toFixedBigInt,
} from "./col.js";

const MAX_EXPR_DEPTH = 64;

const VALID_OPS = new Set([
  "source",
  "via",
  "filter",
  "select",
  "assign",
  "dropNulls",
  "fillNull",
  "window",
  "groupBy",
  "sortBy",
  "join",
  "mux",
  "concat",
  "pack",
]);

/** @type {Record<string, string>} */
const OP_ALIASES = {
  "+": "add",
  "-": "sub",
  "*": "mul",
  "/": "div",
  "%": "mod",
  "==": "eq",
  "!=": "neq",
  ">": "gt",
  ">=": "gte",
  "<": "lt",
  "<=": "lte",
  "&&": "and",
  "||": "or",
  "!": "not",
};

/** @type {Record<string, readonly [number, number]>} */
const EXPR_ARITY = {
  neg: [1, 1],
  abs: [1, 1],
  log: [1, 1],
  exp: [1, 1],
  sqrt: [1, 1],
  not: [1, 1],
  isNull: [1, 1],
  round: [1, 2],
  cast: [2, 2],
  coalesce: [2, 2],
  add: [2, 2],
  sub: [2, 2],
  mul: [2, 2],
  div: [2, 2],
  mod: [2, 2],
  and: [2, 2],
  or: [2, 2],
  eq: [2, 2],
  neq: [2, 2],
  gt: [2, 2],
  gte: [2, 2],
  lt: [2, 2],
  lte: [2, 2],
  has: [2, 2],
  prefix: [2, 2],
  suffix: [2, 2],
  if: [3, 3],
};

/** @param {string} text @param {number} offset */
function offsetToSpan(text, offset) {
  const safe = Math.max(0, Math.min(text.length, offset));
  let line = 1;
  let col = 1;
  for (let i = 0; i < safe; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      col = 1;
    } else {
      col += 1;
    }
  }
  return { offset: safe, length: 1, line, column: col };
}

/**
 * Ahead-of-time expression AST validator (depth cap, operator whitelist, arity & unsafe keys).
 * @param {unknown} expr
 * @param {string} pointer
 * @param {string} nodeId
 * @param {Array<any>} diagnostics
 * @param {number} [depth]
 */
function validateExpr(expr, pointer, nodeId, diagnostics, depth = 0) {
  if (depth > MAX_EXPR_DEPTH) {
    diagnostics.push({
      severity: "error",
      stage: "typecheck",
      pointer,
      nodeId,
      message: `Expression exceeds maximum nesting depth (${MAX_EXPR_DEPTH}).`,
    });
    return;
  }
  if (expr === null || typeof expr === "number" || typeof expr === "boolean") return;
  if (typeof expr === "string") {
    if (expr.startsWith("$") && UNSAFE_KEYS.has(expr.slice(1))) {
      diagnostics.push({
        severity: "error",
        stage: "typecheck",
        pointer,
        nodeId,
        message: `Unsafe column reference "${expr}".`,
      });
    }
    return;
  }
  if (Array.isArray(expr)) {
    if (expr.length < 2 || typeof expr[0] !== "string") {
      diagnostics.push({
        severity: "error",
        stage: "typecheck",
        pointer,
        nodeId,
        message: "Expression call must be a non-empty [op, ...args] tuple.",
      });
      return;
    }
    const rawOp = expr[0];
    const fn = OP_ALIASES[rawOp] ?? rawOp;
    const arity = EXPR_ARITY[fn];
    if (!arity) {
      diagnostics.push({
        severity: "error",
        stage: "typecheck",
        pointer,
        nodeId,
        message: `Unknown expression operator "${rawOp}".`,
      });
      return;
    }
    const argc = expr.length - 1;
    if (argc < arity[0] || argc > arity[1]) {
      diagnostics.push({
        severity: "error",
        stage: "typecheck",
        pointer,
        nodeId,
        message: `Operator "${rawOp}" expects ${arity[0]}..${arity[1]} args, got ${argc}.`,
      });
      return;
    }
    for (let i = 1; i < expr.length; i += 1) {
      if (fn === "cast" && i === 2) continue;
      validateExpr(expr[i], `${pointer}/${i}`, nodeId, diagnostics, depth + 1);
    }
    return;
  }
  if (typeof expr === "object" && ("$param" in expr || "$lit" in expr)) return;
  diagnostics.push({
    severity: "error",
    stage: "typecheck",
    pointer,
    nodeId,
    message: `Invalid expression node: ${JSON.stringify(expr)}.`,
  });
}

/**
 * Deterministic 1-pass DAG & expression AST validator.
 * @param {unknown} planTextOrObj
 */
export function validate(planTextOrObj) {
  /** @type {Array<{ severity: "error" | "warning" | "hint", stage: string, pointer: string, nodeId?: string, message: string, span?: any }>} */
  const diagnostics = [];
  /** @type {any} */
  let spec = planTextOrObj;

  if (typeof planTextOrObj === "string") {
    try {
      spec = JSON.parse(planTextOrObj);
    } catch (err) {
      const msg = String(/** @type {Error} */ (err)?.message ?? err);
      const posMatch = msg.match(/position\s+(\d+)/i);
      const span = posMatch ? offsetToSpan(planTextOrObj, Number(posMatch[1])) : undefined;
      diagnostics.push({ severity: "error", stage: "syntax", pointer: "", message: msg, span });
      return { ok: false, order: [], fanOut: {}, spec: null, diagnostics };
    }
  }

  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    diagnostics.push({
      severity: "error",
      stage: "schema",
      pointer: "",
      message: "Plan root must be a JSON object.",
    });
    return { ok: false, order: [], fanOut: {}, spec: null, diagnostics };
  }

  if (spec.version !== 1) {
    diagnostics.push({
      severity: "error",
      stage: "schema",
      pointer: "/version",
      message: 'Plan "version" must be 1.',
    });
  }

  const nodes = spec.nodes;
  const outputs = spec.outputs;
  if (!nodes || typeof nodes !== "object" || Array.isArray(nodes)) {
    diagnostics.push({
      severity: "error",
      stage: "schema",
      pointer: "/nodes",
      message: '"nodes" must be a non-empty map of DAG nodes.',
    });
    return { ok: false, order: [], fanOut: {}, spec: null, diagnostics };
  }
  if (!outputs || typeof outputs !== "object" || Array.isArray(outputs)) {
    diagnostics.push({
      severity: "error",
      stage: "schema",
      pointer: "/outputs",
      message: '"outputs" must map output names to terminal node IDs.',
    });
    return { ok: false, order: [], fanOut: {}, spec: null, diagnostics };
  }

  /** @type {Record<string, string[]>} */
  const upstreams = Object.create(null);

  /** @param {string} id @param {string} field @param {unknown} list */
  const checkKeyList = (id, field, list) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i += 1) {
      if (UNSAFE_KEYS.has(String(list[i]))) {
        diagnostics.push({
          severity: "error",
          stage: "schema",
          pointer: `/nodes/${id}/${field}/${i}`,
          nodeId: id,
          message: `Unsafe key "${String(list[i])}" in ${field}.`,
        });
      }
    }
  };

  for (const [id, rawNode] of Object.entries(nodes)) {
    if (UNSAFE_KEYS.has(id)) {
      diagnostics.push({
        severity: "error",
        stage: "schema",
        pointer: `/nodes/${id}`,
        nodeId: id,
        message: `Unsafe node identifier "${id}".`,
      });
      continue;
    }
    const n = /** @type {Record<string, any>} */ (rawNode);
    if (!n || typeof n !== "object" || !VALID_OPS.has(String(n.op))) {
      diagnostics.push({
        severity: "error",
        stage: "schema",
        pointer: `/nodes/${id}/op`,
        nodeId: id,
        message: `Unsupported node op "${String(n?.op)}".`,
      });
      upstreams[id] = [];
      continue;
    }
    if (n.op === "source") {
      if (typeof n.bind !== "string" || n.bind.length === 0) {
        diagnostics.push({
          severity: "error",
          stage: "schema",
          pointer: `/nodes/${id}/bind`,
          nodeId: id,
          message: 'Source node requires a non-empty "bind" key.',
        });
      }
      upstreams[id] = [];
    } else if (n.op === "join") {
      const ups = [];
      for (const field of ["from", "right"]) {
        if (typeof n[field] !== "string" || !Object.hasOwn(nodes, n[field])) {
          diagnostics.push({
            severity: "error",
            stage: "dag",
            pointer: `/nodes/${id}/${field}`,
            nodeId: id,
            message: `Node "${id}" references missing ${field} upstream "${String(n[field])}".`,
          });
        } else {
          ups.push(n[field]);
        }
      }
      const onValid =
        (typeof n.on === "string" && n.on.length > 0) ||
        (Array.isArray(n.on) &&
          n.on.length === 2 &&
          typeof n.on[0] === "string" &&
          n.on[0].length > 0 &&
          typeof n.on[1] === "string" &&
          n.on[1].length > 0);
      if (!onValid) {
        diagnostics.push({
          severity: "error",
          stage: "schema",
          pointer: `/nodes/${id}/on`,
          nodeId: id,
          message: 'Join node requires "on" as a column name or [leftKey, rightKey] pair.',
        });
      }
      if (Array.isArray(n.select)) checkKeyList(id, "select", n.select);
      upstreams[id] = ups;
    } else if (n.op === "mux" || n.op === "concat") {
      const list = Array.isArray(n.from) ? n.from.map(String) : [];
      if (list.length < 2) {
        diagnostics.push({
          severity: "error",
          stage: "schema",
          pointer: `/nodes/${id}/from`,
          nodeId: id,
          message: `"${n.op}" requires an array of at least 2 upstream node IDs.`,
        });
      }
      for (const up of list) {
        if (!Object.hasOwn(nodes, up)) {
          diagnostics.push({
            severity: "error",
            stage: "dag",
            pointer: `/nodes/${id}/from`,
            nodeId: id,
            message: `Node "${id}" references unknown node "${up}".`,
          });
        }
      }
      upstreams[id] = list;
    } else if (typeof n.from !== "string" || !Object.hasOwn(nodes, n.from)) {
      diagnostics.push({
        severity: "error",
        stage: "dag",
        pointer: `/nodes/${id}/from`,
        nodeId: id,
        message: `Node "${id}" references missing upstream "${String(n.from)}".`,
      });
      upstreams[id] = [];
    } else {
      upstreams[id] = [n.from];
    }

    if (n.op === "filter" && "where" in n) {
      validateExpr(n.where, `/nodes/${id}/where`, id, diagnostics);
    } else if (n.op === "assign" && n.cols && typeof n.cols === "object") {
      for (const [k, ex] of Object.entries(n.cols)) {
        if (UNSAFE_KEYS.has(k)) {
          diagnostics.push({
            severity: "error",
            stage: "schema",
            pointer: `/nodes/${id}/cols/${k}`,
            nodeId: id,
            message: `Unsafe column name "${k}".`,
          });
        } else {
          validateExpr(ex, `/nodes/${id}/cols/${k}`, id, diagnostics);
        }
      }
    } else if (n.op === "select" || n.op === "dropNulls" || n.op === "pack") {
      checkKeyList(id, "cols", n.cols);
    } else if (n.op === "groupBy") {
      checkKeyList(id, "keys", n.keys);
      if (n.aggs && typeof n.aggs === "object") checkKeyList(id, "aggs", Object.keys(n.aggs));
    } else if (n.op === "window" && n.cols && typeof n.cols === "object") {
      checkKeyList(id, "cols", Object.keys(n.cols));
    }
  }

  for (const [outName, targetId] of Object.entries(outputs)) {
    if (
      UNSAFE_KEYS.has(outName) ||
      typeof targetId !== "string" ||
      !Object.hasOwn(nodes, targetId)
    ) {
      diagnostics.push({
        severity: "error",
        stage: "dag",
        pointer: `/outputs/${outName}`,
        message: `Output "${outName}" points to unknown node "${String(targetId)}".`,
      });
    }
  }

  /** @type {Record<string, number>} */
  const color = Object.create(null);
  /** @type {string[]} */
  const order = [];
  /** @type {Record<string, number>} */
  const fanOut = Object.create(null);

  /** @param {string} id */
  const visit = (id) => {
    const state = color[id] ?? 0;
    if (state === 1) {
      diagnostics.push({
        severity: "error",
        stage: "dag",
        pointer: `/nodes/${id}`,
        nodeId: id,
        message: `Cycle detected involving node "${id}".`,
      });
      return;
    }
    if (state === 2) return;
    color[id] = 1;
    for (const up of upstreams[id] ?? []) {
      if (Object.hasOwn(nodes, up)) {
        fanOut[up] = (fanOut[up] ?? 0) + 1;
        visit(up);
      }
    }
    color[id] = 2;
    order.push(id);
  };

  for (const targetId of Object.values(outputs)) {
    if (typeof targetId === "string" && Object.hasOwn(nodes, targetId)) {
      fanOut[targetId] = (fanOut[targetId] ?? 0) + 1;
      visit(targetId);
    }
  }

  for (const id of Object.keys(nodes)) {
    if (!color[id]) {
      diagnostics.push({
        severity: "hint",
        stage: "dag",
        pointer: `/nodes/${id}`,
        nodeId: id,
        message: `Node "${id}" is unreachable from any declared output.`,
      });
    }
  }

  const ok = !diagnostics.some((d) => d.severity === "error");
  return { ok, order, fanOut, spec: ok ? spec : null, diagnostics };
}

/**
 * Evaluate a zero-`eval` prefix `Expr` over a `DaBatch` into a fresh `DaCol`.
 * @param {any} expr
 * @param {import("./col.js").DaBatch} batch
 * @param {Record<string, any>} params
 * @returns {import("./col.js").DaCol}
 */
export function evalExpr(expr, batch, params) {
  const n = batch.rows;

  if (typeof expr === "string") {
    if (expr.startsWith("$")) {
      const colName = expr.slice(1);
      const hit = batch.cols[colName];
      if (!hit) throw new Error(`da: unknown column "$${colName}"`);
      return hit;
    }
    const col = allocCol("utf8", n);
    /** @type {Array<any>} */ (col.data).fill(expr);
    return col;
  }

  if (expr && typeof expr === "object" && !Array.isArray(expr)) {
    if ("$param" in expr) {
      return evalExpr(params[expr.$param] ?? null, batch, params);
    }
    if ("$lit" in expr) {
      const spec = String(expr.dtype ?? "f64");
      const col = allocCol(spec, n);
      if (spec.startsWith("fixed:")) {
        /** @type {BigInt64Array} */ (col.data).fill(toFixedBigInt(expr.$lit, col.scale) ?? 0n);
      } else if (spec === "utf8" || spec === "dict") {
        /** @type {Array<any>} */ (col.data).fill(String(expr.$lit ?? ""));
      } else {
        /** @type {Float64Array} */ (col.data).fill(Number(expr.$lit));
      }
      return col;
    }
  }

  if (typeof expr === "number") {
    const col = allocCol("f64", n);
    /** @type {Float64Array} */ (col.data).fill(expr);
    return col;
  }
  if (typeof expr === "boolean") {
    const col = allocCol("bool", n);
    /** @type {Uint8Array} */ (col.data).fill(expr ? 1 : 0);
    return col;
  }
  if (expr === null || expr === undefined) {
    const col = allocCol("f64", n);
    /** @type {Float64Array} */ (col.data).fill(Number.NaN);
    return col;
  }

  if (!Array.isArray(expr) || expr.length < 2) {
    throw new TypeError(`da: invalid expression ${JSON.stringify(expr)}`);
  }

  const rawOp = String(expr[0]);
  const fn = OP_ALIASES[rawOp] ?? rawOp;
  if (!EXPR_ARITY[fn]) {
    throw new TypeError(`da: unknown expression operator "${rawOp}"`);
  }
  const rawArgs = expr.slice(1);

  if (fn === "cast") {
    const src = evalExpr(rawArgs[0], batch, params);
    const targetSpec = String(rawArgs[1] ?? "f64");
    const out = allocCol(targetSpec, n);
    if (src.valid) out.valid = src.valid.slice();
    const { kind, scale } = parseDType(targetSpec);

    for (let i = 0; i < n; i += 1) {
      if (!isValidAt(src, i)) {
        if (kind === "f64" || kind === "f32") {
          /** @type {Float64Array | Float32Array} */ (out.data)[i] = Number.NaN;
        } else {
          ensureValidityMask(out, n)[i] = 0;
        }
        continue;
      }
      const v = src.data[i];
      if (kind === "fixed") {
        if (typeof v === "bigint") {
          const diff = scale - src.scale;
          /** @type {BigInt64Array} */ (out.data)[i] =
            diff >= 0 ? v * POW10_BIG[diff] : v / POW10_BIG[-diff];
        } else {
          const bi = toFixedBigInt(v, scale);
          if (bi === null) ensureValidityMask(out, n)[i] = 0;
          /** @type {BigInt64Array} */ else out.data[i] = bi;
        }
      } else if (kind === "i32") {
        /** @type {Int32Array} */ (out.data)[i] = Math.trunc(readAsNumber(src, i));
      } else if (kind === "utf8") {
        /** @type {Array<any>} */ (out.data)[i] =
          typeof v === "bigint" ? formatFixed(v, src.scale) : String(v);
      } else {
        /** @type {Float64Array | Float32Array} */ (out.data)[i] = readAsNumber(src, i);
      }
    }
    return out;
  }

  if (fn === "isNull") {
    const src = evalExpr(rawArgs[0], batch, params);
    const out = allocCol("bool", n);
    const dst = /** @type {Uint8Array} */ (out.data);
    for (let i = 0; i < n; i += 1) dst[i] = isValidAt(src, i) ? 0 : 1;
    return out;
  }

  if (fn === "coalesce") {
    const a = evalExpr(rawArgs[0], batch, params);
    const b = evalExpr(rawArgs[1], batch, params);
    const out = allocCol(a.dtype, n);
    const isFloat = out.data instanceof Float64Array || out.data instanceof Float32Array;
    for (let i = 0; i < n; i += 1) {
      if (isValidAt(a, i)) {
        out.data[i] = a.data[i];
      } else if (isValidAt(b, i)) {
        out.data[i] =
          out.dtype.startsWith("fixed:") && typeof b.data[i] !== "bigint"
            ? (toFixedBigInt(b.data[i], out.scale) ?? 0n)
            : b.data[i];
      } else if (isFloat) {
        /** @type {Float64Array | Float32Array} */ (out.data)[i] = Number.NaN;
      } else {
        ensureValidityMask(out, n)[i] = 0;
      }
    }
    return out;
  }

  if (fn === "if") {
    const cond = evalExpr(rawArgs[0], batch, params);
    const tCol = evalExpr(rawArgs[1], batch, params);
    const fCol = evalExpr(rawArgs[2], batch, params);
    const out = allocCol(tCol.dtype, n);
    const isFloat = out.data instanceof Float64Array || out.data instanceof Float32Array;
    for (let i = 0; i < n; i += 1) {
      const pick = isValidAt(cond, i) && cond.data[i] ? tCol : fCol;
      if (!isValidAt(pick, i)) {
        if (isFloat) /** @type {Float64Array | Float32Array} */ (out.data)[i] = Number.NaN;
        else ensureValidityMask(out, n)[i] = 0;
      } else {
        out.data[i] = pick.data[i];
      }
    }
    return out;
  }

  if (rawArgs.length === 1 || fn === "round") {
    const a = evalExpr(rawArgs[0], batch, params);
    if (fn === "not") {
      const out = allocCol("bool", n);
      const dst = /** @type {Uint8Array} */ (out.data);
      for (let i = 0; i < n; i += 1) dst[i] = isValidAt(a, i) && a.data[i] ? 0 : 1;
      return out;
    }
    const factor = 10 ** (fn === "round" ? Number(rawArgs[1] ?? 0) : 0);
    const out = allocCol("f64", n);
    const dst = /** @type {Float64Array} */ (out.data);
    for (let i = 0; i < n; i += 1) {
      if (!isValidAt(a, i)) {
        dst[i] = Number.NaN;
        continue;
      }
      const x = readAsNumber(a, i);
      const v =
        fn === "neg"
          ? -x
          : fn === "abs"
            ? Math.abs(x)
            : fn === "log"
              ? Math.log(x)
              : fn === "exp"
                ? Math.exp(x)
                : fn === "sqrt"
                  ? Math.sqrt(x)
                  : Math.round(x * factor) / factor;
      dst[i] = Number.isFinite(v) ? v : Number.NaN;
    }
    return out;
  }

  const left = evalExpr(rawArgs[0], batch, params);
  const right = evalExpr(rawArgs[1], batch, params);

  if (fn === "has" || fn === "prefix" || fn === "suffix") {
    const out = allocCol("bool", n);
    const dst = /** @type {Uint8Array} */ (out.data);
    for (let i = 0; i < n; i += 1) {
      if (!isValidAt(left, i) || !isValidAt(right, i)) {
        dst[i] = 0;
        continue;
      }
      const ls = String(left.data[i]);
      const rs = String(right.data[i]);
      dst[i] = (
        fn === "has"
          ? ls.includes(rs)
          : fn === "prefix"
            ? ls.startsWith(rs)
            : ls.endsWith(rs)
      )
        ? 1
        : 0;
    }
    return out;
  }

  if (fn === "and" || fn === "or") {
    const out = allocCol("bool", n);
    const dst = /** @type {Uint8Array} */ (out.data);
    for (let i = 0; i < n; i += 1) {
      const lv = isValidAt(left, i) && Boolean(left.data[i]);
      const rv = isValidAt(right, i) && Boolean(right.data[i]);
      dst[i] = (fn === "and" ? lv && rv : lv || rv) ? 1 : 0;
    }
    return out;
  }

  if (fn === "eq" || fn === "neq" || fn === "gt" || fn === "gte" || fn === "lt" || fn === "lte") {
    const out = allocCol("bool", n);
    const dst = /** @type {Uint8Array} */ (out.data);
    const bothFixed = left.dtype.startsWith("fixed:") && right.dtype.startsWith("fixed:");
    const maxScale = Math.max(left.scale, right.scale);
    for (let i = 0; i < n; i += 1) {
      if (!isValidAt(left, i) || !isValidAt(right, i)) {
        dst[i] = 0;
        continue;
      }
      /** @type {any} */
      let lv = left.data[i];
      /** @type {any} */
      let rv = right.data[i];
      if (bothFixed) {
        lv = /** @type {bigint} */ (lv) * POW10_BIG[maxScale - left.scale];
        rv = /** @type {bigint} */ (rv) * POW10_BIG[maxScale - right.scale];
      } else if (typeof lv !== "string" && typeof rv !== "string") {
        lv = readAsNumber(left, i);
        rv = readAsNumber(right, i);
      }
      dst[i] = (
        fn === "eq"
          ? lv === rv
          : fn === "neq"
            ? lv !== rv
            : fn === "gt"
              ? lv > rv
              : fn === "gte"
                ? lv >= rv
                : fn === "lt"
                  ? lv < rv
                  : lv <= rv
      )
        ? 1
        : 0;
    }
    return out;
  }

  if (left.dtype.startsWith("fixed:") || right.dtype.startsWith("fixed:")) {
    const scale = Math.max(left.scale, right.scale);
    const out = allocCol(`fixed:${scale}`, n);
    const dst = /** @type {BigInt64Array} */ (out.data);
    const base = POW10_BIG[scale];
    const half = base >> 1n;

    for (let i = 0; i < n; i += 1) {
      if (!isValidAt(left, i) || !isValidAt(right, i)) {
        ensureValidityMask(out, n)[i] = 0;
        continue;
      }
      const la =
        typeof left.data[i] === "bigint"
          ? /** @type {bigint} */ (left.data[i]) * POW10_BIG[scale - left.scale]
          : (toFixedBigInt(left.data[i], scale) ?? 0n);
      const rb =
        typeof right.data[i] === "bigint"
          ? /** @type {bigint} */ (right.data[i]) * POW10_BIG[scale - right.scale]
          : (toFixedBigInt(right.data[i], scale) ?? 0n);

      if (fn === "div" && rb === 0n) ensureValidityMask(out, n)[i] = 0;
      else if (fn === "add") dst[i] = la + rb;
      else if (fn === "sub") dst[i] = la - rb;
      else if (fn === "mul") {
        const prod = la * rb;
        dst[i] = prod >= 0n ? (prod + half) / base : (prod - half) / base;
      } else if (fn === "div") dst[i] = (la * base) / rb;
      else dst[i] = rb === 0n ? 0n : la % rb;
    }
    return out;
  }

  const out = allocCol("f64", n);
  const dst = /** @type {Float64Array} */ (out.data);
  for (let i = 0; i < n; i += 1) {
    if (!isValidAt(left, i) || !isValidAt(right, i)) {
      dst[i] = Number.NaN;
      continue;
    }
    const la = readAsNumber(left, i);
    const rb = readAsNumber(right, i);
    const v =
      fn === "add"
        ? la + rb
        : fn === "sub"
          ? la - rb
          : fn === "mul"
            ? la * rb
            : fn === "div"
              ? la / rb
              : la % rb;
    dst[i] = Number.isFinite(v) ? v : Number.NaN;
  }
  return out;
}
