import { suspendWhenHidden } from '../../../src/audio/lifecycle';
import { ProceduralMusicEngine } from '../../../src/audio/musicEngine';
import type { MusicDef } from '../../../src/audio/musicTypes';
import {
  DIRECTOR_CUE_LIMIT,
  DIRECTOR_VOICE_RATE,
  DIRECTOR_VOICE_SECONDS,
  directorCueStarts,
  directorEffects,
  directorSubtitle,
  validateSound,
  type DirectorCue,
  type DirectorPhase,
  type DirectorSound,
} from '../../../src/experimental/directorSound';
import { readMusic } from '../../../src/experimental/sceneMusic';
import { button, input, pick, row, tag } from './ui';
import { draftKey } from '../../../tools/editor/music/files';

async function importClip(file: File) {
  if (file.size > 3 * 1024 * 1024) throw Error('Choose an audio file under 3 MiB.');
  // Convert once on import so the game can seek synchronously, even on a different browser.
  const decoder = new OfflineAudioContext(1, 1, DIRECTOR_VOICE_RATE);
  const clip = await decoder.decodeAudioData(await file.arrayBuffer());
  if (!clip.length || clip.duration > DIRECTOR_VOICE_SECONDS) throw Error('Trim the clip to 12 seconds or less.');
  const channels = Array.from({ length: clip.numberOfChannels }, (_, i) => clip.getChannelData(i));
  const bytes = new Uint8Array(clip.length * 2);
  const samples = new DataView(bytes.buffer);
  for (let i = 0; i < clip.length; i++) {
    let sample = 0;
    for (const ch of channels) sample += ch[i];
    samples.setInt16(2 * i, Math.round(32767 * Math.max(-1, Math.min(1, sample / channels.length))), true);
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return {
    voice: { name: file.name.slice(0, 120), pcm: btoa(binary) },
    duration: Math.ceil(clip.duration * 100) / 100,
  };
}

function readSamples(data: string) {
  const bytes = atob(data);
  const samples = new Float32Array(bytes.length / 2);
  for (let i = 0; i < samples.length; i++) {
    const value = bytes.charCodeAt(2 * i) + bytes.charCodeAt(2 * i + 1) * 256;
    samples[i] = (value >= 32768 ? value - 65536 : value) / 32768;
  }
  return samples;
}

/** Mark trimmed samples so an author can see how much of a spoken line the opening will play. */
function waveform(cue: DirectorCue, data: string, remaining: number) {
  const samples = readSamples(data);
  const seconds = samples.length / DIRECTOR_VOICE_RATE;
  const audible = Math.max(0, Math.min(seconds, cue.duration, remaining));
  const canvas = tag('canvas');
  canvas.width = 512;
  canvas.height = 60;
  const label = audible.toFixed(2) + ' s of ' + seconds.toFixed(2) + ' s in opening';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const step = samples.length / 256;
    for (let x = 0; x < 256; x++) {
      let peak = 0;
      for (let i = Math.floor(x * step); i < (x + 1) * step; i++) peak = Math.max(peak, Math.abs(samples[i]));
      const h = Math.max(1, Math.round(peak * 30));
      ctx.fillStyle = x * step < audible * DIRECTOR_VOICE_RATE ? '#86ecda' : '#b07b54';
      ctx.fillRect(x * 2, 30 - h, 2, 2 * h);
    }
  }
  const box = tag('div');
  box.append(canvas, tag('small', label));
  return box;
}

// Generate one-shot samples with their own envelope. Like recorded lines these can be
// trimmed, interrupted and resumed from the correct offset after a seek or pause.
function effectClip(ctx: AudioContext, effect: DirectorCue['effect']) {
  const clip = ctx.createBuffer(1, DIRECTOR_VOICE_RATE, DIRECTOR_VOICE_RATE);
  const samples = clip.getChannelData(0);
  const wave = (cycles: number) => Math.sin(2 * Math.PI * cycles);
  for (let i = 0; i < samples.length; i++) {
    const t = i / DIRECTOR_VOICE_RATE;
    const envelope = Math.min(1, t * 200, (1 - t) * 30);
    if (effect === 'chime') {
      samples[i] = 0.19 * envelope * Math.exp(-4 * t) * (wave(t * 660) + wave(t * 990) * 0.6);
    } else if (effect === 'radio') {
      const local = t % 0.115;
      samples[i] =
        t < 0.23
          ? 0.12 * Math.min(1, local * 350) * Math.exp(-38 * local) * wave(local * (t < 0.115 ? 1244 : 932))
          : 0;
    } else if (effect === 'impact') {
      samples[i] =
        envelope *
        (0.62 * Math.exp(-6 * t) * wave(48 * t + 8 * (1 - Math.exp(-30 * t))) +
          0.23 * Math.exp(-26 * t) * (Math.random() * 2 - 1));
    }
  }
  return clip;
}

export class DirectorAudio {
  private level = 0.55;
  private fx = 1;
  levels(music: number, sfx: number) {
    if (this.level !== music) this.music?.setVolume(music, 0.05);
    this.level = music;
    this.fx = sfx;
  }
  private pan?: StereoPannerNode;
  private distance?: GainNode;
  private firstBar = 0;
  /** The bar currently sounding, counted from the transport's start, not the scheduler's lookahead. */
  bar() {
    if (!this.music || !this.ctx || !this.score) return 0;
    return (
      this.firstBar +
      Math.floor(Math.max(0, this.music.stepAt(this.ctx.currentTime)) / (this.score.barSteps ?? 16))
    );
  }
  /** Camera-space offset in metres. Only spoken and effect cues share this bus. */
  spatial(right: number, forward: number) {
    const c = this.ctx;
    if (!c || !this.output || !c.createStereoPanner) return;
    if (!this.pan) {
      this.pan = c.createStereoPanner();
      this.distance = c.createGain();
      this.pan.connect(this.distance).connect(this.output);
    }
    const r = Math.hypot(right, forward);
    this.pan.pan.setTargetAtTime(right / Math.max(1, r), c.currentTime, 0.03);
    this.distance!.gain.setTargetAtTime(1 / Math.max(1, r / 4), c.currentTime, 0.03);
  }
  private ctx?: AudioContext;
  private output?: DynamicsCompressorNode;
  private unbind?: () => void;
  private score?: MusicDef;
  private music?: ProceduralMusicEngine;
  private fading?: ProceduralMusicEngine;
  private current?: DirectorSound;
  private previous?: number;
  private readonly decoded = new WeakMap<NonNullable<DirectorCue['voice']>, AudioBuffer>();
  private readonly effects = new Map<DirectorCue['effect'], AudioBuffer>();
  private readonly voices = new Set<AudioBufferSourceNode>();

  /** Call synchronously from a trusted tap. Captions work even when Web Audio is unavailable. */
  unlock(): void {
    if (typeof AudioContext === 'undefined') return;
    try {
      if (!this.ctx) {
        const c = new AudioContext();
        const output = c.createDynamicsCompressor();
        output.threshold.value = -12;
        output.ratio.value = 8;
        output.connect(c.destination);
        this.unbind = suspendWhenHidden(c);
        this.ctx = c;
        this.output = output;
      }
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    } catch {
      /* A browser can deny audio while another application holds the device. */
    }
  }

  play(sound: DirectorSound, phase: DirectorPhase, seconds: number, startBar = 0): string {
    const caption = phase === 'intro' ? directorSubtitle(sound, seconds) : '';
    const c = this.ctx;
    if (!c || !this.output) return caption;
    if (this.current !== sound) {
      this.stop();
      this.current = sound;
    }
    const score = phase === 'pressure' ? (sound.pressure ?? sound.drive) : sound[phase];
    if (this.score !== score) {
      this.fading?.dispose();
      this.fading = this.music;
      this.fading?.stop(0.35);
      this.score = score;
      this.firstBar = startBar;
      this.music = score
        ? new ProceduralMusicEngine(c, this.output, () => score, this.level, 0.35, true, { startBar })
        : undefined;
    }
    if (phase !== 'intro') {
      if (this.previous !== undefined) this.stopCues();
      return '';
    }
    if (this.previous !== undefined && (seconds < this.previous || seconds - this.previous > 0.4)) this.stopCues();
    if (seconds !== this.previous) {
      for (const cue of directorCueStarts(sound, this.previous, seconds)) {
        if (cue.level === 0) continue;
        const offset = seconds - cue.at;
        if (cue.voice) {
          let clip = this.decoded.get(cue.voice);
          if (!clip) {
            const samples = readSamples(cue.voice.pcm);
            clip = c.createBuffer(1, samples.length, DIRECTOR_VOICE_RATE);
            clip.copyToChannel(samples, 0);
            this.decoded.set(cue.voice, clip);
          }
          this.start(c, clip, cue, offset);
        }
        if (cue.effect !== 'none' && offset < 1) {
          const clip = this.effects.get(cue.effect) ?? effectClip(c, cue.effect);
          this.effects.set(cue.effect, clip);
          this.start(c, clip, cue, offset);
        }
      }
      this.previous = seconds;
    }
    return caption;
  }

  private start(c: AudioContext, clip: AudioBuffer, cue: DirectorCue, offset: number) {
    const level = cue.level * this.fx;
    const length = Math.min(clip.duration, cue.duration) - offset;
    if (length <= 0) return;
    const source = c.createBufferSource();
    source.buffer = clip;
    const gain = c.createGain();
    const now = c.currentTime;
    gain.gain.setValueAtTime(level, now);
    gain.gain.setValueAtTime(level, now + Math.max(0, length - 0.01));
    gain.gain.linearRampToValueAtTime(0, now + length);
    source.connect(gain);
    gain.connect(this.pan ?? this.output!);
    source.onended = () => {
      this.voices.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    this.voices.add(source);
    source.start(now, offset, length);
  }
  private stopCues() {
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
    this.previous = undefined;
  }
  stop(): void {
    this.stopCues();
    this.music?.dispose();
    this.fading?.dispose();
    this.fading = this.music = undefined;
    this.current = this.score = undefined;
  }
  dispose(): void {
    this.stop();
    this.unbind?.();
    this.unbind = undefined;
    this.pan?.disconnect();
    this.distance?.disconnect();
    this.pan = undefined;
    this.distance = undefined;
    this.output?.disconnect();
    this.output = undefined;
    if (this.ctx) void this.ctx.close().catch(() => {});
    this.ctx = undefined;
  }
}

/** Editors use an isolated preview bus. Leaving the panel also stops any audition. */
function preview(
  container: HTMLElement,
  sound: DirectorSound,
  phase: DirectorPhase,
  seconds: number,
  length: number,
) {
  const b = button('Listen', () => {
    if (b.textContent === 'Stop') {
      stopSoundPreview();
      return;
    }
    stopSoundPreview();
    const audio = new DirectorAudio();
    audio.unlock();
    audio.play(sound, phase, seconds);
    b.textContent = 'Stop';
    const release = () => {
      audio.dispose();
      b.textContent = 'Listen';
      clearTimeout(timeout);
      observer.disconnect();
      releasePreview = undefined;
    };
    const observer = new MutationObserver(() => {
      if (!container.isConnected) release();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timeout = setTimeout(release, 1000 * length);
    releasePreview = release;
  });
  return b;
}
let releasePreview: (() => void) | undefined;
export function stopSoundPreview() {
  releasePreview?.();
}

export function soundPanel(
  root: HTMLElement,
  sound: DirectorSound,
  change: (next: DirectorSound) => void,
  seek: (sec: number) => void,
  duration: number,
): void {
  const section = tag('section', '', 'ds-mix');
  const status = tag('p', '', 'ds-warning');
  status.setAttribute('role', 'alert');
  const report = (error: unknown) => {
    status.textContent = error instanceof Error ? error.message : String(error);
    status.scrollIntoView({ block: 'nearest' });
  };
  const edit = (apply: (next: DirectorSound) => void) => {
    try {
      const next = structuredClone(sound);
      apply(next);
      validateSound(next);
      change(next);
    } catch (error) {
      report(error);
    }
  };
  const occupied = new TextEncoder().encode(JSON.stringify(sound)).length;
  section.append(
    tag('h3', 'Adaptive score'),
    tag('p', 'Attach a snapshot of the current Studio music draft to each phase. Pressure falls back to Drive.'),
    status,
  );
  const open = tag('a', 'Open Music ↗');
  open.href = './music.html';
  open.target = '_blank';
  open.rel = 'noopener';
  section.append(row(open, tag('small', Math.ceil(occupied / 1024) + ' / 1536 KiB')));
  for (const phase of ['intro', 'drive', 'pressure'] as const) {
    const track = sound[phase];
    const title = phase === 'intro' ? 'Opening' : phase === 'drive' ? 'Drive' : 'Pressure';
    const strip = tag('div', '', 'ds-strip');
    const controls = row(
      button('Attach draft', () =>
        edit((next) => {
          const data = localStorage.getItem(draftKey);
          if (!data) throw Error('Save a draft in Music first.');
          next[phase] = readMusic(data);
        }),
      ),
    );
    if (track) {
      controls.append(
        preview(section, { ...sound, cues: [] }, phase, 0, 12),
        button('Clear', () => edit((next) => delete next[phase])),
      );
    }
    strip.append(
      tag('strong', title),
      tag('span', track?.name ?? (phase === 'pressure' && sound.drive ? 'Use Drive' : 'Silent')),
      controls,
    );
    section.append(strip);
  }
  const add = button(
    '+ Cue',
    () =>
      edit((next) => {
        const end = next.cues.reduce((last, c) => Math.max(last, c.at + c.duration), 0);
        const at = end < duration ? Math.round(end * 100) / 100 : 0;
        next.cues.push({
          at,
          duration: Math.max(0.05, Math.min(2, duration - at)),
          subtitle: '',
          effect: 'radio',
          level: 0.8,
        });
      }),
    '',
    sound.cues.length >= DIRECTOR_CUE_LIMIT,
  );
  section.append(
    row(tag('h3', 'Opening cues'), add),
    tag('p', 'Import a short recording (up to 12 s). Duration trims playback. Later captions take priority.'),
  );
  sound.cues.forEach((cue, index) => {
    const card = tag('div', '', 'ds-strip');
    const update = (patch: Partial<DirectorCue>) => edit((next) => Object.assign(next.cues[index], patch));
    const which = 'Cue ' + (index + 1);
    const subtitle = tag('textarea');
    subtitle.value = cue.subtitle;
    subtitle.placeholder = 'Subtitle or spoken line';
    subtitle.maxLength = 240;
    subtitle.rows = 2;
    subtitle.setAttribute('aria-label', which + ' subtitle');
    subtitle.onchange = () => update({ subtitle: subtitle.value.trim() });
    const level = input('Gain %', Math.round(cue.level * 100), (v) => update({ level: v / 100 }));
    const effect = pick(
      'Effect',
      cue.effect,
      directorEffects.map((id) => [id, id[0].toUpperCase() + id.slice(1)]),
      (v) => update({ effect: v as DirectorCue['effect'] }),
    );
    const timing = row(
      input('Start (s)', cue.at, (v) => update({ at: v })),
      input('Length (s)', cue.duration, (v) => update({ duration: v })),
    );
    for (const el of timing.querySelectorAll('input')) el.step = '0.01';
    const remove = button('Remove', () => edit((next) => next.cues.splice(index, 1)));
    const heading = row(
      tag('strong', which),
      button('Locate', () => seek(Math.min(duration, cue.at))),
      remove,
    );
    card.append(heading, subtitle, timing, row(effect, level));
    if (cue.at + cue.duration > duration)
      card.append(
        tag(
          'small',
          cue.at >= duration ? 'Starts after the opening.' : 'Cut short at the end of the opening.',
          'ds-warning',
        ),
      );
    const file = tag('input');
    file.type = 'file';
    file.accept = 'audio/*';
    file.hidden = true;
    file.setAttribute('aria-label', which + ' voice clip');
    const attach = button(cue.voice ? 'Replace clip' : 'Import voice', () => file.click());
    const notice = tag('small', cue.voice?.name);
    file.onchange = async () => {
      const audio = file.files?.[0];
      if (!audio) return;
      file.value = '';
      attach.disabled = true;
      notice.textContent = 'Reading clip…';
      try {
        const { voice, duration } = await importClip(audio);
        // The mission or cue may have changed while the browser was decoding the file.
        if (card.isConnected) {
          notice.textContent = cue.voice?.name ?? '';
          update({ voice, duration: Math.max(duration, cue.duration) });
        }
      } catch (error) {
        notice.textContent = 'Cannot read clip. ' + (error instanceof Error ? error.message : 'Try a WAV file.');
      } finally {
        attach.disabled = false;
      }
    };
    const actions = row(attach, file);
    if (cue.voice) actions.append(button('Detach', () => edit((next) => delete next.cues[index].voice)));
    if (cue.voice || cue.effect !== 'none')
      actions.append(preview(section, { cues: [cue] }, 'intro', cue.at, Math.min(12, cue.duration)));
    card.append(actions, notice);
    if (cue.voice) card.append(waveform(cue, cue.voice.pcm, duration - cue.at));
    section.append(card);
  });
  root.append(section);
}
