// @ts-check

/** @param {string} line */
function parseCsvCells(line) {
  /** @type {string[]} */
  const out = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** @param {string} line @param {string} lowerPrefix */
function matchesHeaderPrefix(line, lowerPrefix) {
  if (line.length < lowerPrefix.length) return false;
  if (line.slice(0, lowerPrefix.length).toLowerCase() !== lowerPrefix) return false;
  const lastIsWord = /\w/.test(lowerPrefix[lowerPrefix.length - 1]);
  const nextIsWord = lowerPrefix.length < line.length && /\w/.test(line[lowerPrefix.length]);
  return lastIsWord !== nextIsWord;
}

/**
 * Dangling zero-import RFC 4180 CSV stream extension for `da` `via` nodes.
 * Supports optional `params.headerPrefix` (skips preamble lines) and `params.withSeq`.
 * @param {AsyncIterable<Uint8Array | string>} upstream
 * @param {{ signal: AbortSignal, maxRecordBytes: number, params?: Record<string, any> }} ctx
 */
export default async function* csv(upstream, ctx) {
  const dec = new TextDecoder();
  let carry = "";
  /** @type {string[] | null} */
  let headers = null;
  let seq = 0;
  const headerPrefix =
    typeof ctx.params?.headerPrefix === "string" && ctx.params.headerPrefix.length > 0
      ? ctx.params.headerPrefix.toLowerCase()
      : "";

  for await (const chunk of upstream) {
    if (ctx.signal.aborted) return;
    carry += chunk instanceof Uint8Array ? dec.decode(chunk, { stream: true }) : String(chunk);
    if (carry.length > ctx.maxRecordBytes) {
      throw new RangeError("csv: record exceeded maxRecordBytes");
    }
    let nl = carry.indexOf("\n");
    while (nl !== -1) {
      const line = carry.slice(0, nl).replace(/\r$/, "");
      carry = carry.slice(nl + 1);
      nl = carry.indexOf("\n");

      if (!line.trim()) continue;
      if (!headers) {
        if (headerPrefix && !matchesHeaderPrefix(line, headerPrefix)) continue;
        headers = parseCsvCells(line).map((h) =>
          h
            .replace(/\s*\([^)]*\)\s*/g, "")
            .trim()
            .replace(/[^A-Za-z0-9_]/g, "_"),
        );
        continue;
      }
      const cells = parseCsvCells(line);
      /** @type {Record<string, unknown>} */
      const row = Object.create(null);
      for (let c = 0; c < headers.length; c += 1) row[headers[c]] = cells[c] ?? "";
      if (ctx.params?.withSeq) row._seq = ++seq;
      yield row;
    }
  }
}
