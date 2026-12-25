import { Session, type MissionGame, type Pawn } from './session';

type Result = { replies: number[]; seconds: number };
export interface GuideSpot {
  x: number;
  z: number;
  yaw: number;
}

/** A single mission keeps its original save format. A story can also resume at a chapter boundary. */
export class Journey {
  session: Session;
  index = 0;
  reward = 0;
  private trail: Result[] = [];
  guide?: GuideSpot;
  constructor(
    readonly data: MissionGame,
    readonly pawn: Pawn,
  ) {
    this.session = new Session(data, pawn);
  }
  private follow(result: Result) {
    const chapters = this.data.story!.chapters;
    const chapter = chapters[this.index],
      rule = chapter.when;
    const reward = this.reward + chapter.script.reward;
    const match =
      rule &&
      (rule.test === 'reply'
        ? result.replies.at(-1) === rule.value - 1
        : rule.test === 'seconds'
          ? result.seconds <= rule.value
          : reward >= rule.value);
    const ref = match ? rule.then : chapter.next;
    if (!ref) return false;
    const index = chapters.findIndex((c) => c.mission === ref);
    if (index <= this.index) return false;
    this.trail.push(result);
    this.reward = reward;
    this.index = index;
    const { script: mission, mix } = chapters[index];
    this.session = new Session(
      { slot: this.data.slot, revision: this.data.revision + '/' + index, mission, mix },
      this.pawn,
    );
    return true;
  }
  advance() {
    if (!this.data.story || this.session.mode !== 'complete') return false;
    return this.follow({ replies: this.session.replies, seconds: this.session.run.elapsed });
  }
  checkpoint() {
    if (!this.data.story) return this.session.checkpoint();
    const s = this.session;
    if (s.mode === 'failed' || s.mode === 'complete') throw Error('The run has ended.');
    return JSON.stringify({
      version: 2,
      revision: this.data.revision,
      chapter: this.index,
      trail: this.trail,
      guide: this.guide,
      ...(s.mode === 'play' ? { step: s.checkpoint() } : { start: this.pawn }),
    });
  }
  restore(text: string) {
    if (!this.data.story) return this.session.restore(text);
    if (text.length > 256000) return false;
    try {
      const c = JSON.parse(text);
      if (
        c?.version !== 2 ||
        c.revision !== this.data.revision ||
        !Array.isArray(c.trail) ||
        c.trail.length >= this.data.story.chapters.length
      )
        return false;
      const check = new Journey(this.data, { ...this.pawn });
      for (const result of c.trail) {
        const s = check.session;
        s.skip();
        if (!Array.isArray(result.replies)) return false;
        for (const i of result.replies) {
          if (!Number.isInteger(i) || s.mode !== 'story' || !s.dialogue?.choices[i]) return false;
          s.choose(i);
        }
        if (
          s.mode !== 'play' ||
          !Number.isFinite(result.seconds) ||
          result.seconds < 0 ||
          result.seconds >= s.run.remaining ||
          !check.follow(result)
        )
          return false;
      }
      if (check.index !== c.chapter) return false;
      const spot = c.guide;
      if (
        spot !== undefined &&
        (!this.data.story.guide ||
          ![spot.x, spot.z, spot.yaw].every((n) => Number.isFinite(n) && Math.abs(n) < 1e7))
      )
        return false;
      if (typeof c.step === 'string') {
        if (!check.session.restore(c.step)) return false;
      } else {
        if (c.step !== undefined || check.session.mode === 'play') return false;
        for (const [key, old] of Object.entries(check.pawn)) {
          const v = c.start[key];
          if (typeof old === 'boolean' ? typeof v !== 'boolean' : !Number.isFinite(v) || Math.abs(v) > 1e7)
            return false;
          Object.assign(check.pawn, { [key]: v });
        }
      }
      // Replay on the live pawn only after the complete route and its current checkpoint have passed.
      Object.assign(this.pawn, check.pawn);
      this.index = this.reward = 0;
      this.trail = [];
      this.session = new Session(this.data, this.pawn);
      for (const result of check.trail) this.follow(result);
      this.guide = spot;
      return c.step === undefined || this.session.restore(c.step);
    } catch {
      return false;
    }
  }
}
