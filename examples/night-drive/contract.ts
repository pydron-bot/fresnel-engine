/**
 * Shared contract for Night Drive (I-44 St. Louis -> Springfield, ~343 km streamed at night).
 *
 * Ownership under `examples/night-drive/`:
 *   - Lead (`feat/night-drive`): `contract.ts`, `route/`, `world/`, `light/`, `vehicles/`, `signs/`, `ui/`, `main.ts`
 *   - Engine agent (`feat/night-traffic`): `driving/`, `traffic/`, `sound/`
 *   - Studio agent (`feat/night-places`): `exits/`, `ads/`
 *
 * Never edit another owner's folder. Changes to this file must stay backwards-compatible within a
 * `CONTRACT_VERSION` major and be announced in `docs/roadmap/tether-status.md`.
 *
 * Coordinate & unit conventions:
 *   - Right-handed Y-up meters.
 *   - World positions in `RoadFrame` are IEEE-754 **doubles** (`Vec3d`); subtract a floating origin
 *     (`origin: Vec3d`) before uploading to GPU float32 buffers or `Object3D.position`.
 *   - `s`: meters along the named carriageway from St. Louis downtown (0 m) toward Springfield (~343,000 m),
 *     even on `eb` (matching `route.bin.gz`). For a ramp, `s` runs 0..length in the ramp's travel direction.
 *   - `offset`: meters **right** of the carriageway centerline when facing increasing `s` (Westbound travel).
 *     Eastbound traffic faces decreasing `s`, so its right-hand lane is negative `offset` in `eb` frame.
 *   - Light units match `light/units.ts`: candela (cd), luminance (cd/m2), illuminance (lx), pre-exposed by `uExposure`.
 *   - All brands, ads, shops, and vehicle names are invented (zero real trademarks, badges, or logos).
 */

export const CONTRACT_VERSION = '1.0.0' as const;

export type QualityTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';

/** Double-precision 3D position or direction `[x, y, z]` in meters. */
export type Vec3d = readonly [number, number, number];
/** Single-precision 3D vector `[x, y, z]`. */
export type Vec3f = readonly [number, number, number];

/** Carriageway or ramp identifier. `ramp:<exitId>:<dir>:<kind>` (e.g. `ramp:240:wb:off`, `ramp:240:wb:on`). */
export type MainWayId = 'wb' | 'eb';
export type RampId = `ramp:${string}`;
export type WayId = MainWayId | RampId;

/** Canonical place on the road network. */
export interface RoadPlace {
  /** Carriageway (`'wb'` | `'eb'`) or off/on ramp ID. */
  readonly way: WayId;
  /** Meters along `way` (0..343_000 on main ways; 0..ramp.length on ramps). */
  readonly s: number;
  /** Lateral offset in meters right of centerline (facing +s on main ways; +right in travel direction on ramps). */
  readonly offset: number;
  /** Optional 0-based lane index from the inside/left (passing) lane outward toward the right shoulder. */
  readonly lane?: number;
}

/** Exact geometric & road metadata sampled in double precision at a `RoadPlace`. */
export interface RoadFrame {
  /** World position in double-precision meters (Y-up). */
  readonly position: Vec3d;
  /** Unit forward tangent in travel direction (wb = +s, eb = -s, ramp = ramp direction). */
  readonly forward: Vec3d;
  /** Unit right vector perpendicular to `forward` and `up` (cross(forward, up)). */
  readonly right: Vec3d;
  /** Unit surface normal incorporating cross-slope bank and longitudinal grade. */
  readonly up: Vec3d;
  /** Horizontal yaw angle in radians (atan2(forward.x, forward.z)). */
  readonly heading: number;
  /** Cross-slope bank in radians (+ = right edge lower than left edge facing travel direction). */
  readonly bank: number;
  /** Longitudinal grade in radians (+ = uphill in travel direction). */
  readonly grade: number;
  /** Active lane count on this carriageway at `s`. */
  readonly lanes: number;
  /** Width of a single lane in meters (US interstate standard: 3.66 m / 12 ft). */
  readonly laneWidth: number;
  /** Width of paved right / left shoulders in meters. */
  readonly shoulderRight: number;
  readonly shoulderLeft: number;
  /** True when the station lies on a bridge deck. */
  readonly bridge: boolean;
  /** Posted speed limit in m/s (e.g. 31.29 m/s = 70 mph). */
  readonly speedLimitMps: number;
  /** Ground elevation relative to road surface Y at `offset` (negative = fill, positive = cut). */
  readonly groundDeltaY: number;
}

/** Off-ramp or on-ramp geometry joining a main carriageway to a blocked crossroad. */
export interface RampDef {
  readonly id: RampId;
  readonly exitId: string;
  readonly parentWay: MainWayId;
  readonly kind: 'off' | 'on';
  /** Station `s` where the ramp gore diverges from (off) or merges into (on) `parentWay`. */
  readonly anchorS: number;
  /** Total length in meters along the ramp centerline. */
  readonly length: number;
  readonly laneWidth: number;
  readonly speedLimitMps: number;
  /** True if the far end connects to a blocked crossroad stub. */
  readonly blockedEnd: boolean;
}

/** Exit metadata shared between `route/`, `signs/`, `exits/`, and `traffic/`. */
export interface ExitDef {
  /** Unique ID (e.g. `'247-wb'`, `'242-wb'`, `'240-wb'`, `'239-wb'`). */
  readonly id: string;
  /** Official posted exit number (e.g. `'247'`, `'240'`, `'80A-B'`). */
  readonly number: string;
  readonly way: MainWayId;
  /** Station `s` in meters along `way`. */
  readonly s: number;
  /** Interstate milepost (counting from the western Missouri line / Springfield convention). */
  readonly milepost: number;
  readonly routes: readonly string[];
  readonly destinations: readonly string[];
  readonly streets: readonly string[];
  readonly hasGas: boolean;
  readonly hasFood: boolean;
  readonly hasLodging: boolean;
  readonly ramps: readonly RampId[];
}

/** Road query service implemented by `route/` and injected into `driving/`, `traffic/`, `exits/`, and `signs/`. */
export interface RouteService {
  /** Total length of main carriageways in meters (`~343_000`). */
  readonly length: number;
  /** Active playable/streamed window `[sMin, sMax]` in meters (full route once Milestone 2 lands). */
  readonly range: readonly [number, number];
  /** Convert a `RoadPlace` to a double-precision world pose and road frame. */
  sample(place: RoadPlace): RoadFrame;
  /** Subtract floating origin from a double-precision world position into a float32 tuple. */
  toLocal(world: Vec3d, origin: Vec3d): Vec3f;
  /** Query terrain height relative to road centerline at `s` and lateral offset `offset` (-80..+80 m). */
  groundOffsetY(way: MainWayId, s: number, offset: number): number;
  /** Query bridge spans, exits, and ramps overlapping `[sMin, sMax]`. */
  exitsInRange(sMin: number, sMax: number): readonly ExitDef[];
  getExit(exitId: string): ExitDef | undefined;
  getRamp(rampId: RampId): RampDef | undefined;
  /** Named town/exit spawn presets (`mile 45` Union Exit 247, St. Clair Exit 239, etc.). */
  readonly starts: readonly { readonly id: string; readonly label: string; readonly place: RoadPlace }[];
}

// ---------------------------------------------------------------------------
// Vehicles (15+ traffic models; 4 drivable in Milestone 1+)
// ---------------------------------------------------------------------------

export type DrivableModelId = 'sedan' | 'pickup' | 'semi' | 'motorcycle';

export type VehicleModelId =
  | DrivableModelId
  | 'compact'
  | 'coupe'
  | 'crossover'
  | 'suv'
  | 'minivan'
  | 'pickup_trailer'
  | 'delivery_van'
  | 'box_truck'
  | 'coach'
  | 'rv'
  | 'day_cab'
  | 'tanker'
  | 'flatbed'
  | 'police';

export interface VehicleLightFlags {
  low: boolean;
  high: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  hazard: boolean;
  /** Optional emergency strobe bar (police). */
  emergency?: boolean;
  reverse?: boolean;
}

/** Dynamic state of one driven or traffic vehicle. */
export interface VehicleState {
  readonly id: number;
  readonly model: VehicleModelId;
  place: RoadPlace;
  /** Signed ground speed in m/s (+ forward along travel direction). */
  speed: number;
  /** Front wheel steering angle in radians (+ left, - right). */
  steer: number;
  lights: VehicleLightFlags;
  /** Articulated trailer hitch yaw offset in radians (0 for rigid vehicles). */
  trailerAngle: number;
  /** Roll/bank lean angle in radians (primary lean for motorcycles; body roll for cars/trucks). */
  lean: number;
  /** Optional drivetrain telemetry for cabin gauges & audio. */
  rpm?: number;
  gear?: number;
  throttle?: number;
  braking?: number;
  /** Optional wheel spin angle in radians. */
  wheelSpin?: number;
  /** Body paint hex color (sRGB, unbadged generic). */
  color?: number;
  /** Optional horn/siren intensity (0..1) for `sound/`. */
  horn?: number;
  siren?: number;
}

export interface VehicleWheelSpec {
  readonly name: string;
  /** Local hub offset relative to vehicle ground-center origin (`+Z` forward, `+Y` up, `+X` right). */
  readonly position: Vec3f;
  readonly radius: number;
  readonly width: number;
  readonly steerable: boolean;
  readonly driven: boolean;
  /** True if mounted on an articulated trailer child node. */
  readonly onTrailer?: boolean;
}

export type LampRole =
  | 'low_l'
  | 'low_r'
  | 'high_l'
  | 'high_r'
  | 'drl_l'
  | 'drl_r'
  | 'tail_l'
  | 'tail_r'
  | 'brake_l'
  | 'brake_r'
  | 'brake_center'
  | 'turn_fl'
  | 'turn_fr'
  | 'turn_rl'
  | 'turn_rr'
  | 'reverse_l'
  | 'reverse_r'
  | 'marker'
  | 'plate'
  | 'cabin'
  | 'strobe_r'
  | 'strobe_b';

export interface VehicleLampSpec {
  readonly role: LampRole;
  readonly position: Vec3f;
  /** Aim direction in vehicle local space (`+Z` forward). */
  readonly direction: Vec3f;
  /** Nominal luminous intensity in candela (cd) when lit. */
  readonly candela: number;
  /** Linear RGB tint. */
  readonly color: readonly [number, number, number];
  /** Physical emitter half-size in meters `[w, h]` for glare/strip shaping. */
  readonly size: readonly [number, number];
}

export interface VehicleNeedleSpec {
  readonly id: 'speed' | 'rpm' | 'fuel' | 'temp';
  /** Mesh/node name inside the hero interior model. */
  readonly nodeName: string;
  readonly pivot: Vec3f;
  readonly axis: Vec3f;
  readonly minValue: number;
  readonly maxValue: number;
  readonly minAngleRad: number;
  readonly maxAngleRad: number;
}

export interface VehicleMirrorSpec {
  readonly id: 'left' | 'right' | 'center';
  /** Mesh/node name of the reflective glass surface. */
  readonly nodeName: string;
  /** Virtual camera origin inside vehicle local space. */
  readonly position: Vec3f;
  /** Outward view direction (`-Z` rearward). */
  readonly lookDir: Vec3f;
  readonly size: readonly [number, number];
  readonly fovDeg: number;
}

export interface VehicleLodBudgets {
  /** Hero driven vehicle with full interior (target 60,000–120,000 tris on desktop). */
  readonly hero: { readonly url?: string; readonly maxTris: number };
  /** Near traffic (<= ~90 m, target ~12,000 tris). */
  readonly near: { readonly url?: string; readonly maxTris: number };
  /** Far traffic (~90–450 m, target ~1,500 tris). */
  readonly far: { readonly url?: string; readonly maxTris: number };
  /** Distance (m) past which the vehicle collapses to headlamp/taillight points only. */
  readonly pointFromMeters: number;
}

/** Static blueprint describing a vehicle class, its lamps, interior rigs, glass meshes, and LODs. */
export interface VehicleModelSpec {
  readonly id: VehicleModelId;
  readonly drivable: boolean;
  /** Overall exterior dimensions in meters: length (`Z`), width (`X`), height (`Y`). */
  readonly dimensions: { readonly length: number; readonly width: number; readonly height: number };
  readonly wheelbase: number;
  readonly massKg: number;
  /** Articulated trailer hitch offset (present on `semi`, `tanker`, `flatbed`, `pickup_trailer`). */
  readonly trailer?: {
    readonly hitchOffset: Vec3f;
    readonly length: number;
    readonly width: number;
    readonly height: number;
  };
  /** Driver's eye position in vehicle local space (`+Z` forward, `+Y` up, `+X` right). */
  readonly eyePoint: Vec3f;
  /** Optional steering wheel / handlebar mesh name & pivot for live rotation. */
  readonly steeringNode?: { readonly nodeName: string; readonly pivot: Vec3f; readonly axis: Vec3f; readonly maxLockRad: number };
  readonly wheels: readonly VehicleWheelSpec[];
  readonly lamps: readonly VehicleLampSpec[];
  readonly needles: readonly VehicleNeedleSpec[];
  readonly mirrors: readonly VehicleMirrorSpec[];
  /** Names of all transparent/reflective glass meshes (windshield, side windows, rear glass, cluster cover). */
  readonly glassNames: readonly string[];
  readonly lods: VehicleLodBudgets;
}

// ---------------------------------------------------------------------------
// Exit Places, Buildings & Ads (`exits/` & `ads/`, owned by Studio agent)
// ---------------------------------------------------------------------------

/** Worker-safe geometry buffer chunk (zero Three.js imports required inside workers). */
export interface PlaceMeshChunk {
  readonly id: string;
  /** Material palette key (`'asphalt' | 'concrete' | 'brick' | 'metal' | 'siding' | 'glass_lit' | 'glass_dark' | 'canopy' | 'roof' | 'barrier'`). */
  readonly material: string;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs?: Float32Array;
  readonly colors?: Float32Array;
  readonly indices?: Uint16Array | Uint32Array;
  readonly castShadow?: boolean;
}

/** Emissive architectural window or canopy light patch returned as lightweight data. */
export interface LitWindowSpec {
  /** Center position in the exit's local frame (meters, Y-up, relative to `origin`). */
  readonly position: Vec3f;
  /** Outward surface normal. */
  readonly normal: Vec3f;
  readonly size: readonly [number, number];
  /** Luminance in cd/m2 (e.g. warm office 8..35, fuel canopy underside 60..220). */
  readonly luminance: number;
  readonly color: readonly [number, number, number];
  /** Optional gentle pattern/flicker seed (`0..1`). */
  readonly seed?: number;
}

/** Local point or area light emitted by a service station, canopy, motel, or town streetlamp. */
export interface PlaceLightSpec {
  readonly position: Vec3f;
  readonly direction?: Vec3f;
  readonly color: readonly [number, number, number];
  /** Luminous intensity in candela (cd). */
  readonly candela: number;
  /** Full-range falloff hint in meters for culling/clustering. */
  readonly range: number;
  readonly kind: 'canopy' | 'pole' | 'sign' | 'wallpack' | 'barrier';
}

/** Non-highway painted sign face data produced by `exits/` (e.g. fuel price totem, motel sign, Glimmerjack's). */
export interface PlaceSignSpec {
  readonly id: string;
  readonly position: Vec3f;
  readonly yaw: number;
  readonly size: readonly [number, number];
  readonly ad: AdSpec;
}

/** Drawing command subset for procedural canvas/texture generation of made-up ads & business signs. */
export type AdDrawCommand =
  | { readonly op: 'rect'; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly fill: string; readonly radius?: number }
  | { readonly op: 'circle'; readonly cx: number; readonly cy: number; readonly r: number; readonly fill: string }
  | { readonly op: 'line'; readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number; readonly stroke: string; readonly width: number }
  | { readonly op: 'text'; readonly text: string; readonly x: number; readonly y: number; readonly font: string; readonly size: number; readonly color: string; readonly align?: 'left' | 'center' | 'right'; readonly letterSpacing?: number }
  | { readonly op: 'motif'; readonly kind: 'firefly' | 'coffee' | 'fuel' | 'bed' | 'pine' | 'star' | 'arrow'; readonly x: number; readonly y: number; readonly size: number; readonly color: string; readonly accent?: string };

/** Placement & visual drawing spec for one billboard, business sign, or travel-center pylon (invented brands only!). */
export interface AdSpec {
  readonly id: string;
  /** Physical sign face size in meters `[width, height]`. */
  readonly size: readonly [number, number];
  /** Backing texture aspect resolution hint in pixels `[w, h]`. */
  readonly resolution: readonly [number, number];
  /** Background color hex (`#RRGGBB`). */
  readonly background: string;
  /** Ordered procedural drawing instructions (uses bundled `signs/fonts/ads/` fonts). */
  readonly commands: readonly AdDrawCommand[];
  /** True when internally backlit or floodlit at night; false for unlit boards seen only in headlamps. */
  readonly lit: boolean;
  /** Face luminance in cd/m2 when `lit` is true (typical lit billboard: 40..160; LED totem: 150..450; dark: 0). */
  readonly luminance: number;
  /** World placement relative to route or exit anchor. */
  readonly placement:
    | { readonly kind: 'road'; readonly place: RoadPlace; readonly heightY: number; readonly yawOffset: number; readonly mount: 'billboard' | 'monopole' | 'wall' | 'post' }
    | { readonly kind: 'world'; readonly position: Vec3d; readonly heightY: number; readonly yaw: number; readonly mount: 'billboard' | 'monopole' | 'wall' | 'post' };
}

/** Worker-friendly output of `PlaceBuilder.build(exitId, tier)`. */
export interface BuiltPlace {
  readonly exitId: string;
  readonly tier: QualityTier;
  /** Double-precision anchor origin subtracted from every mesh/window/light coordinate. */
  readonly origin: Vec3d;
  readonly meshes: readonly PlaceMeshChunk[];
  readonly windows: readonly LitWindowSpec[];
  readonly lights: readonly PlaceLightSpec[];
  readonly signs: readonly PlaceSignSpec[];
  readonly ads: readonly AdSpec[];
  /** Transferable ArrayBuffers backing `meshes` for zero-copy worker transfer. */
  readonly transferables: readonly ArrayBuffer[];
  /** Releases any worker/host resources retained by this built exit. */
  dispose(): void;
}

/** Interface implemented by `exits/` (`feat/night-places`) for every streamed exit and Glimmerjack's. */
export interface PlaceBuilder {
  /** Build an exit's buildings, pads, ramp blockers, lights, lit windows, and signs (worker-safe). */
  build(exitId: string, tier: QualityTier): Promise<BuiltPlace>;
  /** Optional list of exits this builder supplies bespoke geometry for. */
  readonly supportedExits?: readonly string[];
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Streaming & HUD hooks
// ---------------------------------------------------------------------------

/** Read-only frame telemetry exported by `main.ts` for automated benchmarks & HUD diagnostics. */
export interface NightDriveTelemetry {
  readonly contractVersion: typeof CONTRACT_VERSION;
  readonly backend: 'webgpu' | 'webgl2';
  readonly tier: QualityTier;
  readonly player: RoadPlace;
  readonly speedMps: number;
  readonly streamMainThreadMs: number;
  readonly streamResidentPieces: number;
  readonly streamInFlight: number;
  readonly activeVehicles: number;
  readonly compiledPipelinesDelta: number;
  readonly draws: number;
  readonly triangles: number;
}
