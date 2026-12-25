/** Reading a file somebody else may have made: a map or a profile. Without the game, so a tool can use it. */
function validateValue(value: unknown, depth = 0): void {
  if (depth > 24) throw Error('Data is nested too deeply.');
  if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER))
    throw Error('Invalid number.');
  if (typeof value === 'string' && /[<>]/.test(value)) throw Error('Markup is not supported.');
  if (typeof value === 'object' && value) {
    for (const [key, child] of Object.entries(value)) {
      if (['constructor', '__proto__', 'prototype'].includes(key) || /[<>]/.test(key))
        throw Error('Invalid data field.');
      validateValue(child, depth + 1);
    }
  }
}
export function readJson(text: string) {
  if (text.length > 2_000_000) throw Error('File exceeds 2 MB.');
  const raw = JSON.parse(text);
  validateValue(raw);
  return raw;
}
