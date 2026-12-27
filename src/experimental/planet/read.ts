import type { Texture } from 'three/webgpu';
import { texture } from 'three/tsl';

/** A texture as it is, without smaller copies: the planet's have none. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const read = (t: Texture, uv: any): any => (texture(t, uv) as any).level(0);
