/**
 * Living Drawings (`fresnel-engine/experimental` -> `drawings`).
 *
 * Turns hand-drawn strokes into plump, wobbling 3D crayon bodies with a welded ink edge while
 * keeping the crookedness of the drawing. Fixed buffers (`phone`: at most 4 bodies and 6,000
 * triangles combined), two compiled TSL materials, zero runtime compiles, WebGPU + WebGL 2.
 */
export * from './strokeShapes';
export * from './inflatedMesh';
export * from './livingDrawings';
