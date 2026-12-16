/**
 * Normalize an in-memory table, row array, ReadableStream, Response, Iterable, AsyncIterable,
 * or dangling source `ext` into bounded `DaBatch` or raw byte-chunk streams.
 * @param {any} rawSource
 * @param {Record<string, string> | undefined} schema
 * @param {{ signal: AbortSignal, batchRows: number, maxRecordBytes: number, atomics: Int32Array }} ctx
 * @returns {AsyncGenerator<any, void, undefined>}
 */
export declare function ingestSource(
  rawSource: any,
  schema: Record<string, string> | undefined,
  ctx: {
    signal: AbortSignal;
    batchRows: number;
    maxRecordBytes: number;
    atomics: Int32Array;
  },
): AsyncGenerator<any, void, undefined>;
/**
 * Credit-bounded multicast hub for diamond/multi-branch DAGs.
 * @template T
 * @param {() => AsyncIterable<T>} factory
 * @param {number} branchCount
 * @param {number} [highWaterMark]
 */
export declare function createMulticast<T>(
  factory: () => AsyncIterable<T>,
  branchCount: number,
  highWaterMark?: number,
): {
  [Symbol.asyncIterator](): AsyncGenerator<Awaited<T>, void, unknown>;
}[];
/**
 * Compile and execute a subgraph rooted at `targetIds` for a single cold pull.
 * @param {Record<string, any>} spec
 * @param {Record<string, any>} bindings
 * @param {string[]} targetIds
 * @param {{ signal: AbortSignal, batchRows: number, maxRamBytes: number, maxRecordBytes: number, atomics: Int32Array }} ctx
 */
export declare function buildExecutionGraph(
  spec: Record<string, any>,
  bindings: Record<string, any>,
  targetIds: string[],
  ctx: {
    signal: AbortSignal;
    batchRows: number;
    maxRamBytes: number;
    maxRecordBytes: number;
    atomics: Int32Array;
  },
): {
  resolveStream: (id: string) => AsyncIterable<any>;
};
