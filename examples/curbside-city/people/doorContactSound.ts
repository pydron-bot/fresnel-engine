/**
 * Car door contact sounds (`DoorContactSound`) for Job 300:
 * distinct short procedural WebAudio voices when an opening car door meets a
 * `metal_post`, `wooden_fence`, or `wall`.
 *
 * Design guarantees:
 *  - Strictly one short voice at a time (new hit cancels/replaces any prior voice; 140 ms cooldown).
 *  - Well below speech level (`gain <= 0.18 * sfxVol`), ducked further (`× 0.35`) while dialogue/barks play.
 *  - Zero new render pass, zero audio file downloads, zero GPU memory, zero persistent buffers.
 */

export type DoorContactMaterial = 'metal_post' | 'wooden_fence' | 'wall';

export interface DoorContactHit {
  material: DoorContactMaterial;
  x: number;
  z: number;
}

export interface DoorContactStats {
  playCount: number;
  lastMaterial: DoorContactMaterial | null;
  activeVoices: number;
  maxConcurrentVoices: number;
  duckedCount: number;
  lastPeakGain: number;
}

/** Well below speech (`citySounds` voice gain 1.7) and general SFX (~1.0+). */
export const DOOR_CONTACT_MAX_GAIN = 0.18;
/** Extra attenuation while speech/barks/scanner lines are active. */
export const DOOR_CONTACT_SPEECH_DUCK = 0.35;
/** Minimum spacing between two contact voices, seconds. */
const COOLDOWN_SEC = 0.14;
/** Door must be open past this angle (rad) before checking outer-edge contact. */
export const DOOR_CONTACT_MIN_ANGLE = 0.08;

const METAL_POST_RE = /lamp|pole|post|signal|hydrant|meter|bollard|sign/i;
const WOOD_FENCE_RE = /fence|rail|bench|wood|crate|planter|picket/i;

/** Map a map-prop kind string to its door contact surface, or `null` if soft/unrelated. */
export function classifyDoorProp(kind: string): DoorContactMaterial | null {
  if (METAL_POST_RE.test(kind)) return 'metal_post';
  if (WOOD_FENCE_RE.test(kind)) return 'wooden_fence';
  return null;
}

/** Reusable hit object to avoid per-frame allocations while a door swings. */
const SCRATCH_HIT: DoorContactHit = { material: 'wall', x: 0, z: 0 };

/**
 * Probe world-space outer-edge sample points along a swinging door against nearby props and solid walls.
 * Returns a reused hit record or `null` when clear.
 */
export function probeDoorContact(
  points: readonly { readonly x: number; readonly z: number }[],
  propsNear: (x: number, z: number) => readonly { readonly kind: string; readonly x: number; readonly z: number }[] | undefined,
  wallHit: (x: number, z: number, radius: number) => boolean,
): DoorContactHit | null {
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const props = propsNear(pt.x, pt.z);
    if (props) {
      for (let j = 0; j < props.length; j++) {
        const p = props[j];
        const mat = classifyDoorProp(p.kind);
        if (!mat) continue;
        const reach = mat === 'metal_post' ? 0.45 : 0.95;
        const dx = p.x - pt.x;
        const dz = p.z - pt.z;
        if (dx * dx + dz * dz <= reach * reach) {
          SCRATCH_HIT.material = mat;
          SCRATCH_HIT.x = pt.x;
          SCRATCH_HIT.z = pt.z;
          return SCRATCH_HIT;
        }
      }
    }
    if (wallHit(pt.x, pt.z, 0.14)) {
      SCRATCH_HIT.material = 'wall';
      SCRATCH_HIT.x = pt.x;
      SCRATCH_HIT.z = pt.z;
      return SCRATCH_HIT;
    }
  }
  return null;
}

interface SynthSpec {
  readonly durationSec: number;
  readonly mainHz: number;
  readonly endHz: number;
  readonly overtoneHz: number;
  readonly overtoneRatio: number;
  readonly wave: OscillatorType;
  readonly gainScale: number;
}

/** Distinct acoustic signatures for all three contact surfaces (duration 120–200 ms). */
export const DOOR_CONTACT_SPECS: Readonly<Record<DoorContactMaterial, SynthSpec>> = {
  // Hollow steel post: bright, slightly inharmonic ringing clink.
  metal_post: {
    durationSec: 0.20,
    mainHz: 640,
    endHz: 620,
    overtoneHz: 1490,
    overtoneRatio: 0.55,
    wave: 'triangle',
    gainScale: 1.0,
  },
  // Split-rail / wooden fence: warm mid-low hollow knock.
  wooden_fence: {
    durationSec: 0.135,
    mainHz: 215,
    endHz: 142,
    overtoneHz: 465,
    overtoneRatio: 0.35,
    wave: 'sine',
    gainScale: 0.95,
  },
  // Masonry / concrete wall: deadened low dull thump.
  wall: {
    durationSec: 0.12,
    mainHz: 102,
    endHz: 56,
    overtoneHz: 190,
    overtoneRatio: 0.22,
    wave: 'sine',
    gainScale: 0.9,
  },
};

/**
 * Single-voice, speech-ducked procedural contact sound player reusing Curbside's existing `AudioContext`.
 */
export class DoorContactSound {
  private activeStop: (() => void) | null = null;
  private activeVoices = 0;
  private maxConcurrentVoices = 0;
  private playCount = 0;
  private duckedCount = 0;
  private lastPeakGain = 0;
  private lastMaterial: DoorContactMaterial | null = null;
  private cooldownUntil = 0;
  private speechUntil = 0;
  private touching = false;

  constructor(
    private readonly getContext: () => AudioContext | null,
    private readonly getSfxVolume: () => number,
    private readonly getOutput: () => AudioNode | null = () => getContext()?.destination ?? null,
  ) {}

  /** Inform the player that speech/barks/scanner dialogue is playing for `seconds`. */
  noteSpeech(seconds: number): void {
    const ctx = this.getContext();
    if (!ctx || seconds <= 0) return;
    const until = ctx.currentTime + seconds;
    if (until > this.speechUntil) this.speechUntil = until;
  }

  /** Rearm edge detection (call when the door closes or moves clear of obstacles). */
  reset(): void {
    this.touching = false;
  }

  /**
   * Process one swinging-door contact probe.
   * Fires only on the rising edge (clear → touching) while the door is opening.
   */
  observeContact(hit: DoorContactHit | null, opening: boolean): boolean {
    if (!hit) {
      this.touching = false;
      return false;
    }
    if (this.touching || !opening) return false;
    this.touching = true;
    return this.play(hit.material);
  }

  /**
   * Play one short contact voice immediately (cancelling any active prior voice).
   * Returns `true` if a voice started.
   */
  play(material: DoorContactMaterial): boolean {
    const ctx = this.getContext();
    const out = this.getOutput();
    const sfx = Math.max(0, Math.min(1, this.getSfxVolume()));
    if (!ctx || !out || sfx <= 0 || ctx.state === 'closed') return false;

    const now = ctx.currentTime;
    if (now < this.cooldownUntil) return false;

    // Strictly one short voice at a time: end any prior voice before spawning the new one.
    this.stopActive();

    const spec = DOOR_CONTACT_SPECS[material];
    const ducked = now < this.speechUntil;
    const peakGain = Math.min(
      DOOR_CONTACT_MAX_GAIN,
      DOOR_CONTACT_MAX_GAIN * sfx * spec.gainScale * (ducked ? DOOR_CONTACT_SPEECH_DUCK : 1),
    );
    if (peakGain <= 1e-4) return false;

    const end = now + spec.durationSec;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    gain.connect(out);

    const oscA = ctx.createOscillator();
    oscA.type = spec.wave;
    oscA.frequency.setValueAtTime(spec.mainHz, now);
    oscA.frequency.exponentialRampToValueAtTime(spec.endHz, end);
    oscA.connect(gain);

    const oscB = ctx.createOscillator();
    oscB.type = 'sine';
    oscB.frequency.setValueAtTime(spec.overtoneHz, now);
    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(spec.overtoneRatio, now);
    oscB.connect(overGain);
    overGain.connect(gain);

    let stopped = false;
    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      try { oscA.stop(); } catch { /* already stopped */ }
      try { oscB.stop(); } catch { /* already stopped */ }
      try { oscA.disconnect(); } catch { /* ignore */ }
      try { oscB.disconnect(); } catch { /* ignore */ }
      try { overGain.disconnect(); } catch { /* ignore */ }
      try { gain.disconnect(); } catch { /* ignore */ }
      if (this.activeStop === cleanup) this.activeStop = null;
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };

    oscA.onended = cleanup;
    this.activeStop = cleanup;
    this.activeVoices = 1;
    this.maxConcurrentVoices = Math.max(this.maxConcurrentVoices, this.activeVoices);
    this.playCount++;
    if (ducked) this.duckedCount++;
    this.lastPeakGain = peakGain;
    this.lastMaterial = material;
    this.cooldownUntil = now + COOLDOWN_SEC;

    oscA.start(now);
    oscB.start(now);
    oscA.stop(end + 0.005);
    oscB.stop(end + 0.005);
    return true;
  }

  private stopActive(): void {
    const fn = this.activeStop;
    this.activeStop = null;
    fn?.();
  }

  get stats(): DoorContactStats {
    return {
      playCount: this.playCount,
      lastMaterial: this.lastMaterial,
      activeVoices: this.activeVoices,
      maxConcurrentVoices: this.maxConcurrentVoices,
      duckedCount: this.duckedCount,
      lastPeakGain: this.lastPeakGain,
    };
  }

  dispose(): void {
    this.stopActive();
    this.touching = false;
  }
}
