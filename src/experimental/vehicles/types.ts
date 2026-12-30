/**
 * Public types for rule-based parametric vehicles (`src/experimental/vehicles/`).
 * All physical dimensions are in metres; masses in kilograms; angles in radians.
 * Output coordinates follow the engine / Three.js car frame: `+Z` forward, `+X` left, `+Y` up.
 */

export type VehicleKind =
  | 'compact'
  | 'sedan'
  | 'coupe'
  | 'crossover'
  | 'suv'
  | 'minivan'
  | 'pickup'
  | 'pickup_trailer'
  | 'delivery_van'
  | 'box_truck'
  | 'coach'
  | 'rv'
  | 'day_cab'
  | 'semi'
  | 'tanker'
  | 'flatbed'
  | 'police'
  | 'motorcycle';

export type VehicleLook = 'realistic' | 'curbside';
export type VehicleLod = 'close' | 'near' | 'traffic' | 'far';

/** Separate physical material roles emitted by the `'close'` bicubic B-spline vehicle builder (Job 165). */
export type CloseMaterialRole =
  | 'paint'
  | 'secondary'
  | 'trim'
  | 'black'
  | 'dark'
  | 'under'
  | 'satin'
  | 'chrome'
  | 'rubber'
  | 'tire'
  | 'alloy'
  | 'alloydark'
  | 'disc'
  | 'caliper'
  | 'glass'
  | 'glassdark'
  | 'lens'
  | 'lensred'
  | 'led'
  | 'lowbeam'
  | 'tail'
  | 'amber'
  | 'reflector'
  | 'mirror'
  | 'plate'
  | 'interior';

/** Parametric measurements (metres) that drive body loft, wheel arches, doors, cabin, lamps, and physics. */
export interface VehicleMeasures {
  /** Overall bumper-to-bumper length (m). */
  length: number;
  /** Overall body width excluding mirrors (m). */
  width: number;
  /** Overall roof / cargo height from ground (m). */
  height: number;
  /** Distance between primary front and rear axles (m). */
  wheelbase: number;
  /** Ratio `[0.08..0.46]` of length allocated to the hood / nose ahead of the windshield base. */
  hoodRatio: number;
  /** Ratio `[0.22..0.52]` of upper body height occupied by the greenhouse / glass. */
  glassRatio: number;
  /** Tire outer radius (m). */
  wheelRadius: number;
  /** Tire tread width (m). */
  wheelWidth: number;
  /** Underbody rocker clearance above ground (m). */
  groundClearance: number;
  /** Multiplier `[0.55..1.6]` on headlamp / taillamp sizing. */
  lampScale: number;
  /** Optional override for primary body paint (24-bit RGB hex). */
  paintHex: number;
  /** Optional secondary trim/roof/trailer paint (24-bit RGB hex). */
  secondaryHex: number;
  /** Seed controlling deterministic subtle styling variation (grille/spokes/stripe/paint/cargo load). */
  seed: number;
}

export interface VehicleAxleMeta {
  /** Longitudinal offset along `+Z` (m). */
  z: number;
  /** Half-track spacing from center to wheel center along `±X` (m). */
  halfTrack: number;
  /** Tire outer radius (m). */
  radius: number;
  /** Tire width (m). */
  width: number;
  steerable: boolean;
  driven: boolean;
  isTrailerAxle: boolean;
}

export interface VehicleSeatMeta {
  id: string;
  role: 'driver' | 'passenger' | 'rear';
  /** Seat hip point in Three.js car frame `[X, Y, Z]` (m). */
  position: [number, number, number];
}

export interface VehicleDoorMeta {
  id: string;
  side: 'left' | 'right' | 'rear';
  /** Hinge anchor `[X, Y, Z]` (m). */
  hinge: [number, number, number];
  /** Door panel longitudinal span `[zRear, zFront]` (m). */
  zSpan: [number, number];
  /** Vertical span `[yBottom, yTop]` (m). */
  ySpan: [number, number];
  alignedSeatId: string | null;
}

export interface VehicleLampSpec {
  id: VehicleKind;
  headLamps: [number, number, number][];
  tailLamps: [number, number, number][];
  /** Upper clearance & marker lamps `[X, Y, Z, isRed]`. */
  markers: [number, number, number, boolean][];
  /** Optional emergency strobe positions `[X, Y, Z, isBlue]`. */
  emergency: [number, number, number, boolean][];
}

export interface VehicleMeshArrays {
  positions: Float32Array;
  normals: Float32Array;
  /** Linear sRGB vertex colors `[r, g, b]` per vertex. */
  colors: Float32Array;
  indices: Uint32Array;
  triangleCount: number;
}

export interface VehicleMetadata {
  massKg: number;
  axles: VehicleAxleMeta[];
  collisionBox: {
    center: [number, number, number];
    halfExtents: [number, number, number];
  };
  seats: VehicleSeatMeta[];
  driverEye: [number, number, number];
  doors: VehicleDoorMeta[];
  mirrors: [number, number, number][];
  glassBounds: {
    min: [number, number, number];
    max: [number, number, number];
  };
  /** True iff every wheel sits clear of the lower fender/rocker opening. */
  wheelClearanceOk: boolean;
}

export interface WheelRange {
  /** First vertex and exclusive end in combined, independent of the index order. */
  first: number;
  end: number;
  axle: number;
  /** Brake calipers follow steering only. */
  spin: boolean;
}

export interface GeneratedVehicle {
  /** Present on vehicles built by the rule generator. */
  wheelRanges?: WheelRange[];
  kind: VehicleKind;
  look: VehicleLook;
  lod: VehicleLod;
  seed: number;
  measures: VehicleMeasures;
  /** Opaque chassis, wheels, interior, trim, and lamps — single-draw ready. */
  body: VehicleMeshArrays;
  /** Separate glass shell so renderers can draw translucent windows revealing the plain interior. */
  glass: VehicleMeshArrays;
  /** Combined single-buffer mesh (`body` + dark tinted `glass`) for 1-draw distant traffic. */
  combined: VehicleMeshArrays;
  /** Optional per-material meshes emitted only on `'close'` LOD so viewers can apply clearcoat, trim & glass shaders directly. */
  closeParts?: Partial<Record<CloseMaterialRole, VehicleMeshArrays>>;
  lamps: VehicleLampSpec;
  metadata: VehicleMetadata;
}

export interface VehiclePreset {
  kind: VehicleKind;
  label: string;
  category: 'passenger' | 'utility' | 'heavy' | 'two_wheel';
  isTrailerRig: boolean;
  measures: VehicleMeasures;
  curbsidePaintHex: number;
  curbsideSecondaryHex: number;
  massKg: number;
  ranges: {
    length: [number, number];
    width: [number, number];
    height: [number, number];
    wheelbase: [number, number];
    wheelRadius: [number, number];
  };
}
