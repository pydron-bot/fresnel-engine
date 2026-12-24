/** The game's files keep names in capitals, as the original's signs had them. The interface sets them as words. */

/** Names kept in capitals for the original's signs, set in a sentence: "PAY 'N' SPRAY CARD" → "Pay 'n' spray card". */
export function sentence(text: string): string {
  if (text !== text.toUpperCase()) return text;
  const lower = text.toLowerCase().replace(/\b(smg|c4|suv|hp|vip)\b/g, (w) => w.toUpperCase());
  return lower.replace(/^\W*[a-z]/, (c) => c.toUpperCase());
}

/** A district or a person as the maps' files spell them, set as a name: "GLASS HEIGHTS" → "Glass Heights". */
export const properName = (name: string): string =>
  name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()) : name;
