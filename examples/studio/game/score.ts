import { parseProjectRef, type ProjectRef } from '../../../src/experimental/projectManifest';
import type { GameProject } from '../../../src/experimental/projectStore';
import type { MusicDef } from '../../../src/audio/musicTypes';
import { encodeAsset, decodeAsset } from '../../../src/experimental/worldAssets';
import { checkDesk, strip, type DeskFile, type SoundRef } from '../desk/document';
import { Session, songSource, type Sources } from '../desk/audio';

export type Score = { desk: DeskFile; sources: [SoundRef, string | MusicDef][] };

/** Collect only the tracks used by the selected mix. A repeated strip has one source. */
export async function gameScore(project: GameProject, ref: ProjectRef): Promise<Score> {
  const selected = parseProjectRef(ref)!;
  const desk =
    selected.kind === 'studio-mix'
      ? await project.read<DeskFile>(selected.id)
      : { version: 1 as const, tracks: [strip(ref as SoundRef)] };
  checkDesk(desk);
  const sources: Score['sources'] = [];
  for (const source of new Set(desk.tracks.map((t) => t.source))) {
    const parsed = parseProjectRef(source)!;
    if (parsed.dependency) throw Error('Use a sound from this project.');
    if (parsed.kind === 'music' && project.manifest.documents[parsed.id]?.kind === 'music')
      sources.push([source, await project.read<MusicDef>(parsed.id)]);
    else if (parsed.kind === 'audio' && project.manifest.assets[parsed.id]?.kind === 'audio')
      sources.push([source, encodeAsset(await project.asset(parsed.id))]);
    else throw Error('Choose the soundtrack again or restore its missing source.');
  }
  if (!sources.length) throw Error('Add a sound before using this mix.');
  return { desk, sources };
}

/** Only the project track uses this context. Keep the normal game controls independent. */
export function scoreControl(button: HTMLButtonElement, read: () => Promise<Score>) {
  let ctx: AudioContext | undefined,
    session: Session | undefined,
    timer = 0;
  let data: Promise<Score> | undefined;
  const start = 'Play project sound';
  const stop = () => {
    clearTimeout(timer);
    session?.dispose();
    session = undefined;
    if (ctx) void ctx.close();
    ctx = undefined;
    button.textContent = start;
  };
  button.onclick = async () => {
    if (ctx) {
      stop();
      return;
    }
    let c: AudioContext | undefined;
    try {
      c = ctx = new AudioContext();
      button.textContent = 'Loading sound… Tap to stop';
      await c.resume();
      const { desk, sources } = await (data ??= read());
      if (ctx !== c) return;
      const buffers: Sources = new Map();
      for (const [id, source] of sources) {
        buffers.set(
          id,
          typeof source === 'string' ? await c.decodeAudioData(decodeAsset(source)) : songSource(source),
        );
        if (ctx !== c) return;
      }
      const player = (session = new Session(c, desk, buffers));
      await player.ready;
      if (ctx !== c) return;
      const end = player.play()!;
      button.textContent = 'Stop project sound';
      const finish = () => {
        if (ctx !== c || !c) return;
        if (c.currentTime >= end) stop();
        else timer = window.setTimeout(finish, Math.max(200, (end - c.currentTime) * 1000));
      };
      finish();
    } catch (e) {
      if (ctx !== c) return;
      stop();
      data = undefined;
      button.textContent = 'Sound unavailable · Retry';
      button.title = String(e);
    }
  };
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void ctx?.suspend();
    else void ctx?.resume();
  });
}
