/** The picture's tone curve and grade. */
import { createAgxGradeUniforms } from 'fresnel-engine';

/** A firm curve with a little warmth in the lights and blue in the shade; the world sets the exposure by the light in the sky. */
export const grade = createAgxGradeUniforms({ exposure: 0.3, contrast: 1.06, saturation: 1.06, darkSaturation: 1.12, violetShadows: 0.35, roseHighlights: 0.8, pinkMids: 0 });
