/** The picture's tone curve and grade. */
import { createAgxGradeUniforms } from 'fresnel-engine';

/** A firm curve with a little warmth in the lights and blue in the shade; the world sets the exposure by the hour. */
export const grade = createAgxGradeUniforms({ exposure: 0.43, contrast: 1.12, saturation: 1.06, darkSaturation: 1.12, violetShadows: 0.35, roseHighlights: 0.8, pinkMids: 0 });
