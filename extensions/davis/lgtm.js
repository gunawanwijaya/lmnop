// @ts-check

/**
 * @typedef {{
 *   ts: number,
 *   value: number,
 *   series: string,
 *   labels: Record<string, string>,
 * }} MetricPoint
 *
 * @typedef {{
 *   ts: number,
 *   line: string,
 *   stream: Record<string, string>,
 *   value?: number,
 * }} LokiLogRow
 *
 * @typedef {{
 *   startMs: number,
 *   durationMs: number,
 *   endMs: number,
 *   traceId: string,
 *   spanId: string,
 *   parentSpanId: string,
 *   name: string,
 *   service: string,
 * }} SpanRow
 *
 * @typedef {{
 *   startMs: number,
 *   durationMs: number,
 *   endMs: number,
 *   name: string,
 *   level: number,
 *   selfMs: number,
 * }} FlameSpanRow
 */

/**
 * @param {unknown} raw
 * @returns {Record<string, string>}
 */
function normalizeLabels(raw) {
  /** @type {Record<string, string>} */
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(/** @type {Record<string, unknown>} */ (raw))) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    if (v !== undefined && v !== null) out[k] = String(v);
  }
  return out;
}

/**
 * Normalize Prometheus / Mimir query_range ("matrix") or query ("vector") payloads.
 * @param {unknown} payload
 * @returns {MetricPoint[]}
 */
export function normalizePrometheus(payload) {
  if (!payload || typeof payload !== "object") return [];
  const root = /** @type {Record<string, unknown>} */ (payload);
  const data =
    root.data && typeof root.data === "object"
      ? /** @type {Record<string, unknown>} */ (root.data)
      : root;
  const result = Array.isArray(data.result) ? data.result : [];
  /** @type {MetricPoint[]} */
  const rows = [];

  for (const seriesObj of result) {
    if (!seriesObj || typeof seriesObj !== "object") continue;
    const s = /** @type {Record<string, unknown>} */ (seriesObj);
    const labels = normalizeLabels(s.metric);
    const seriesName = labels.__name__ || String(s.name ?? "metric");

    if (Array.isArray(s.values)) {
      for (const pair of s.values) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        const ts = Number(pair[0]) * (Number(pair[0]) < 1e11 ? 1000 : 1);
        const val = Number(pair[1]);
        if (Number.isFinite(ts) && Number.isFinite(val)) {
          rows.push({ ts, value: val, series: seriesName, labels });
        }
      }
    } else if (Array.isArray(s.value) && s.value.length >= 2) {
      const ts = Number(s.value[0]) * (Number(s.value[0]) < 1e11 ? 1000 : 1);
      const val = Number(s.value[1]);
      if (Number.isFinite(ts) && Number.isFinite(val)) {
        rows.push({ ts, value: val, series: seriesName, labels });
      }
    }
  }
  return rows;
}

/**
 * Normalize Grafana Loki query_range stream/metric payloads into log & metric rows.
 * @param {unknown} payload
 * @returns {LokiLogRow[]}
 */
export function normalizeLoki(payload) {
  if (!payload || typeof payload !== "object") return [];
  const root = /** @type {Record<string, unknown>} */ (payload);
  const data =
    root.data && typeof root.data === "object"
      ? /** @type {Record<string, unknown>} */ (root.data)
      : root;
  const result = Array.isArray(data.result) ? data.result : [];
  /** @type {LokiLogRow[]} */
  const rows = [];

  for (const item of result) {
    if (!item || typeof item !== "object") continue;
    const entry = /** @type {Record<string, unknown>} */ (item);
    const stream = normalizeLabels(entry.stream ?? entry.metric);
    if (Array.isArray(entry.values)) {
      for (const pair of entry.values) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        const nsOrSec = Number(pair[0]);
        const ts = nsOrSec > 1e15 ? nsOrSec / 1e6 : nsOrSec < 1e11 ? nsOrSec * 1000 : nsOrSec;
        const rawVal = pair[1];
        const num = Number(rawVal);
        rows.push({
          ts,
          line: String(rawVal ?? ""),
          stream,
          value: Number.isFinite(num) ? num : undefined,
        });
      }
    }
  }
  return rows;
}

/**
 * @param {unknown} rawTime
 * @returns {number}
 */
function toMs(rawTime) {
  const n = Number(rawTime ?? 0);
  if (!Number.isFinite(n)) return 0;
  if (n > 1e16) return n / 1e6;
  if (n > 1e13) return n / 1e3;
  return n;
}

/**
 * Normalize Tempo / OTLP trace span payloads into timeline rows for vis.spans.
 * @param {unknown} payload
 * @returns {SpanRow[]}
 */
export function normalizeTempo(payload) {
  /** @type {SpanRow[]} */
  const out = [];
  if (!payload || typeof payload !== "object") return out;
  const root = /** @type {Record<string, unknown>} */ (payload);
  const batches = Array.isArray(root.batches)
    ? root.batches
    : Array.isArray(root.resourceSpans)
      ? root.resourceSpans
      : [];

  for (const batch of batches) {
    if (!batch || typeof batch !== "object") continue;
    const b = /** @type {Record<string, unknown>} */ (batch);
    const res =
      b.resource && typeof b.resource === "object"
        ? /** @type {Record<string, unknown>} */ (b.resource)
        : {};
    let service = typeof res.serviceName === "string" ? res.serviceName : "service";
    if (Array.isArray(res.attributes)) {
      for (const attr of res.attributes) {
        if (attr && typeof attr === "object") {
          const a = /** @type {{ key?: unknown, value?: { stringValue?: unknown } }} */ (attr);
          if (a.key === "service.name" && typeof a.value?.stringValue === "string") {
            service = a.value.stringValue;
          }
        }
      }
    }

    const scopeList = Array.isArray(b.instrumentationLibrarySpans)
      ? b.instrumentationLibrarySpans
      : Array.isArray(b.scopeSpans)
        ? b.scopeSpans
        : [];
    for (const sc of scopeList) {
      if (!sc || typeof sc !== "object") continue;
      const spans = Array.isArray(/** @type {{ spans?: unknown[] }} */ (sc).spans)
        ? /** @type {{ spans: unknown[] }} */ (sc).spans
        : [];
      for (const sp of spans) {
        if (!sp || typeof sp !== "object") continue;
        const s = /** @type {Record<string, unknown>} */ (sp);
        const startMs = toMs(s.startTimeUnixNano ?? s.startTime ?? 0);
        const endRaw = s.endTimeUnixNano ?? s.endTime;
        const endMs =
          endRaw !== undefined ? toMs(endRaw) : startMs + toMs(s.durationMs ?? s.duration ?? 0);
        const durationMs = Math.max(0, endMs - startMs);
        out.push({
          startMs,
          durationMs,
          endMs,
          traceId: String(s.traceId ?? ""),
          spanId: String(s.spanId ?? ""),
          parentSpanId: String(s.parentSpanId ?? ""),
          name: String(s.name ?? "span"),
          service,
        });
      }
    }
  }
  return out;
}

/**
 * Normalize Pyroscope flamebearer profile payloads into span rows for vis.spans.
 * @param {unknown} payload
 * @returns {FlameSpanRow[]}
 */
export function normalizePyroscope(payload) {
  /** @type {FlameSpanRow[]} */
  const out = [];
  if (!payload || typeof payload !== "object") return out;
  const root = /** @type {Record<string, unknown>} */ (payload);
  const fb =
    root.flamebearer && typeof root.flamebearer === "object"
      ? /** @type {Record<string, unknown>} */ (root.flamebearer)
      : root;
  const names = Array.isArray(fb.names) ? fb.names : [];
  const levels = Array.isArray(fb.levels) ? fb.levels : [];
  const sampleRate = Number(fb.sampleRate ?? 100) || 100;
  const unitFactor = fb.units === "milliseconds" ? 1 : 1000 / sampleRate;

  for (let level = 0; level < levels.length; level += 1) {
    const row = levels[level];
    if (!Array.isArray(row)) continue;
    let cursorMs = 0;
    for (let i = 0; i + 3 < row.length; i += 4) {
      const deltaOffset = Number(row[i] ?? 0);
      const totalTicks = Number(row[i + 1] ?? 0);
      const selfTicks = Number(row[i + 2] ?? 0);
      const nameIdx = Number(row[i + 3] ?? 0);
      cursorMs += deltaOffset * unitFactor;
      const durationMs = Math.max(0, totalTicks * unitFactor);
      const selfMs = Math.max(0, selfTicks * unitFactor);
      const name = typeof names[nameIdx] === "string" ? names[nameIdx] : `frame#${nameIdx}`;
      out.push({
        startMs: cursorMs,
        durationMs,
        endMs: cursorMs + durationMs,
        name,
        level,
        selfMs,
      });
      cursorMs += durationMs;
    }
  }
  return out;
}

export default {
  normalizePrometheus,
  normalizeLoki,
  normalizeTempo,
  normalizePyroscope,
};
