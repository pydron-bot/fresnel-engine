import * as T from 'three/webgpu';
import { pictureLoader } from '../../../src/index';
import type { PlacedDecalAtlas } from '../../../src/experimental/decals';
import { keys, sizes, titles } from '../../studio/decals/document';
import marks from '../../studio/decals/marks.webp?url';
import normal from '../../studio/decals/normal.webp?url';
import roughness from '../../studio/decals/roughness.webp?url';
import phoneColor from './marks-phone.webp?url&no-inline';
import phoneNormal from './normal-phone.webp?url&no-inline';
import phoneRoughness from './roughness-phone.webp?url&no-inline';

export { titles };

export async function streetPictures(phone: boolean, color = marks) {
  const urls = phone ? [phoneColor, phoneNormal, phoneRoughness] : [color, normal, roughness];
  const atlas: PlacedDecalAtlas = {
    id: 'studio-marks',
    rows: 4,
    cols: 6,
    albedo: urls[0],
    normal: urls[1],
    roughness: urls[2],
    entries: keys.map((id, i) => ({
      id,
      col: i % 6,
      row: Math.floor(i / 6),
      defaultSize: [sizes[i], sizes[i], 0.3],
    })),
  };
  const loader = pictureLoader({ once: true });
  const loaded = await Promise.allSettled(urls.map((url) => loader.loadAsync(url)));
  const dispose = () => {
    for (const result of loaded) if (result.status === 'fulfilled') result.value.dispose();
  };
  const [albedo, bump, rough] = loaded.map((result, i) => {
    if (result.status === 'rejected') {
      dispose();
      throw new Error('Could not load street marks: ' + urls[i]);
    }
    result.value.anisotropy = phone ? 2 : 8;
    return result.value;
  });
  albedo.colorSpace = T.SRGBColorSpace;
  return { atlas, albedo, normal: bump, roughness: rough, dispose };
}
