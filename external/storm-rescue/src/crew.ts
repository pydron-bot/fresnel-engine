/** From the story to the people in it: where they wait at each stage, and when they set out for the boat. No graphics. */
import * as THREE from 'three';
import { HumanoidFrame } from 'fresnel-engine/characters';
import type { Boarding, Call, Edge, Passenger } from './boarding';
import * as L from './layout';
import type { PersonId } from './people';
import type { Hold, Story } from './story';

const UP = new THREE.Vector3(0, 1, 0);

export class Crew {
  readonly calls = new Map<PersonId, Call>();
  /** Ida's dinghy, as it floats. */
  readonly dinghy = new HumanoidFrame();
  private readonly platform: Edge[];
  private readonly gunwale: Edge;
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();

  /** `wreck` is the trawler's world matrix, kept up to date by whoever moves her. */
  constructor(private readonly boarding: Boarding, private readonly wreck: THREE.Matrix4, private readonly get: (id: PersonId) => Passenger) {
    // The lighthouse's landing stage: out over the water to the west and the north.
    const stage = (x: number, z: number, yaw: number, half: number): Edge => ({
      frame: new HumanoidFrame().set(new THREE.Vector3(x, STAGE, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw)), half, floor: 0, ground: () => STAGE,
    });
    const { x, z } = L.LIGHT_LANDING;
    this.platform = [stage(x + 2 - L.JETTY_HALF, z + 10.6, -Math.PI / 2, 1.9), stage(x + 2, z + 8, Math.PI, 1.3)];
    this.gunwale = { frame: new HumanoidFrame(), half: 1.5, floor: -0.6, ground: (gx, gz) => this.deck(gx, gz) };
  }

  /** The Solveig's low side between the net drum and the deckhouse, where her crew wait: she lies over on the rock. */
  private trawl(): void {
    const f = this.gunwale, yaw = L.TRAWLER.yaw;
    f.frame.set(this.v.set(-2.68, 1.82, -4.1).applyMatrix4(this.wreck), this.q.setFromAxisAngle(UP, yaw - Math.PI / 2));
    f.floor = this.deck(this.v.x + Math.cos(yaw) * 0.3, this.v.z - Math.sin(yaw) * 0.3) - this.v.y;
  }
  /** Straight up from (x, z) to the plane of her deck. */
  private deck(x: number, z: number): number {
    const e = this.wreck.elements, d = 0.98;
    return e[5] * d + e[13] - (e[4] * (x - e[4] * d - e[12]) + e[6] * (z - e[6] * d - e[14])) / e[5];
  }

  /** The nearest dry beach just above the swash, spaced along the shore. */
  private beach(h: L.Spot, isle: L.Spot, i: number): L.Spot {
    const bearing = Math.atan2(h.x - isle.x, h.z - isle.z) + (i - 1) * 0.14;
    for (let r = 44; r > 2; r -= 0.5) {
      const x = isle.x + Math.sin(bearing) * r, z = isle.z + Math.cos(bearing) * r;
      if (L.heightAt(x, z) > 0.72) return { x, z };
    }
    return isle;
  }

  /** A new stage, or a checkpoint taken up again (after {@link Boarding.clear}). */
  arrange(story: Story): void {
    const { boarding } = this;
    // Whoever is still climbing in goes on with it.
    for (const id of story.aboard) {
      const p = this.get(id);
      if (!p.boarded) boarding.seated(p);
    }
    for (const h of story.holds) {
      h.people.forEach((id, i) => {
        const p = this.get(id);
        if (story.stage === 'ida') boarding.adrift(p, h.x, h.z, this.dinghy);
        else if (story.stage === 'adrift') boarding.adrift(p, h.x, h.z);
        else if (story.stage === 'wreck') {
          this.trawl();
          const at = this.v.set(-1.75 + (i % 2) * 0.45, 1, -3.95 + i * 0.9).applyMatrix4(this.wreck);
          boarding.stand(p, at.x, this.deck(at.x, at.z), at.z, L.TRAWLER.yaw - Math.PI / 2, [this.gunwale]);
        } else if (story.stage === 'edda') boarding.stand(p, L.LIGHT_LANDING.x + 1.4, STAGE, L.LIGHT_LANDING.z + 8.9, -2, this.platform);
        else {
          const at = this.beach(h, L.ISLES[1], i);
          boarding.stand(p, at.x, L.footing(at.x, at.z), at.z, Math.atan2(h.x - at.x, h.z - at.z));
        }
      });
    }
  }

  /** Every frame: who should be on their way, and who waves. */
  call(story: Story, boat: L.Spot, speed: number, time: number): void {
    if (story.stage === 'wreck') this.trawl();
    for (const id of this.calls.keys()) if (!story.holds.some((h) => h.people.includes(id))) this.calls.delete(id);
    for (const h of story.holds) for (let i = 0; i < h.people.length; i++) this.one(h, h.people[i], i, story, boat, Math.abs(speed), time);
  }

  private one(h: Hold, id: PersonId, i: number, story: Story, boat: L.Spot, speed: number, time: number): void {
    let c = this.calls.get(id);
    if (!c) this.calls.set(id, (c = { x: 0, z: 0, come: false, left: 0, wave: false }));
    const { home } = this.get(id), held = story.active === h, beach = story.stage === 'teeth', stage = story.stage === 'edda';
    const d = Math.hypot(boat.x - h.x, boat.z - h.z);
    // Where to go if she leaves again: back to the beach, or stay by whatever floats.
    c.x = beach ? home.x : h.x;
    c.z = beach ? home.z : h.z;
    c.left = Math.max(0, 1 - h.progress) * h.seconds + i * h.seconds;
    // Off the wreck one at a time, and never into a breaking set.
    const free = story.stage !== 'wreck' || (i === 0 && (story.rogueIn === null || story.rogueIn < -4));
    // It is a long way from a beach or down off the steps, so those start early. Once on their way they come, unless she leaves.
    const near = c.come ? h.radius + 16 : i ? h.radius : h.radius + (beach ? 19 : stage ? 25 : story.stage === 'wreck' ? 14 : 5);
    c.come = free && d < near && (c.come || speed < (story.stage === 'wreck' ? 9 : 5) || (i === 0 && (beach || stage))) && (c.come || i === 0 || held);
    c.wave = d < 150 && Math.sin(time * 0.35 + home.x + id.length) > -0.2;
  }
}

/** Half her length between the rounded ends, and how far from her keel something that floats beside her has its middle:
 * room for whoever is in the water between them. */
const KEEL = 3.1, CLEAR = 4;
/** What floats makes way for the boat rather than lie under her: `at` is moved out from under her side or her bow. */
export function fendOff(at: L.Spot, boat: L.Placed, dt: number): void {
  const s = Math.sin(boat.yaw), c = Math.cos(boat.yaw), x = at.x - boat.x, z = at.z - boat.z;
  const along = THREE.MathUtils.clamp(x * s + z * c, -KEEL, KEEL), dx = x - s * along, dz = z - c * along, d = Math.hypot(dx, dz);
  if (d >= CLEAR) return;
  const push = Math.min((CLEAR - d) * 3, 6) * dt;
  // Right under her keel: out to one side.
  at.x += (d > 1e-3 ? dx / d : c) * push;
  at.z += (d > 1e-3 ? dz / d : -s) * push;
}

/** The lighthouse's landing stage over the water, as {@link L.footing} has it. */
const STAGE = 1.5;
