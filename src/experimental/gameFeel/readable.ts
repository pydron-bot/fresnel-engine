const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const light = (hex: number): number => 0.2126 * linear(((hex >> 16) & 255) / 255) + 0.7152 * linear(((hex >> 8) & 255) / 255) + 0.0722 * linear((hex & 255) / 255);

/**
 * How well one colour stands out from another by its lightness alone, 1 (not at all) to 21 (black on white): also for
 * those who can't tell the hues apart. Take both from the picture, not from the material, since light changes them. What
 * can be picked up, climbed or hurts should have 3 or more against what is behind it; words 4.5.
 */
export function contrastRatio(a: number, b: number): number {
  const x = light(a), y = light(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export interface GaugeLights {
  /** How bright each light is, 0 to 1, the first one last to go out. */
  lights: number[];
  /** True in the last quarter: time for another colour. */
  low: boolean;
}

/**
 * A bar as a row of lights on the thing itself: health on a backpack, rounds on the gun, petrol on the dashboard.
 * `value` 0 to 1; the light at the edge is partly lit. As long as anything is left, the first light never goes out.
 */
export function gaugeLights(value: number, count: number): GaugeLights {
  const v = Math.min(1, Math.max(0, value || 0)), lights = Array.from({ length: count }, (_, i) => Math.min(1, Math.max(0, v * count - i)));
  if (v > 0 && count > 0) lights[0] = Math.max(lights[0], 0.35);
  return { lights, low: v <= 0.25 };
}
