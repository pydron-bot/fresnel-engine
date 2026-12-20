import { decodeAsset, encodeAsset, verifyAsset } from '../../src/experimental/worldAssets';
import { extractGlbMetadata, type GlbAssetMetadata } from '../../src/experimental/assetMetadata';

export interface Prepare {
  source: ArrayBuffer | string;
  expected?: string;
  encode?: boolean;
}
export interface Prepared {
  id: string;
  data: ArrayBuffer;
  metadata: GlbAssetMetadata;
  text?: string;
}
export interface Simplify {
  positions: Float32Array;
  indices: Uint32Array;
}
export async function prepare({ source, expected, encode }: Prepare): Promise<Prepared> {
  const data = typeof source === 'string' ? decodeAsset(source, expected) : source;
  const id = await verifyAsset(data, expected);
  return { id, data, metadata: extractGlbMetadata(data), text: encode ? encodeAsset(data) : undefined };
}
