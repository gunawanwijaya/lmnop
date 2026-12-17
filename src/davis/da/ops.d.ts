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
