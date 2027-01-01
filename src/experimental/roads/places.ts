/**
 * Places along a road (`src/experimental/roads/places.ts`): which is built, which is let go of, and in whose numbers the
 * scene is drawn. A town's shaders, colliders and streets count from its own middle, and a graphics chip counts in
 * floats. So the scene always stands in one place's numbers, and changes to the next one's between two frames, on the
 * open road, where neither can be seen. Nothing jumps: everything on the road moves by the same step.
 */
export interface RoadPlace {
  readonly id: string;
  /** Its own zero, in the road's numbers, m. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** All of it lies within this of there, m. */
  readonly reach: number;
}

export interface RoadPlacesOptions {
  /** Nothing further away than this can be seen: the haze has it, m. */
  sight: number;
  /** How long a place takes to be built beside the game, s: guessed before the first (default 20), measured after that. */
  takes?: number;
  /** Begun so much sooner than that asks for (default 1.6). */
  spare?: number;
  /** Let go of so much further away than it is seen, m (default 250). */
  keep?: number;
  /** Far from every place the scene still doesn't get further from its zero than this, m (default 4000). */
  roam?: number;
}

export type PlaceState = 'gone' | 'building' | 'there';

export interface RoadPlaceNow {
  readonly place: RoadPlace;
  /** How far its nearest edge is, m: 0 inside. */
  far: number;
  state: PlaceState;
  /** It can be seen, and the scene stands in its numbers. */
  seen: boolean;
}

export class RoadPlaces {
  readonly places: readonly RoadPlaceNow[];
  /** What the scene counts from: take this off everything on the road. */
  readonly zero = { x: 0, y: 0, z: 0 };
  /** How far everything that stays in the scene (a camera, a car, dust) has to be moved after the last `update`. */
  readonly shift = { x: 0, y: 0, z: 0 };
  /** Times the zero has changed. */
  shifts = 0;
  /** Seconds a place takes, as far as is known. */
  takes: number;
  readonly sight: number;
  private readonly spare: number;
  private readonly keep: number;
  private readonly roam: number;

  /**
   * @param build Begin a place. When it stands, call {@link done}.
   * @param drop Let go of one, built or only begun.
   */
  constructor(places: readonly RoadPlace[], options: RoadPlacesOptions, private readonly build: (place: RoadPlace) => void, private readonly drop: (place: RoadPlace) => void) {
    this.sight = options.sight;
    this.takes = options.takes ?? 20;
    this.spare = options.spare ?? 1.6;
    this.keep = options.keep ?? 250;
    this.roam = options.roam ?? 4000;
    if (!(this.sight > 0 && this.takes >= 0 && this.keep >= 0 && this.roam > 0)) throw new RangeError('RoadPlaces: `sight` and the other numbers must be positive');
    this.places = places.map((place) => ({ place, far: Infinity, state: 'gone', seen: false }));
    places.forEach((a, i) => places.slice(i + 1).forEach((b) => {
      const gap = Math.hypot(a.x - b.x, a.z - b.z) - a.reach - b.reach;
      if (gap < 2 * this.sight) throw new Error(`RoadPlaces: ${a.id} and ${b.id} are ${Math.round(gap)} m apart, and could be seen at the same time. It takes ${Math.ceil(2 * this.sight)}: a longer road, or thicker haze`);
    }));
  }

  /** Once a frame, with where the player is in the road's numbers and how fast they go, m/s. True: `zero` has changed. */
  update(x: number, y: number, z: number, speed: number): boolean {
    if (!Number.isFinite(x + y + z + speed)) throw new RangeError('RoadPlaces: the player is nowhere');
    const lead = Math.max(0, speed) * this.takes * this.spare;
    let near: RoadPlaceNow | null = null;
    for (const p of this.places) {
      p.far = Math.max(0, Math.hypot(p.place.x - x, p.place.z - z) - p.place.reach);
      if (!near || p.far < near.far) near = p;
      // Whoever turns round in between keeps what is begun: it goes only once it is further off than where it began.
      if (p.state === 'gone' && p.far < this.sight + lead) { p.state = 'building'; this.build(p.place); }
      else if (p.state !== 'gone' && p.far > this.sight + this.keep + lead) { p.state = 'gone'; this.drop(p.place); }
    }
    const { zero, shift } = this, off = Math.hypot(zero.x - x, zero.z - z), round = (v: number, to: number): number => Math.round(v / to) * to;
    let to: { x: number; y: number; z: number } = zero;
    // In sight of one, in its numbers. In between in the nearest one's, once it is clearly nearer than what is counted
    // from now, and far from all of them in round ones.
    if (near && near.far < this.sight) to = near.place;
    else if (near && Math.hypot(near.place.x - x, near.place.z - z) < Math.min(off - 400, this.roam)) to = near.place;
    else if (off > this.roam) to = { x: round(x, 1000), y: round(y, 100), z: round(z, 1000) };
    for (const p of this.places) p.seen = p.far < this.sight && p.state === 'there';
    shift.x = zero.x - to.x;
    shift.y = zero.y - to.y;
    shift.z = zero.z - to.z;
    if (!shift.x && !shift.y && !shift.z) return false;
    zero.x = to.x;
    zero.y = to.y;
    zero.z = to.z;
    this.shifts++;
    return true;
  }

  /** It stands, after so many seconds: the next is begun as much ahead as that asks for. */
  done(id: string, seconds?: number): void {
    const p = this.places.find((q) => q.place.id === id);
    if (!p) throw new Error(`RoadPlaces: no place ${id}`);
    if (p.state !== 'building') return;
    p.state = 'there';
    if (seconds !== undefined && Number.isFinite(seconds)) this.takes = Math.max(1, seconds);
  }

  /** The place that ought to be seen and isn't there yet: the player must be held up. */
  get late(): RoadPlace | null {
    return this.places.find((p) => p.far < this.sight && p.state !== 'there')?.place ?? null;
  }
}
