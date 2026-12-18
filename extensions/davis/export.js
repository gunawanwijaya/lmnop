// @ts-check

/**
 * @typedef {{
 *   readonly kind: "cols" | "grid" | "geo",
 *   readonly shape: readonly [number, number],
 *   readonly data: Float32Array | Float64Array,
 *   readonly origins?: Float64Array,
 *   readonly cols?: readonly string[],
 *   readonly labels?: readonly string[],
 * }} ExportFrame
 * @typedef {{
 *   delimiter?: string,
 *   header?: boolean,
 *   precision?: number,
 * }} FrameCsvOptions
 * @typedef {{
 *   shape?: "rows" | "columns",
 *   precision?: number,
 *   indent?: number,
 * }} FrameJsonOptions
 */

/** @param {string} val @param {string} delim */
function csvCell(val, delim) {
  if (val.includes('"') || val.includes("\n") || val.includes("\r") || val.includes(delim)) {
    return `"${val.replaceAll('"', '""')}"`;
  }
  return val;
}

/** @param {number} n @param {number | undefined} precision */
function formatNum(n, precision) {
  if (!Number.isFinite(n)) return "";
  return typeof precision === "number" ? Number(n.toFixed(precision)) : n;
}

/**
 * Resolve column names and row matrix from a `cols`, `grid`, or `geo` VisFrame.
 * @param {ExportFrame} frame
 * @param {number | undefined} precision
 */
function unpackFrame(frame, precision) {
  const [A, B] = frame.shape;
  const data = frame.data;
  const origins = frame.origins;
  const fCols = frame.cols ?? [];

  if (frame.kind === "grid") {
    const cols = fCols.length === B ? [...fCols] : Array.from({ length: B }, (_, c) => `c${c}`);
    /** @type {Array<Array<number | string>>} */
    const rows = [];
    for (let r = 0; r < A; r += 1) {
      /** @type {Array<number | string>} */
      const row = [];
      for (let c = 0; c < B; c += 1) {
        row.push(formatNum(data[r * B + c] + (origins?.[c] ?? 0), precision));
      }
      rows.push(row);
    }
    return { cols, rows };
  }

  const cols =
    fCols.length === A
      ? [...fCols]
      : frame.kind === "geo"
        ? ["lon", "lat", "val", "kind", "featId"].slice(0, A)
        : Array.from({ length: A }, (_, d) => `c${d}`);

  const hasLabels = Array.isArray(frame.labels) && frame.labels.length > 0;
  const outCols = hasLabels ? [...cols, "label"] : cols;
  /** @type {Array<Array<number | string>>} */
  const rows = [];

  for (let i = 0; i < B; i += 1) {
    if (frame.kind === "geo" && !Number.isFinite(data[i])) continue;
    /** @type {Array<number | string>} */
    const row = [];
    for (let d = 0; d < A; d += 1) {
      const origin = origins && d < origins.length ? origins[d] : 0;
      row.push(formatNum(data[d * B + i] + origin, precision));
    }
    if (hasLabels && frame.labels) {
      const idx =
        frame.kind === "geo" && A >= 5 ? Math.trunc(data[4 * B + i] + (origins?.[4] ?? 0)) : i;
      row.push(frame.labels[idx] ?? "");
    }
    rows.push(row);
  }
  return { cols: outCols, rows };
}

/**
 * Serialize a `VisFrame` (`cols`, `grid`, or `geo`) into an RFC 4180 CSV string.
 * @param {ExportFrame} frame
 * @param {FrameCsvOptions} [opts]
 * @returns {string}
 */
export function frameToCsv(frame, opts = {}) {
  const delim = opts.delimiter ?? ",";
  const includeHeader = opts.header !== false;
  const { cols, rows } = unpackFrame(frame, opts.precision);
  /** @type {string[]} */
  const lines = [];
  if (includeHeader) {
    lines.push(cols.map((c) => csvCell(c, delim)).join(delim));
  }
  for (let i = 0; i < rows.length; i += 1) {
    lines.push(rows[i].map((v) => csvCell(String(v), delim)).join(delim));
  }
  return lines.join("\n");
}

/**
 * Serialize a `VisFrame` into a JSON string (row-oriented objects or column arrays).
 * @param {ExportFrame} frame
 * @param {FrameJsonOptions} [opts]
 * @returns {string}
 */
export function frameToJson(frame, opts = {}) {
  const shape = opts.shape ?? "rows";
  const { cols, rows } = unpackFrame(frame, opts.precision);
  if (shape === "columns") {
    /** @type {Record<string, Array<number | string>>} */
    const out = {};
    for (let c = 0; c < cols.length; c += 1) {
      out[cols[c]] = rows.map((r) => r[c]);
    }
    return JSON.stringify(out, null, opts.indent);
  }
  const records = rows.map((r) => {
    /** @type {Record<string, number | string>} */
    const rec = {};
    for (let c = 0; c < cols.length; c += 1) rec[cols[c]] = r[c];
    return rec;
  });
  return JSON.stringify(records, null, opts.indent);
}

/**
 * Extract a standalone XML `<svg>` string from an `<svg>` or `<da-vis>` / graph container.
 * @param {Element | null | undefined} el
 * @returns {string | null}
 */
export function chartToSvgString(el) {
  if (!el) return null;
  const svg = el.tagName?.toLowerCase() === "svg" ? el : el.querySelector?.("svg");
  if (!svg) return null;
  if (typeof XMLSerializer !== "function") return null;
  let markup = new XMLSerializer().serializeToString(svg);
  if (!markup) return null;
  if (!markup.includes("xmlns=")) {
    markup = markup.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${markup}`;
}

/**
 * Export a `<canvas>` or `<svg>` chart element to a PNG `Blob` in browser runtimes.
 * @param {Element | null | undefined} el
 * @param {{ background?: string, scale?: number }} [opts]
 * @returns {Promise<Blob | null>}
 */
export async function chartToPngBlob(el, opts = {}) {
  if (!el || typeof document === "undefined") return null;
  const canvas = /** @type {HTMLCanvasElement | null} */ (
    el.tagName?.toLowerCase() === "canvas" ? el : el.querySelector?.("canvas")
  );
  if (canvas && typeof canvas.toBlob === "function") {
    return await new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/png");
    });
  }
  const svgStr = chartToSvgString(el);
  if (!svgStr || typeof Image !== "function") return null;
  const rect = el.getBoundingClientRect?.() ?? { width: 640, height: 320 };
  const scale = Math.max(1, opts.scale ?? 2);
  const w = Math.max(1, Math.round((rect.width || 640) * scale));
  const h = Math.max(1, Math.round((rect.height || 320) * scale));
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, w, h);
  }
  const blobUrl = URL.createObjectURL(new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" }));
  try {
    await new Promise((ok, bad) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, w, h);
        ok(undefined);
      };
      img.onerror = () => bad(new Error("SVG rasterization failed"));
      img.src = blobUrl;
    });
    return await new Promise((resolve) => {
      out.toBlob((blob) => resolve(blob), "image/png");
    });
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/**
 * Trigger a browser file download from a string, Uint8Array, or Blob.
 * @param {string | Blob | Uint8Array} content
 * @param {string} filename
 * @param {string} [mimeType]
 * @returns {boolean}
 */
export function downloadBlob(content, filename, mimeType = "application/octet-stream") {
  if (typeof document === "undefined" || typeof URL?.createObjectURL !== "function") return false;
  const blob =
    content instanceof Blob
      ? content
      : new Blob([/** @type {BlobPart} */ (content)], { type: mimeType });
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.style.display = "none";
  document.body?.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 250);
  return true;
}

export default {
  frameToCsv,
  frameToJson,
  chartToSvgString,
  chartToPngBlob,
  downloadBlob,
};
