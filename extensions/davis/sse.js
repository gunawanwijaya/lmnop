// @ts-check

/**
 * Dangling zero-import Server-Sent Events JSON stream extension for `da` `via` nodes.
 * Yields parsed JSON payloads from `data:` frames (or mapped via optional `params.map`).
 * @param {AsyncIterable<Uint8Array | string>} upstream
 * @param {{ signal: AbortSignal, maxRecordBytes?: number, params?: Record<string, any> }} ctx
 */
export default async function* sse(upstream, ctx) {
  const dec = new TextDecoder();
  let carry = "";
  let seq = 0;
  const maxBytes = ctx.maxRecordBytes ?? 4 * 1024 * 1024;
  const mapFn = typeof ctx.params?.map === "function" ? ctx.params.map : null;

  for await (const chunk of upstream) {
    if (ctx.signal.aborted) return;
    carry += chunk instanceof Uint8Array ? dec.decode(chunk, { stream: true }) : String(chunk);
    if (carry.length > maxBytes) {
      throw new RangeError("sse: frame exceeded maxRecordBytes");
    }
    let nl = carry.indexOf("\n");
    while (nl !== -1) {
      const line = carry.slice(0, nl).trim();
      carry = carry.slice(nl + 1);
      nl = carry.indexOf("\n");
      if (!line.startsWith("data:")) continue;
      try {
        const ev = JSON.parse(line.slice(5).trim());
        yield mapFn ? mapFn(ev, seq++) : ev;
      } catch {
        // ignore malformed frame
      }
    }
  }
}
