import { describe, expect, it } from 'vitest';
import {
  CIRCLE_DRAWING,
  CROOKED_CAT_DRAWING,
  DRAWING_BUDGETS,
  DRAWING_PRESETS,
  LINE_DRAWING,
  ZIGZAG_DRAWING,
  allocateInflatedBuffers,
  buildInflatedGeometry,
  earClipPolygon,
  makeCircleStroke,
  polygonSignedArea,
  recognizeDrawing,
  type DrawingTier,
} from '../src/experimental/drawings';

describe('living drawings: stroke cleanup & shape recognition', () => {
  it('recognizes all four built-in shapes accurately', () => {
    for (const preset of DRAWING_PRESETS) {
      const r = recognizeDrawing(preset.stroke, { innerStrokes: preset.innerStrokes });
      expect(r.kind, preset.id).toBe(preset.expectedKind);
      expect(r.confidence, preset.id).toBeGreaterThan(0.5);
      expect(r.pointCount).toBeGreaterThanOrEqual(4);
    }
  });

  it('recognizes noisy hand-drawn line, circle, and zigzag strokes', () => {
    const noisyLine = Array.from({ length: 18 }, (_, i) => ({
      x: i * 10,
      y: i * 4 + Math.sin(i * 1.9) * 3.5,
    }));
    expect(recognizeDrawing(noisyLine).kind).toBe('line');

    const noisyCircle = makeCircleStroke(36, 120, 0.04);
    expect(recognizeDrawing(noisyCircle).kind).toBe('circle');

    const handZigzag = [
      { x: 0, y: 0 }, { x: 25, y: 48 }, { x: 46, y: 5 }, { x: 74, y: 52 },
      { x: 96, y: -4 }, { x: 128, y: 44 }, { x: 150, y: 8 },
    ];
    expect(recognizeDrawing(handZigzag).kind).toBe('zigzag');
  });

  it('keeps the crooked cat ears, tail bump, CCW winding, and inner face strokes', () => {
    const r = recognizeDrawing(CROOKED_CAT_DRAWING.stroke, {
      maxPoints: DRAWING_BUDGETS.phone.maxContourPoints,
      innerStrokes: CROOKED_CAT_DRAWING.innerStrokes,
    });
    expect(r.kind).toBe('closed_free');
    expect(r.closed).toBe(true);
    expect(r.details.signedArea).toBeGreaterThan(0.25);
    expect(r.innerStrokes.length).toBe(CROOKED_CAT_DRAWING.innerStrokes!.length);

    // Verify asymmetric ears survive cleanup: tall right ear stays strictly taller than left ear!
    let leftEarMaxY = -Infinity;
    let rightEarMaxY = -Infinity;
    let maxRightTailX = -Infinity;
    for (let i = 0; i < r.pointCount; i++) {
      const x = r.points[i * 2];
      const y = r.points[i * 2 + 1];
      if (x < -0.1 && y > 0.25 && y > leftEarMaxY) leftEarMaxY = y;
      if (x > 0.1 && y > 0.25 && y > rightEarMaxY) rightEarMaxY = y;
      if (y < -0.05 && y > -0.35 && x > maxRightTailX) maxRightTailX = x;
    }
    expect(rightEarMaxY).toBeGreaterThan(leftEarMaxY + 0.02);
    expect(maxRightTailX).toBeGreaterThan(0.42);
  });

  it('handles HTML canvas pixel coordinates with flipY: true', () => {
    // Flip original cat Y to simulate canvas (+Y down), then parse back with flipY: true.
    const canvasStroke = CROOKED_CAT_DRAWING.stroke.map((p) => ({ x: 120 + p.x * 160, y: 120 - p.y * 160 }));
    const r = recognizeDrawing(canvasStroke, { flipY: true });
    expect(r.kind).toBe('closed_free');
    // Right ear peak should still sit near +Y top, not upside down!
    let peakXAtTop = 0;
    let peakY = -Infinity;
    for (let i = 0; i < r.pointCount; i++) {
      const x = r.points[i * 2];
      const y = r.points[i * 2 + 1];
      if (y > peakY) {
        peakY = y;
        peakXAtTop = x;
      }
    }
    expect(peakY).toBeGreaterThan(0.45);
    expect(peakXAtTop).toBeGreaterThan(0.1);
  });

  it('survives degenerate and self-intersecting messy strokes without NaNs', () => {
    const empty = recognizeDrawing([]);
    expect(empty.pointCount).toBeGreaterThanOrEqual(4);

    // Figure-8 self-crossing loop.
    const figure8 = [
      { x: -1, y: -1 }, { x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: -1, y: -1 },
    ];
    const r = recognizeDrawing(figure8, { forceClosed: true });
    expect(r.closed).toBe(true);
    expect(r.details.signedArea).toBeGreaterThan(0);
    for (let i = 0; i < r.pointCount * 2; i++) expect(Number.isFinite(r.points[i])).toBe(true);
  });
});

describe('living drawings: inflated mesh & fixed phone budget', () => {
  it('ear-clips concave polygons with exact total area', () => {
    // Simple L-shape CCW polygon (area = 1*1 - 0.5*0.5 = 0.75).
    const lShape = new Float32Array([0, 0, 1, 0, 1, 0.5, 0.5, 0.5, 0.5, 1, 0, 1]);
    expect(polygonSignedArea(lShape, 6)).toBeCloseTo(0.75, 5);
    const tris = earClipPolygon(lShape, 6);
    expect(tris.length).toBe((6 - 2) * 3);
    let triArea = 0;
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t] * 2, b = tris[t + 1] * 2, c = tris[t + 2] * 2;
      const ar = 0.5 * ((lShape[b] - lShape[a]) * (lShape[c + 1] - lShape[a + 1]) - (lShape[b + 1] - lShape[a + 1]) * (lShape[c] - lShape[a]));
      expect(ar).toBeGreaterThan(0);
      triArea += ar;
    }
    expect(triArea).toBeCloseTo(0.75, 5);
  });

  it('keeps phone tier strictly <= 4 bodies and <= 6,000 combined triangles (fill + ink)', () => {
    const phone = DRAWING_BUDGETS.phone;
    expect(phone.maxBodies).toBeLessThanOrEqual(4);
    expect(phone.maxTotalTris).toBeLessThanOrEqual(6_000);

    // Worst-case: 4 dense crooked cats filled concurrently into the 4 phone slots.
    let combinedTris = 0;
    for (let slot = 0; slot < phone.maxBodies; slot++) {
      const dense = recognizeDrawing(CROOKED_CAT_DRAWING.stroke, {
        maxPoints: 96, // intentionally over phone cap to test hard clamping!
        innerStrokes: CROOKED_CAT_DRAWING.innerStrokes,
      });
      const mesh = buildInflatedGeometry(dense, { tier: 'phone', seed: slot });
      expect(mesh.totalTriCount).toBeLessThanOrEqual(phone.maxTrisPerBody);
      expect(mesh.vertexCount).toBeGreaterThan(12);
      expect(mesh.triCount).toBeGreaterThan(20);
      combinedTris += mesh.totalTriCount;

      // Grounded bottom at y = 0, positive thickness in +/-Z, valid finite unit normals.
      let minY = Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < mesh.vertexCount; i++) {
        const y = mesh.position[i * 3 + 1];
        const z = mesh.position[i * 3 + 2];
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
        const nl = Math.hypot(mesh.normal[i * 3], mesh.normal[i * 3 + 1], mesh.normal[i * 3 + 2]);
        const il = Math.hypot(mesh.inkNormal[i * 3], mesh.inkNormal[i * 3 + 1], mesh.inkNormal[i * 3 + 2]);
        expect(Number.isFinite(nl) && nl > 0.99 && nl < 1.01).toBe(true);
        expect(Number.isFinite(il) && il > 0.99 && il < 1.01).toBe(true);
      }
      expect(minY).toBeCloseTo(0, 3);
      expect(maxZ).toBeGreaterThan(0.08);
      expect(minZ).toBeLessThan(-0.08);
    }
    expect(combinedTris).toBeLessThanOrEqual(6_000);
  });

  it('reuses a single fixed target buffer across all four shapes and tiers with zero reallocation', () => {
    const tiers: DrawingTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
    for (const tier of tiers) {
      const target = allocateInflatedBuffers(tier);
      const posRef = target.position.buffer;
      const idxRef = target.indices.buffer;
      for (const preset of [CROOKED_CAT_DRAWING, CIRCLE_DRAWING, ZIGZAG_DRAWING, LINE_DRAWING]) {
        const rec = recognizeDrawing(preset.stroke, { maxPoints: DRAWING_BUDGETS[tier].maxContourPoints });
        const out = buildInflatedGeometry(rec, { tier }, target);
        expect(out).toBe(target);
        expect(out.position.buffer).toBe(posRef);
        expect(out.indices.buffer).toBe(idxRef);
        expect(out.totalTriCount).toBeLessThanOrEqual(DRAWING_BUDGETS[tier].maxTrisPerBody);
        for (let i = 0; i < out.triCount * 3; i++) {
          expect(out.indices[i]).toBeLessThan(out.vertexCount);
          expect(out.inkIndices[i]).toBeLessThan(out.vertexCount);
        }
      }
    }
  });
});
