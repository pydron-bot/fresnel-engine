import { newProjectId, parseProjectRef, projectRef } from '../../../src/experimental/projectManifest';
import type { GameProject } from '../../../src/experimental/projectStore';
import type { MusicDef } from '../../../src/audio/musicTypes';
import { deskKind, slot, strip, wave, type DeskFile, type SoundRef } from './document';
import { songSource, type Sources } from './audio';

/** Keep dropped audio out of undo records. Only an explicit Save commits
 * the recordings still in use, in the same transaction as the mix. */
export class DeskProject {
  readonly buffers: Sources = new Map();
  readonly names = new Map<SoundRef, string>();
  private readonly uploads = new Map<SoundRef, ArrayBuffer>();
  private original?: string;
  private saved = '';
  file: DeskFile = { version: 1, tracks: [] };
  private previous: string[] = [];
  private next: string[] = [];
  constructor(
    readonly project: GameProject,
    private id?: string,
  ) {
    for (const [key, a] of Object.entries(project.manifest.assets))
      if (a.kind === 'audio') this.names.set(projectRef('audio', key), a.name);
    for (const [key, d] of Object.entries(project.manifest.documents))
      if (d.kind === 'music') this.names.set(projectRef('music', key), d.name);
    this.saved = JSON.stringify(this.file);
  }
  get dirty() {
    return JSON.stringify(this.file) !== this.saved;
  }
  get undoable() {
    return !!this.previous.length;
  }
  get redoable() {
    return !!this.next.length;
  }
  record(before: string) {
    if (JSON.stringify(this.file) === before) return;
    this.previous.push(before);
    if (this.previous.length > 64) this.previous.shift();
    this.next = [];
  }
  step(redo: boolean) {
    const was = (redo ? this.next : this.previous).pop();
    if (was) {
      (redo ? this.previous : this.next).push(JSON.stringify(this.file));
      this.file = JSON.parse(was);
    }
  }
  async open(c: BaseAudioContext) {
    if (!this.id) return;
    this.original = this.project.manifest.documents[this.id].hash;
    this.file = await this.project.read<DeskFile>(this.id);
    deskKind.check(this.file);
    // Earlier sessions may have omitted unchanged controls. Restore defaults
    // before calculating the echo/reverb duration for playback and export.
    for (const track of this.file.tracks)
      for (const effect of track.rack) {
        const defaults = slot(effect.name);
        effect.values = { ...defaults.values, ...effect.values };
        if (defaults.mode !== undefined) effect.mode ??= defaults.mode;
      }
    this.saved = JSON.stringify(this.file);
    const missing: string[] = [];
    for (const t of this.file.tracks)
      try {
        await this.load(c, t.source);
      } catch {
        missing.push(this.names.get(t.source) ?? 'Missing recording');
      }
    if (missing.length)
      throw Error('Could not load ' + missing.join(', ') + '. Remove or restore the missing sounds.');
  }
  private async load(c: BaseAudioContext, ref: SoundRef) {
    if (this.buffers.has(ref)) return;
    const from = parseProjectRef(ref)!;
    const audio =
      from.kind === 'music'
        ? songSource(await this.project.read<MusicDef>(from.id))
        : await c.decodeAudioData((await this.project.asset(from.id)).slice(0));
    this.buffers.set(ref, audio);
  }
  async add(c: BaseAudioContext, source: File | SoundRef) {
    if (this.file.tracks.length >= 32) throw Error('A mix holds up to 32 channels.');
    let ref: SoundRef;
    if (typeof source === 'string') {
      ref = source;
      await this.load(c, ref);
    } else {
      if (source.size > 64 * 1024 * 1024) throw Error('Choose a file under 64 MB.');
      const buffer = await c.decodeAudioData(await source.arrayBuffer());
      if (buffer.duration > 300 || buffer.length * 4 + 44 > 64 * 1024 * 1024)
        throw Error('Use up to five minutes and 64 MB of stereo PCM.');
      ref = projectRef('audio', newProjectId('a'));
      this.buffers.set(ref, buffer);
      this.names.set(ref, source.name.slice(0, 80) || 'Recording');
      this.uploads.set(ref, wave(buffer));
    }
    const before = JSON.stringify(this.file);
    this.file.tracks.push(strip(ref));
    this.record(before);
  }
  async save() {
    const snapshot = structuredClone(this.file);
    deskKind.check(snapshot);
    await this.project.refresh();
    if (this.id && this.project.manifest.documents[this.id]?.hash !== this.original)
      throw Error('This mix changed elsewhere. Reopen it before saving.');
    let id = this.id;
    const outcome = await this.project.commit('Save sound mix', async (d) => {
      const stored = structuredClone(snapshot);
      for (const t of stored.tracks) {
        const wav = this.uploads.get(t.source);
        if (wav) t.source = projectRef('audio', await d.addAsset('audio', this.names.get(t.source)!, wav, 'wav'));
      }
      if (id) await d.write(id, stored);
      else id = await d.add(deskKind.kind, 'Sound mix', stored);
    });
    if (outcome.conflicts.length) throw Error('Another tab saved first. Check Project files for your copy.');
    this.id = id;
    this.original = this.project.manifest.documents[id!].hash;
    this.saved = JSON.stringify(snapshot);
  }
}
