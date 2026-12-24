/**
 * WGSL without a swizzle of a swizzle: `v.xy.x` is sent to the browser as `v.x`, which means the same.
 *
 * Chrome 153 refuses the pipeline on some graphics drivers (seen on an NVIDIA Quadro P1000, not on the software GPU the
 * checks run on; fixed by Chrome 159) when one component is read from a longer swizzle of a stored variable:
 * "swizzle view instruction still has usages after lowering". Whatever it was to draw is missing: Curbside's far oaks,
 * birches, spruces and maples, TETHER's whole picture on `ultra`. TSL writes one for any `fn(v.xy)` whose `fn` reads
 * `.x`, so it is taken out here, where the code is made, and not in every material.
 */
import * as THREE from 'three/webgpu';

const NESTED = /\.([xyzw]{2,4}|[rgba]{2,4})\.([xyzw]{1,4}|[rgba]{1,4})(?![\w(])/g;
/** A struct may have a member called `xy`; then `s.xy.x` isn't a swizzle of a swizzle. */
const MEMBER = /\bstruct\s+\w+\s*\{(?:[^}]*,)?\s*(?:@\w+\s*(?:\([^)]*\))?\s*)*(?:[xyzw]{2,4}|[rgba]{2,4})\s*:/;

const at = (c: string): number => Math.max('xyzw'.indexOf(c), 'rgba'.indexOf(c));

export function flattenSwizzles(code: string): string {
  if (MEMBER.test(code)) return code;
  for (;;) {
    const flat = code.replace(NESTED, (all, first: string, second: string) => {
      let out = '';
      for (const c of second) out += first[at(c)] ?? '?';
      return out.includes('?') ? all : `.${out}`;
    });
    if (flat === code) return code;
    code = flat;
  }
}

type Shaders = Record<'vertexShader' | 'fragmentShader' | 'computeShader', string | null | undefined>;
let installed = false;

/** Every shader three's WGSL builder makes from now on, on the whole page. Idempotent; false where three's internals weren't found. */
export function installFlatSwizzles(): boolean {
  if (installed) return true;
  const proto = (THREE as unknown as { WGSLNodeBuilder?: { prototype: { buildCode?(this: Shaders): void } } }).WGSLNodeBuilder?.prototype;
  const buildCode = proto?.buildCode;
  if (!proto || typeof buildCode !== 'function') {
    console.warn('[flatSwizzles] three internals not found: shader code left as three makes it');
    return false;
  }
  installed = true;
  proto.buildCode = function () {
    buildCode.call(this);
    for (const stage of ['vertexShader', 'fragmentShader', 'computeShader'] as const) {
      const code = this[stage];
      if (code) this[stage] = flattenSwizzles(code);
    }
  };
  return true;
}
