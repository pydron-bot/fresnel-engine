/**
 * Master town switch for Job 345 unified shaders across all 7 Curbside towns.
 * Strictly OFF by default (`?sharedShaders=1` enables it).
 */
export function sharedShadersOn(): boolean {
  if (typeof location === 'undefined') return false;
  return new URLSearchParams(location.search).get('sharedShaders') === '1';
}
