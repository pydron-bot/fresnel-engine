/**
 * Skeletal Animation State Machine (`AnimationStateMachine`) for Fresnel Engine (`v2.9.0`):
 *  - Wraps `THREE.AnimationMixer` with smooth cross-fade transitions (`fadeTo`), per-state playback speed,
 *    looping vs one-shot states with automatic return-to-idle (`nextState`), and normalized clip event callbacks
 *    (footsteps, weapon hit-frames, muzzle sync, vocal barks).
 */
import * as THREE from 'three';
import { Animator } from './animator';
import type { AnimGraph, AnimParams } from './graph';
import type { AnimLibrary } from './motion';

export interface AnimEventDef {
  /** Normalized time in `[0, 1]` when the callback fires during clip playback. */
  at: number;
  name: string;
  onTrigger: (stateName: string, eventName: string) => void;
}

export interface AnimStateOptions {
  loop?: boolean;
  speed?: number;
  fadeSec?: number;
  /** Optional state to transition into automatically when a one-shot clip completes. */
  nextState?: string;
}

interface StateEntry {
  action: THREE.AnimationAction;
  clip: THREE.AnimationClip;
  events: AnimEventDef[];
  loop: boolean;
  nextState: string | null;
}

export class AnimationStateMachine {
  /**
   * Bind a Studio graph to a named rig. Graphs use the layered Animator, so there is
   * no second mixer overwriting the pose. Drive animator.set/go, then call update.
   * With AnimCharacter, use its update/write instead to include foot IK and travel.
   */
  static fromGraph<P extends AnimParams>(root: THREE.Object3D, library: AnimLibrary, graph: AnimGraph<P>) {
    const animator = new Animator(library, graph);
    const bones = library.skeleton.bind(root);
    return {
      animator,
      bones,
      update(dt: number) {
        animator.update(dt);
        library.skeleton.write(animator.pose, bones);
      },
    };
  }

  readonly mixer: THREE.AnimationMixer;
  private readonly states = new Map<string, StateEntry>();
  private current: string | null = null;
  private prevNormTime = 0;
  /** True until the first `update()` after entering a state, so `at = 0` events fire exactly once on entry. */
  private freshState = false;

  constructor(root: THREE.Object3D, clips: readonly THREE.AnimationClip[] = []) {
    this.mixer = new THREE.AnimationMixer(root);
    for (const clip of clips) {
      this.registerClip(clip.name, clip);
    }
  }

  registerClip(name: string, clip: THREE.AnimationClip, opts: AnimStateOptions = {}): this {
    const action = this.mixer.clipAction(clip);
    const loop = opts.loop ?? true;
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    if (opts.speed !== undefined) action.timeScale = opts.speed;
    this.states.set(name, {
      action,
      clip,
      events: [],
      loop,
      nextState: opts.nextState ?? null,
    });
    return this;
  }

  hasState(name: string): boolean {
    return this.states.has(name);
  }

  get activeState(): string | null {
    return this.current;
  }

  /** Subscribe a callback at normalized progress `at ∈ [0, 1]` of a state's clip (e.g., footstep at `0.25` & `0.75`). */
  addEvent(stateName: string, at: number, eventName: string, onTrigger: (state: string, ev: string) => void): this {
    const entry = this.states.get(stateName);
    if (entry) {
      entry.events.push({ at: Math.max(0, Math.min(1, at)), name: eventName, onTrigger });
    }
    return this;
  }

  /** Smoothly cross-fade to `name` (`fadeSec = 0` performs an instant snap for fighting-game hitstop/moves). */
  fadeTo(name: string, opts: AnimStateOptions = {}): boolean {
    const next = this.states.get(name);
    if (!next) return false;
    const loop = opts.loop ?? next.loop;
    if (this.current === name && loop) return true;

    const fade = Math.max(0, opts.fadeSec ?? 0.14);
    const prev = this.current ? this.states.get(this.current) : null;

    next.loop = loop;
    next.nextState = opts.nextState ?? next.nextState;
    next.action.reset();
    next.action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.action.clampWhenFinished = !loop;
    if (opts.speed !== undefined) next.action.timeScale = opts.speed;
    next.action.setEffectiveWeight(1);
    next.action.play();

    if (prev && prev !== next) {
      if (fade > 0.001) {
        prev.action.crossFadeTo(next.action, fade, false);
      } else {
        prev.action.stop();
      }
    }

    this.current = name;
    this.prevNormTime = 0;
    this.freshState = true;
    return true;
  }

  /** Advance mixer by `dt`, fire crossed normalized clip events, and handle one-shot `nextState` transitions. */
  update(dt: number): void {
    this.mixer.update(dt);
    if (!this.current) return;
    const entry = this.states.get(this.current);
    if (!entry) return;

    const dur = Math.max(1e-4, entry.clip.duration);
    const norm = entry.loop ? (entry.action.time % dur) / dur : Math.min(1, entry.action.time / dur);

    const prev = this.prevNormTime;
    const stateName = this.current;
    if (this.freshState) {
      // First sample of this state: closed interval [0, norm] so `at = 0` fires exactly once on entry.
      this.freshState = false;
      for (const ev of entry.events) {
        if (ev.at <= norm) ev.onTrigger(stateName, ev.name);
      }
    } else if (norm !== prev) {
      // Half-open (prev, norm]: a clamped one-shot or a zero-dt frame (norm === prev) never re-fires.
      const wrapped = entry.loop && norm < prev;
      for (const ev of entry.events) {
        const crossed = wrapped
          ? ev.at > prev || ev.at <= norm // (prev, 1] then [0, norm] on loop wrap
          : ev.at > prev && ev.at <= norm;
        if (crossed) ev.onTrigger(stateName, ev.name);
      }
    }
    // A callback may have switched state (fadeTo resets prevNormTime / freshState): don't clobber it.
    if (this.current !== stateName || this.freshState) return;
    this.prevNormTime = norm;

    if (!entry.loop && entry.nextState && entry.action.time >= dur - 1e-4) {
      this.fadeTo(entry.nextState, { fadeSec: 0.12 });
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.states.clear();
    this.current = null;
  }
}
