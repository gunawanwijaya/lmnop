// @ts-check

const DEFAULT_BANDS_HZ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

/**
 * Create a multi-band Web Audio BiquadFilter EQ chain feeding an AnalyserNode.
 * @param {AudioContext} ctx
 * @param {{
 *   frequencies?: readonly number[],
 *   q?: number,
 *   fftSize?: number,
 *   smoothingTimeConstant?: number,
 * }} [opts]
 */
export function createEqualizer(ctx, opts = {}) {
  const freqs =
    opts.frequencies && opts.frequencies.length > 0 ? opts.frequencies : DEFAULT_BANDS_HZ;
  const q = opts.q ?? 1.4;
  /** @type {BiquadFilterNode[]} */
  const filters = freqs.map((freq, idx) => {
    const f = ctx.createBiquadFilter();
    f.type = idx === 0 ? "lowshelf" : idx === freqs.length - 1 ? "highshelf" : "peaking";
    f.frequency.value = freq;
    f.Q.value = q;
    f.gain.value = 0;
    return f;
  });

  const analyser = ctx.createAnalyser();
  analyser.fftSize = opts.fftSize ?? 2048;
  analyser.smoothingTimeConstant = opts.smoothingTimeConstant ?? 0.8;

  for (let i = 0; i < filters.length - 1; i += 1) {
    filters[i].connect(filters[i + 1]);
  }
  if (filters.length > 0) {
    filters[filters.length - 1].connect(analyser);
  }

  const input = filters[0] ?? analyser;
  const output = analyser;

  /**
   * @param {number} index
   * @param {number} gainDb
   */
  const setBandGain = (index, gainDb) => {
    const node = filters[index];
    if (node) node.gain.value = gainDb;
  };

  const resetGains = () => {
    for (const node of filters) node.gain.value = 0;
  };

  const disconnect = () => {
    for (const node of filters) {
      try {
        node.disconnect();
      } catch {
        // Ignore already-disconnected nodes
      }
    }
    try {
      analyser.disconnect();
    } catch {
      // Ignore already-disconnected analyser
    }
  };

  return {
    input,
    output,
    analyser,
    filters,
    frequencies: [...freqs],
    setBandGain,
    resetGains,
    disconnect,
  };
}

/**
 * Sample frequency spectrum bins with optional decaying peak-hold caps.
 * @param {AnalyserNode} analyser
 * @param {{
 *   bins?: number,
 *   peaks?: Float32Array,
 *   peakDecay?: number,
 * }} [opts]
 * @returns {{ x: Float64Array, mag: Float32Array, peaks: Float32Array }}
 */
export function sampleSpectrum(analyser, opts = {}) {
  const raw = new Uint8Array(analyser.frequencyBinCount);
  analyser.getByteFrequencyData(raw);
  const count = Math.max(1, Math.min(raw.length, opts.bins ?? raw.length));
  const step = raw.length / count;
  const x = new Float64Array(count);
  const mag = new Float32Array(count);
  const peaks = opts.peaks && opts.peaks.length === count ? opts.peaks : new Float32Array(count);
  const decay = opts.peakDecay ?? 0.015;

  for (let i = 0; i < count; i += 1) {
    const idx = Math.min(raw.length - 1, Math.floor(i * step));
    const v = raw[idx] / 255;
    x[i] = i;
    mag[i] = v;
    const prevPeak = peaks[i] - decay;
    peaks[i] = v >= prevPeak ? v : Math.max(0, prevPeak);
  }

  return { x, mag, peaks };
}

/**
 * Sample normalized time-domain waveform samples in [-1, 1].
 * @param {AnalyserNode} analyser
 * @param {{ points?: number }} [opts]
 * @returns {{ t: Float64Array, sample: Float32Array }}
 */
export function sampleWaveform(analyser, opts = {}) {
  const buf = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(buf);
  const count = Math.max(1, Math.min(buf.length, opts.points ?? buf.length));
  const step = buf.length / count;
  const t = new Float64Array(count);
  const sample = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const idx = Math.min(buf.length - 1, Math.floor(i * step));
    t[i] = i;
    sample[i] = buf[idx];
  }

  return { t, sample };
}

/**
 * Bind bidirectional position synchronization between a media element and a vis.syncCursor() target.
 * @param {{ currentTime: number, duration?: number }} media
 * @param {EventTarget & { x?: number | null }} cursor
 * @param {{
 *   spanX?: number,
 *   signal?: AbortSignal,
 *   onSeek?: (timeSec: number) => void,
 * }} [opts]
 */
export function bindMediaSeekCursor(media, cursor, opts = {}) {
  const spanX = opts.spanX && opts.spanX > 0 ? opts.spanX : 1;
  let muting = false;

  const getDuration = () =>
    typeof media.duration === "number" && Number.isFinite(media.duration) && media.duration > 0
      ? media.duration
      : spanX;

  const pushMediaToCursor = () => {
    if (muting) return;
    muting = true;
    try {
      const dur = getDuration();
      const ratio = dur > 0 ? Math.max(0, Math.min(1, media.currentTime / dur)) : 0;
      const nextX = ratio * spanX;
      cursor.x = nextX;
      cursor.dispatchEvent(
        new CustomEvent("change", { detail: { x: nextX, time: media.currentTime } }),
      );
    } finally {
      muting = false;
    }
  };

  const onCursorEvent = (/** @type {Event} */ ev) => {
    if (muting) return;
    const detailX = /** @type {CustomEvent<{ x?: number | null }> | undefined} */ (ev)?.detail?.x;
    const rawX = typeof detailX === "number" ? detailX : cursor.x;
    if (typeof rawX !== "number" || !Number.isFinite(rawX)) return;
    muting = true;
    try {
      const dur = getDuration();
      const ratio = Math.max(0, Math.min(1, rawX / spanX));
      const nextTime = ratio * dur;
      media.currentTime = nextTime;
      opts.onSeek?.(nextTime);
    } finally {
      muting = false;
    }
  };

  cursor.addEventListener("change", onCursorEvent);
  cursor.addEventListener("scrub", onCursorEvent);

  const stop = () => {
    cursor.removeEventListener("change", onCursorEvent);
    cursor.removeEventListener("scrub", onCursorEvent);
    opts.signal?.removeEventListener("abort", stop);
  };
  opts.signal?.addEventListener("abort", stop, { once: true });

  return {
    sync: pushMediaToCursor,
    stop,
  };
}

export default {
  DEFAULT_BANDS_HZ,
  createEqualizer,
  sampleSpectrum,
  sampleWaveform,
  bindMediaSeekCursor,
};
