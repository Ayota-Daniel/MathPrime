/**
 * Runtime memory model of the R4.7 catalogue, shared with the compiler so that
 * a catalogue that compiles is always loadable by CatalogueGenerator.
 */
export const MAX_ESTIMATED_BYTES = 1_600_000;
/** UTF-16 storage of the embedded shard strings plus their keys. */
export const encodedCatalogueBytes = (payload: Record<string, string>, keyCount: number): number =>
  Object.values(payload).reduce((sum, shard) => sum + shard.length * 2, 0) + keyCount * 96;
/** String storage plus a conservative multiplier for decoded objects and arrays. */
export const decodedShardBytes = (shard: string): number => shard.length * 14;
