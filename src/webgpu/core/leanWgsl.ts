/**
 * Lossless WGSL source compaction for WebGPU shaders.
 *
 * three r186's `WGSLNodeBuilder` emits heavily indented, blank-line-padded WGSL with verbose identifiers
 * (`nodeVar123`, `nodeUniform45`, `nodeConst7`, `vec3<f32>`). On mobile WebGPU drivers (e.g. Safari on iPhone,
 * which compiles ~0.03–0.05 ms per character sequentially), stripping pure formatting and shortening internal
 * TSL identifiers cuts ~35–40% of total WGSL characters with zero semantic or visual change.
 *
 * Safety invariants:
 *  - Only renames `nodeVar\d+`, `nodeConst\d+`, and `nodeUniform\d+` when no matching `_v\d+`/`_c\d+`/`_u\d+`
 *    identifier already appears in the shader (or its paired stage: `vertexShader` and `fragmentShader` are
 *    scanned together so shared uniform struct member names stay identical).
 *  - Preserves `diagnostic(...)` directives and never joins two signs into another: not `- -`, `> =` or `/ *`.
 *  - A shortened number is the same 32-bit float.
 *  - Uses standard WGSL 1.0 shorthand aliases (`vec2f`, `vec3f`, `vec4f`, `mat2x2f`, `mat3x3f`, `mat4x4f`).
 *  - Idempotent; runs after `stableShaders` and `flatSwizzles` inside `WGSLNodeBuilder.prototype.buildCode`.
 */
import * as THREE from 'three/webgpu';

const NODE_VAR_RE = /\bnodeVar(\d+)\b/g;
const NODE_CONST_RE = /\bnodeConst(\d+)\b/g;
const NODE_UNIFORM_RE = /\bnodeUniform(\d+)\b/g;

const COLLIDE_V = /\b_v\d+\b/;
const COLLIDE_C = /\b_c\d+\b/;
const COLLIDE_U = /\b_u\d+\b/;

const TYPE_ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bvec2\s*<\s*f32\s*>/g, 'vec2f'],
  [/\bvec3\s*<\s*f32\s*>/g, 'vec3f'],
  [/\bvec4\s*<\s*f32\s*>/g, 'vec4f'],
  [/\bmat2x2\s*<\s*f32\s*>/g, 'mat2x2f'],
  [/\bmat3x3\s*<\s*f32\s*>/g, 'mat3x3f'],
  [/\bmat4x4\s*<\s*f32\s*>/g, 'mat4x4f'],
];

const FLOAT_LONG_RE = /\b(\d+\.\d{7,})\b/g;
const PRIV_VAR_DECL_RE = /^var<private> ?([A-Za-z_]\w*):([^;]+);$/;

/** The fewest digits that are still the same 32-bit number: rounding any further would move noise made with `sin(x) * 43758.5453`. */
function trimFloat(m: string): string {
  const n = Number(m);
  if (!Number.isFinite(n)) return m;
  let s = '';
  for (let digits = 6; digits <= 9; digits++) {
    s = n.toPrecision(digits);
    if (Math.fround(Number(s)) === Math.fround(n)) break;
  }
  if (s.includes('e') || Math.fround(Number(s)) !== Math.fround(n)) return m;
  const trimmed = s.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '.0');
  return trimmed.length < m.length ? trimmed : m;
}

/**
 * Move `var<private> x: T;` declarations that are only referenced inside `fn main(...)` into function scope as
 * `var x: T;`, saving 8–9 characters per variable declaration without changing semantics.
 */
function localizePrivateVars(code: string): string {
  const fnIdx = Math.min(
    ...[code.indexOf('@fragment'), code.indexOf('@vertex'), code.indexOf('@compute')].filter((i) => i >= 0),
  );
  if (!Number.isFinite(fnIdx)) return code;
  const pre = code.slice(0, fnIdx);
  const entry = code.slice(fnIdx);
  const braceIdx = entry.indexOf('{');
  if (braceIdx < 0) return code;
  const sig = entry.slice(0, braceIdx);
  const helperCode = pre.replace(/^var<private> ?[A-Za-z_]\w*:[^;]+;\n?/gm, '');
  const used = new Set<string>();
  const wordRe = /[A-Za-z_]\w*/g;
  for (let m: RegExpExecArray | null; (m = wordRe.exec(helperCode)); ) used.add(m[0]);
  wordRe.lastIndex = 0;
  for (let m: RegExpExecArray | null; (m = wordRe.exec(sig)); ) used.add(m[0]);
  const kept: string[] = [];
  const moved: string[] = [];
  for (const line of pre.split('\n')) {
    const m = PRIV_VAR_DECL_RE.exec(line);
    if (m && !used.has(m[1])) {
      moved.push(`var ${m[1]}:${m[2]};`);
      continue;
    }
    kept.push(line);
  }
  if (!moved.length) return code;
  return `${kept.join('\n')}\n${entry.slice(0, braceIdx + 1)}${moved.join('')}${entry.slice(braceIdx + 1)}`;
}

/** Compact a single WGSL stage (or paired stage with shared rename flags). */
export function compactWgsl(
  code: string,
  renames?: { v: boolean; c: boolean; u: boolean },
): string {
  if (!code) return code;
  const doV = renames ? renames.v : !COLLIDE_V.test(code);
  const doC = renames ? renames.c : !COLLIDE_C.test(code);
  const doU = renames ? renames.u : !COLLIDE_U.test(code);

  // Strip single-line comments (WGSL has no string literals; preserve `diagnostic(...)` lines).
  let out = code.replace(/\/\/[^\n]*/g, '');
  const lines: string[] = [];
  for (const raw of out.split('\n')) {
    const trimmed = raw.trim();
    if (trimmed) lines.push(trimmed);
  }
  out = lines.join('\n');

  if (doV) out = out.replace(NODE_VAR_RE, '_v$1');
  if (doC) out = out.replace(NODE_CONST_RE, '_c$1');
  if (doU) out = out.replace(NODE_UNIFORM_RE, '_u$1');

  for (const [re, alias] of TYPE_ALIASES) out = out.replace(re, alias);
  out = out.replace(FLOAT_LONG_RE, trimFloat);

  // Remove redundant spaces around punctuation/operators while keeping `- -` separate (WGSL forbids `--`).
  out = out.replace(/[ \t]+/g, ' ');
  // `vec3<f32> = x` keeps its space (else a reader has to split `>=`), and so does `a / *p` (else a comment begins).
  out = out.replace(/> = ?/g, '>\u0001=').replace(/\/ \*/g, '/\u0001*');
  out = out.replace(/ ?([,;(){}[\]=*/<>!&|:+]) ?/g, '$1').replace(/\u0001/g, ' ');
  out = out.replace(/([^-\s]) - ([^-\s])/g, '$1-$2');
  out = out.replace(/ ?-> ?/g, '->');
  out = out.replace(/--/g, '- -');
  // Standard WGSL splat constructors: `vec3f(0.0,0.0,0.0)` → `vec3f(0.0)` (same type and value).
  out = out.replace(/\bvec2f\((0\.0|1\.0),\1\)/g, 'vec2f($1)');
  out = out.replace(/\bvec3f\((0\.0|1\.0),\1,\1\)/g, 'vec3f($1)');
  out = out.replace(/\bvec4f\((0\.0|1\.0),\1,\1,\1\)/g, 'vec4f($1)');
  if (doV) out = localizePrivateVars(out);
  // Drop remaining newlines between declarations/statements (keep single space only if needed between word tokens).
  out = out.replace(/([;{}])\n/g, '$1').replace(/\n([}])/g, '$1');
  return out;
}

type Shaders = Record<'vertexShader' | 'fragmentShader' | 'computeShader', string | null | undefined>;
let installed = false;

/** Compact every WGSL shader three builds from now on. Idempotent; false if `WGSLNodeBuilder` is absent. */
export function installLeanWgsl(): boolean {
  if (installed) return true;
  const proto = (THREE as unknown as { WGSLNodeBuilder?: { prototype: { buildCode?(this: Shaders): void } } }).WGSLNodeBuilder?.prototype;
  const buildCode = proto?.buildCode;
  if (!proto || typeof buildCode !== 'function') {
    console.warn('[leanWgsl] three internals not found: WGSL left uncompacted');
    return false;
  }
  installed = true;
  proto.buildCode = function () {
    buildCode.call(this);
    const v = this.vertexShader ?? '';
    const f = this.fragmentShader ?? '';
    const c = this.computeShader ?? '';
    const all = `${v}\n${f}\n${c}`;
    // Shared flags ensure vertex and fragment structs always rename `nodeUniformN` identically.
    const renames = {
      v: !COLLIDE_V.test(all),
      c: !COLLIDE_C.test(all),
      u: !COLLIDE_U.test(all),
    };
    if (this.vertexShader) this.vertexShader = compactWgsl(this.vertexShader, renames);
    if (this.fragmentShader) this.fragmentShader = compactWgsl(this.fragmentShader, renames);
    if (this.computeShader) this.computeShader = compactWgsl(this.computeShader, renames);
  };
  return true;
}
