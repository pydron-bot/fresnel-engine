import type { GameProject } from '../../../src/experimental/projectStore';
import { findProjectRefs, parseProjectRef, projectRef } from '../../../src/experimental/projectManifest';
import { EntityEditor } from 'fresnel-engine/experimental';
import { studioTypes } from '../project/components';
import { entityLayout } from '../shell/entityLayout';
import { nodes, saved as authored, type Layout } from '../shell/document';
import { settingVersion } from './document';
import { sampleSequence } from '../../../src/experimental/directorSequence';
import { sampleSound } from '../../../src/experimental/directorSound';
import type { DirectorMission, DirectorGoal } from '../../../src/experimental/director';
import { choose } from '../project/sheet';
import { button, input, pick, tag, row } from '../director/ui';
import { sequencePanel } from '../director/sequence';
import { soundPanel, stopSoundPreview } from '../director/sound';
import { storyPanel } from '../director/story';
import { moveDirectorGoal } from '../director/release';
import { prepareGame } from '../publish/game';
import { buildSite, presets } from '../publish/site';
import { missionKind, checkRoute, sampleMission, packMission, readMission, type MissionData } from './document';
import { routeMap } from './routeMap';
import { ridge } from './sample';
import '../director/sound.css';
import './editor.css';

async function setting(project: GameProject, id: string): Promise<Layout> {
  if (project.manifest.documents[id]?.kind !== 'entities') return authored(await project.read<Layout>(id));
  const resolved = await new EntityEditor(project, studioTypes).resolve(id);
  if (resolved.issues.length) throw Error('Repair the component scene first.');
  return entityLayout(resolved);
}

async function create(project: GameProject) {
  const choices = Object.entries(project.manifest.documents).filter(([, d]) =>
    ['scene', 'world', 'entities'].includes(d.kind),
  );
  const keepStory = parseProjectRef(project.manifest.entry)?.kind === 'studio-story';
  const sceneId = await choose(
    'New mission',
    keepStory
      ? 'Choose a scene or world. Your story stays the start of this game.'
      : 'Choose a scene or world. The new mission becomes the start of this game.',
    [
      { label: 'Signal Ridge', note: 'Add a scene with a guide and a radio tower', value: 'sample' },
      ...choices.map(([value, d]) => ({ label: d.name, note: d.path, value })),
    ],
  );
  if (!sceneId) return;
  const scene = sceneId === 'sample' ? ridge() : await setting(project, sceneId);
  let id = '';
  await project.commit('Add mission', async (d) => {
    const ref = sceneId === 'sample' ? await d.add('scene', 'Signal Ridge', scene) : sceneId;
    const data = sampleMission(
      ref,
      scene,
      sceneId === 'sample'
        ? 'scene'
        : (project.manifest.documents[sceneId].kind as 'scene' | 'entities' | 'world'),
    );
    id = await d.add(missionKind.kind, data.mission.title, await packMission(d, data));
    if (!keepStory) d.set({ entry: projectRef(missionKind.kind, id) });
  });
  return id;
}

export async function preview(project: GameProject, id: string, seconds: number) {
  const source = project.contents();
  source.manifest.entry = projectRef(project.manifest.documents[id].kind, id);
  const compiled = await prepareGame(source);
  const game = JSON.parse(compiled.json);
  if (game.behaviors && !(await (await import('../behavior/permission')).permit(project.id, game.layout.nodes)))
    return;
  game.mission.previewAt = seconds;
  const story = !!game.mission.story;
  const json = JSON.stringify(game).replaceAll('<', '\\u003c');
  const { default: player } = await import('virtual:studio-mission');
  const site = await buildSite(
    { id: source.manifest.id, name: story ? project.manifest.documents[id].name : game.mission.mission.title },
    json,
    presets.find((p) => p.id === 'single')!,
    player,
  );
  const dialog = tag('dialog', '', 'missionPreview'),
    frame = tag('iframe');
  frame.title = story ? 'Play story' : 'Play mission';
  frame.srcdoc = await site.blob.text();
  dialog.append(
    frame,
    button(story ? 'Back to story' : 'Back to mission', () => dialog.close()),
  );
  document.body.append(dialog);
  dialog.showModal();
  await new Promise<void>((done) => {
    dialog.onclose = () => {
      dialog.remove();
      done();
    };
  });
}

export async function missions(project: GameProject, existing?: string) {
  const list = Object.entries(project.manifest.documents).filter(([, d]) => d.kind === missionKind.kind);
  let id =
    existing ??
    (list.length
      ? await choose('Missions', 'Choose a mission to edit.', [
          { label: 'New mission', value: 'new' },
          ...list.map(([value, d]) => ({ label: d.name, note: d.path, value })),
        ])
      : 'new');
  if (id === 'new') id = await create(project);
  if (!id) return;
  await editMission(project, id);
}
async function editMission(project: GameProject, id: string) {
  /** The mission and what is written back with it. The scene is only read, so it may be edited in another tab meanwhile. */
  const linkedHashes = async () => {
    const refs = findProjectRefs(await project.read(id)).filter(
      ({ ref }) => parseProjectRef(ref)!.kind !== 'scene',
    );
    const { assets, documents } = project.manifest;
    return [id, ...refs.map(({ ref }) => parseProjectRef(ref)!.id)]
      .map((key) => (documents[key] ?? assets[key])?.hash)
      .join('/');
  };
  let original = await linkedHashes();
  let data = await readMission(project, id),
    saved = data;
  const sceneId = parseProjectRef(data.scene)!.id;
  const scene = await setting(project, sceneId);
  const undo: MissionData[] = [],
    redo: MissionData[] = [];
  let tab = 'Objectives',
    clock = 0,
    saving = false;
  const dialog = tag('dialog', '', 'missionEditor');
  dialog.setAttribute('aria-label', 'Mission editor');
  const title = tag('strong'),
    status = tag('span'),
    body = tag('div', '', 'missionBody'),
    tabs = tag('nav');
  status.setAttribute('role', 'status');
  const back = button('Undo', () => history(undo, redo)),
    forward = button('Redo', () => history(redo, undo));
  const save = button('Save', () => void persist(false), 'primary'),
    play = button('Play', () => void persist(true));
  const close = async () => {
    if (saving) return;
    if (
      data === saved ||
      (await choose('Discard changes?', 'Your last save stays in the project.', [
        { label: 'Discard changes', danger: true, value: true },
      ]))
    )
      dialog.close();
  };
  dialog.oncancel = (e) => {
    e.preventDefault();
    void close();
  };
  const header = tag('div', '', 'missionHeader');
  header.append(
    row(
      title,
      button('Done', () => void close()),
    ),
    row(back, forward, save, play),
    status,
  );
  dialog.append(header, tabs, body);
  function showError(e: unknown) {
    status.textContent = (e as Error).message;
    status.className = 'issue';
  }
  function history(from: MissionData[], to: MissionData[]) {
    const next = from.pop();
    if (!next) return;
    to.push(data);
    data = next;
    draw();
  }
  function change(fn: (d: MissionData) => void) {
    try {
      const next = structuredClone(data);
      fn(next);
      const { mission, mix } = next;
      missionKind.check({
        version: settingVersion(next.scene),
        scene: next.scene,
        script: { version: 1, title: mission.title, missions: [mission] },
        mix,
      });
      undo.push(data);
      if (undo.length > 50) undo.shift();
      redo.length = 0;
      data = next;
      draw();
    } catch (e) {
      draw();
      showError(e);
    }
  }
  function edit(fn: (m: DirectorMission) => void) {
    change((d) => fn(d.mission));
  }
  async function persist(start: boolean) {
    if (saving) return;
    saving = true;
    dialog.inert = true;
    stopSoundPreview();
    try {
      await project.refresh();
      if ((await linkedHashes()) !== original)
        throw Error('This mission or a linked file changed in another tab. Reopen it before editing.');
      checkRoute(data.mission, await setting(project, sceneId));
      if (saved !== data) {
        const result = await project.commit('Edit mission', async (d) => d.write(id, await packMission(d, data)));
        if (result.conflicts.length) throw Error('Another tab saved first. Open your copy in Project files.');
        original = await linkedHashes();
        saved = data;
      }
      draw();
      if (start) await preview(project, id, tab === 'Shots' || tab === 'Sound' ? clock : 0);
    } catch (e) {
      showError(e);
    } finally {
      saving = false;
      dialog.inert = false;
    }
  }
  let plotted = 0;
  function route(m: DirectorMission) {
    body.append(
      tag('h2', 'Route · ' + project.manifest.documents[sceneId]?.name),
      ...('tiles' in scene ? [routeMap(scene, m.goals, plotted = Math.min(plotted, m.goals.length - 1),
        index => { plotted = index; draw(); },
        (x, z) => edit(a => Object.assign(a.goals[plotted], {x, z})))] : []),
      input('Mission title', m.title, (v) => edit((a) => (a.title = v))),
      row(
        input('Seconds · 0 for no limit', m.seconds, (v) => edit((a) => (a.seconds = v))),
        input('Reward', m.reward, (v) => edit((a) => (a.reward = v))),
      ),
    );
    const car = nodes(scene).some((n) => n.parent === null && 'drive' in n);
    const kinds = [
      ['reach', 'Reach'],
      ...(car
        ? [
            ['drive', 'Drive'],
            ['stop', 'Stop'],
          ]
        : [['walk', 'Walk']]),
    ];
    m.goals.forEach((goal, i) => {
      const set = (values: Partial<DirectorGoal>) => edit((a) => Object.assign(a.goals[i], values));
      const field = (k: 'x' | 'z' | 'radius' | 'hold', name: string) =>
        input(name, goal[k], (v) => set({ [k]: v }));
      const group = tag('section', '', 'missionGoal');
      group.append(
        input('Objective ' + (i + 1), goal.label, (v) => set({ label: v })),
        row(
          pick('Action', goal.kind, kinds, (v) => set({ kind: v as DirectorGoal['kind'] })),
          field('radius', 'Radius · m'),
        ),
        row(field('x', 'X · m'), field('z', 'Z · m'), field('hold', 'Hold · s')),
        row(
          button('Earlier', () => edit((a) => moveDirectorGoal(a, i, i - 1)), '', !i),
          button('Later', () => edit((a) => moveDirectorGoal(a, i, i + 1)), '', i === m.goals.length - 1),
          button('Remove', () => edit((a) => moveDirectorGoal(a, i, null)), 'danger', m.goals.length === 1),
        ),
      );
      body.append(group);
    });
    body.append(
      button(
        'Add objective',
        () => {
          edit((a) => a.goals.push({ ...a.goals.at(-1)!, label: 'Destination', hold: 0 }));
          body.scrollTop = body.scrollHeight;
        },
        '',
        m.goals.length >= 48,
      ),
    );
  }
  function seek(t: number) {
    clock = Math.min(t, data.mission.sequence?.duration ?? 0);
    play.textContent = clock > 0 ? 'Play ' + clock.toFixed(1) + 's' : 'Play';
  }
  function draw() {
    stopSoundPreview();
    const top = body.scrollTop;
    body.replaceChildren();
    tabs.replaceChildren();
    const { mission: m, mix } = data;
    title.textContent = m.title;
    status.className = '';
    status.textContent = saved === data ? 'Saved in project' : 'Unsaved changes · Play saves first';
    back.disabled = !undo.length;
    forward.disabled = !redo.length;
    save.disabled = saved === data;
    for (const name of ['Objectives', 'Story', 'Shots', 'Sound']) {
      const b = button(
        name,
        () => {
          tab = name;
          clock = 0;
          draw();
          body.scrollTop = 0;
        },
        tab === name ? 'active' : '',
      );
      b.setAttribute('aria-pressed', String(tab === name));
      tabs.append(b);
    }
    seek(clock);
    if (tab === 'Objectives') route(m);
    if (tab === 'Story') storyPanel(body, m, edit, draw);
    if (tab === 'Shots') {
      if (m.sequence) {
        sequencePanel(
          body,
          m.sequence,
          (next) =>
            change((d) => {
              const old = d.mission.sequence!.actors;
              const source = old.findIndex((a) => a.name === d.mix.source);
              if (source >= 0 && !next.actors.some((a) => a.name === d.mix.source))
                d.mix.source = old.length === next.actors.length ? next.actors[source].name : '';
              d.mission.sequence = next;
            }),
          seek,
          m.goals[0],
          clock,
          m.goals,
        );
        body.append(
          button(
            'Remove opening',
            () =>
              change((d) => {
                delete d.mission.sequence;
                d.mix.source = '';
              }),
            'danger',
          ),
        );
      } else
        body.append(
          button('Add opening', () => edit((a) => (a.sequence = sampleSequence(m.goals[0].x, m.goals[0].z)))),
        );
    }
    if (tab === 'Sound') {
      body.append(
        tag('h2', 'Mixer'),
        row(
          input('Music %', Math.round(mix.music * 100), (v) => change((d) => (d.mix.music = v / 100))),
          input('Effects %', Math.round(mix.effects * 100), (v) => change((d) => (d.mix.effects = v / 100))),
        ),
        pick(
          'Play cues from',
          mix.source,
          [['', 'Centre'], ...(m.sequence?.actors ?? []).map((a) => [a.name, a.name])],
          (v) => change((d) => (d.mix.source = v)),
        ),
      );
      soundPanel(
        body,
        m.sound ?? { cues: [] },
        (s) => edit((a) => (a.sound = s)),
        seek,
        m.sequence?.duration ?? 0,
      );
    }
    body.scrollTop = top;
  }
  draw();
  document.body.append(dialog);
  dialog.showModal();
  const leave = (e: BeforeUnloadEvent) => {
    if (saved !== data) {
      e.preventDefault();
      e.returnValue = true;
    }
  };
  window.addEventListener('beforeunload', leave);
  await new Promise<void>((done) => {
    dialog.onclose = () => {
      window.removeEventListener('beforeunload', leave);
      stopSoundPreview();
      dialog.remove();
      done();
    };
  });
}
