// @ts-check

const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Dangling zero-import two-way URLPattern (:param path read/write) + URLSearchParams sync for `$scope`.
 * @template {Record<string, string | number | boolean>} [TDefaults=Record<string, never>]
 * @param {string} [pattern]
 * @param {TDefaults} [defaults]
 * @param {{ history?: "replace" | "push", url?: string | URL, passthrough?: boolean }} [options]
 * @returns {import("../../layar/src/layar.d.ts").ScopeTask<Record<string, any>>}
 */
export default function url(pattern, defaults = /** @type {TDefaults} */ ({}), options = {}) {
  const pat =
    pattern && globalThis.URLPattern ? new globalThis.URLPattern({ pathname: pattern }) : null;
  const pathKeys = new Set(
    pattern ? [...pattern.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]) : [],
  );
  const mode = options.history ?? "replace";
  const passthrough = options.passthrough ?? false;
  /** @type {Set<string>} */
  const passthroughKeys = new Set();

  /** @param {string} raw @param {unknown} sample */
  const coerce = (raw, sample) => {
    if (typeof sample === "number") {
      if (raw.trim() === "") return sample;
      const n = Number(raw);
      return Number.isFinite(n) ? n : sample;
    }
    return typeof sample === "boolean" ? raw === "true" || raw === "1" : raw;
  };

  return ({ scope, bind, signal }) => {
    const rec = /** @type {Record<string, any>} */ (scope);
    const loc = globalThis.location;

    /** @param {string} href @param {boolean} resetDefaults */
    const pull = (href, resetDefaults) => {
      const u = new URL(href, "http://localhost");
      for (const [k, v] of Object.entries(defaults)) {
        if (!UNSAFE.has(k) && (resetDefaults || !(k in rec))) rec[k] = v;
      }
      const groups = pat?.exec(u)?.pathname?.groups;
      if (groups) {
        for (const [k, v] of Object.entries(groups)) {
          if (v !== undefined && !UNSAFE.has(k)) rec[k] = coerce(v, defaults[k]);
        }
      }
      for (const [k, v] of u.searchParams.entries()) {
        if (!UNSAFE.has(k) && (passthrough || Object.hasOwn(defaults, k))) {
          if (passthrough && !Object.hasOwn(defaults, k)) passthroughKeys.add(k);
          rec[k] = coerce(v, defaults[k]);
        }
      }
    };

    pull(options.url ? String(options.url) : (loc?.href ?? "http://localhost/"), false);
    if (!loc || !globalThis.history) return;

    /** @type {import("../../src/lmnop.d.ts").BindDispose | null} */
    let stopUrl = null;
    globalThis.addEventListener(
      "popstate",
      () => {
        const sync = () => pull(loc.href, true);
        if (stopUrl) stopUrl.mute(sync);
        else sync();
      },
      { signal },
    );

    let first = true;
    stopUrl = bind(() => {
      const u = new URL(loc.href);
      if (pattern && pathKeys.size > 0) {
        u.pathname = pattern.replace(/:([A-Za-z0-9_]+)/g, (_m, k) => {
          const val = rec[k] ?? defaults[k] ?? "";
          return encodeURIComponent(String(val));
        });
      }
      for (const k of Object.keys(defaults)) {
        if (pathKeys.has(k)) continue;
        const val = rec[k];
        if (val === undefined || val === defaults[k]) u.searchParams.delete(k);
        else u.searchParams.set(k, String(val));
      }
      if (passthrough) {
        for (const k of passthroughKeys) {
          const val = rec[k];
          if (val === undefined || val === "") u.searchParams.delete(k);
          else u.searchParams.set(k, String(val));
        }
      }
      if (first) {
        first = false;
        return;
      }
      const next = `${u.pathname}${u.search}${u.hash}`;
      if (next !== `${loc.pathname}${loc.search}${loc.hash}`) {
        if (mode === "push") globalThis.history.pushState(null, "", next);
        else globalThis.history.replaceState(null, "", next);
      }
    });
  };
}
