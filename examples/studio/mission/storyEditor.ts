import { parseProjectRef, projectRef, type ProjectRef } from '../../../src/experimental/projectManifest';
import type { GameProject } from '../../../src/experimental/projectStore';
import { ask, choose } from '../project/sheet';
import { tag, button, input, pick, row } from '../director/ui';
import { missions, preview } from './editor';
import { type MissionFile } from './document';
import { addPass } from './pass';
import { storyKind, type StoryFile, type MissionRef, type Chapter } from './story';

export async function stories(project: GameProject, existing?: string) {
  const list = (kind: string) =>
    Object.entries(project.manifest.documents)
      .filter(([, d]) => d.kind === kind)
      .map(([value, d]) => ({ label: d.name, note: d.path, value }));
  const files = list('studio-mission');
  let selected =
    existing ??
    (await choose(
      'Stories',
      'A story links missions in one scene or world. Start with Beacon Pass to try two routes.',
      [
        { label: 'Beacon Pass', note: 'Add a tiled world, a guide and three missions', value: 'sample' },
        ...(files.length
          ? [{ label: 'New story', note: 'Start with a mission in this project', value: 'new' }]
          : []),
        ...list(storyKind.kind),
      ],
    ));
  if (!selected) return;
  if (selected === 'sample') selected = await addPass(project);
  else if (selected === 'new') {
    const first = await choose('First mission', 'You can add more missions in the same place.', files);
    if (!first) return;
    const name = await ask('New story', 'Name', 'The journey', 'Create');
    if (!name) return;
    const { scene } = await project.read<MissionFile>(first);
    await project.commit('Create story', async (d) => {
      selected = await d.add(storyKind.kind, name, {
        version: 1,
        scene,
        chapters: [{ mission: projectRef('studio-mission', first), next: null }],
      });
      d.set({ entry: projectRef(storyKind.kind, selected) });
    });
  }
  const id = selected;
  let original = project.manifest.documents[id].hash;
  let data = await project.read<StoryFile>(id),
    saved = data;
  const doc = (ref: ProjectRef) => project.manifest.documents[parseProjectRef(ref)!.id];
  const choices = new Map<MissionRef, MissionFile>();
  async function refresh() {
    choices.clear();
    for (const { value } of list('studio-mission')) {
      const file = await project.read<MissionFile>(value);
      if (file.scene === data.scene) choices.set(projectRef('studio-mission', value), file);
    }
  }
  await refresh();
  const dialog = tag('dialog', '', 'missionEditor storyEditor');
  dialog.setAttribute('aria-label', 'Story editor');
  const head = tag('div', '', 'missionHeader'),
    status = tag('span'),
    body = tag('div', '', 'missionBody');
  status.setAttribute('role', 'status');
  const undo: StoryFile[] = [],
    redo: StoryFile[] = [];
  let busy = false;
  function drawHistory(from: StoryFile[], to: StoryFile[]) {
    if (from.length) {
      to.push(data);
      data = from.pop()!;
      draw();
    }
  }
  function change(fn: (next: StoryFile) => void) {
    const next = structuredClone(data);
    fn(next);
    undo.push(data);
    if (undo.length > 64) undo.shift();
    redo.length = 0;
    data = next;
    draw();
  }
  async function close() {
    if (
      !busy &&
      (saved === data ||
        (await choose('Discard changes?', 'Saved missions are kept.', [
          { label: 'Discard changes', danger: true, value: true },
        ])))
    )
      dialog.close();
  }
  const back = button('Undo', () => drawHistory(undo, redo)),
    forward = button('Redo', () => drawHistory(redo, undo));
  async function persist(play = false) {
    if (busy) return;
    busy = true;
    dialog.inert = true;
    try {
      await project.refresh();
      if (project.manifest.documents[id]?.hash !== original)
        throw Error('The story changed elsewhere. Reopen before saving.');
      storyKind.check(data);
      if (saved !== data) {
        const outcome = await project.commit('Edit story', (d) => d.write(id, data));
        if (outcome.conflicts.length) throw Error('Another tab saved first. Look for your copy in Project files.');
        original = project.manifest.documents[id].hash;
        saved = data;
      }
      draw();
      if (play) await preview(project, id, 0);
    } catch (e) {
      status.textContent = (e as Error).message;
      status.className = 'issue';
    } finally {
      busy = false;
      dialog.inert = false;
    }
  }
  head.append(
    row(
      tag('strong', project.manifest.documents[id].name),
      button('Done', () => void close()),
    ),
    row(
      back,
      forward,
      button('Save', () => void persist(), 'primary'),
      button('Play', () => void persist(true)),
    ),
    status,
  );
  dialog.oncancel = (e) => {
    e.preventDefault();
    void close();
  };
  dialog.append(head, body);
  function draw() {
    const name = (ref: MissionRef) => choices.get(ref)?.script.missions[0].title ?? 'Missing mission';
    const chapters = data.chapters;
    back.disabled = !undo.length;
    forward.disabled = !redo.length;
    status.textContent =
      (saved === data ? 'Saved' : 'Unsaved') +
      ' · ' +
      (doc(data.scene)?.name ?? 'Missing setting') +
      ' · ' +
      chapters.length +
      ' missions';
    status.className = '';
    const scroll = body.scrollTop;
    body.replaceChildren();
    const path = tag('div', '', 'storyPath');
    path.setAttribute('aria-label', 'Mission order');
    chapters.forEach((c, i) => {
      const chip = button(i + 1 + '  ' + name(c.mission), () =>
        body.querySelectorAll('section')[i].scrollIntoView({ block: 'start' }),
      );
      path.append(chip);
    });
    body.append(path);
    for (const [i, c] of chapters.entries()) {
      const group = tag('section', '', 'missionGoal');
      const later = [
        ['', 'End story'],
        ...chapters.slice(i + 1).map((step, j) => [step.mission, i + j + 2 + ' · ' + name(step.mission)]),
      ];
      const set = (fn: (chapter: Chapter) => void) => change((d) => fn(d.chapters[i]));
      const modify = async () => {
        try {
          await missions(project, parseProjectRef(c.mission)!.id);
          await refresh();
          draw();
        } catch (e) {
          status.textContent = (e as Error).message;
          status.className = 'issue';
        }
      };
      group.append(
        row(
          tag('h2', i + 1 + ' · ' + name(c.mission)),
          button('Edit mission', () => void modify(), '', !choices.has(c.mission)),
        ),
      );
      if (i + 1 < chapters.length) {
        group.append(
          row(
            pick(c.when ? 'Otherwise, go to' : 'After success', c.next ?? '', later, (v) =>
              set((a) => (a.next = (v || null) as MissionRef | null)),
            ),
            pick(
              'Branch on',
              c.when?.test ?? '',
              [
                ['', 'No condition'],
                ['reply', 'Last reply'],
                ['seconds', 'Time at most'],
                ['reward', 'Total at least'],
              ],
              (v) =>
                set((a) => {
                  if (!v) delete a.when;
                  else
                    a.when = {
                      test: v as NonNullable<Chapter['when']>['test'],
                      value: v === 'reply' ? 1 : 60,
                      then: a.when?.then ?? (a.next === null ? chapters[i + 1].mission : null),
                    };
                }),
            ),
          ),
        );
        if (c.when) {
          const w = c.when;
          // Saves contain the exit's position, shared by every line with a reply in that slot.
          const replies = new Map<number, string>();
          for (const line of choices.get(c.mission)?.script.missions[0].story ?? [])
            line.choices.forEach((reply, index) => {
              if (reply.next !== null) return;
              const other = replies.get(index + 1);
              replies.set(index + 1, other ? other + ' / ' + reply.text : reply.text);
            });
          const exits = Array.from(replies, ([key, label]) => [String(key), label]);
          if (w.test === 'reply' && !replies.has(w.value))
            exits.unshift([String(w.value), 'Missing reply · edit mission']);
          const rule = row(
            w.test === 'reply'
              ? pick('Reply', String(w.value), exits, (v) => set((a) => (a.when!.value = Number(v))))
              : input(w.test === 'seconds' ? 'Seconds' : 'Total reward', w.value, (v) =>
                  set((a) => (a.when!.value = v)),
                ),
            pick('If matched, go to', w.then ?? '', later, (v) =>
              set((a) => (a.when!.then = (v || null) as MissionRef | null)),
            ),
          );
          if (w.test === 'reply') rule.classList.add('replyRoute');
          group.append(rule);
          const destination = (ref: MissionRef | null) => (ref ? name(ref) : 'End story');
          const match =
            w.test === 'reply'
              ? (replies.get(w.value) ?? 'Missing reply')
              : w.test === 'seconds'
                ? 'At most ' + w.value + ' s'
                : 'At least ' + w.value + ' total reward';
          group.append(
            tag('small', match + ' → ' + destination(w.then) + ' · Otherwise → ' + destination(c.next)),
          );
          if (w.test === 'reply' && !replies.size) group.append(tag('small', 'Add replies in Edit mission.'));
        }
      } else group.append(tag('small', 'End of story'));
      group.append(
        button(
          'Remove from story',
          () =>
            change((d) => {
              d.chapters.splice(i, 1);
              for (const a of d.chapters) {
                if (a.next === c.mission) a.next = c.next;
                if (a.when?.then === c.mission) a.when.then = c.next;
                if (a.when?.then === a.next || a === d.chapters.at(-1)) delete a.when;
              }
            }),
          'danger',
          chapters.length === 1,
        ),
      );
      body.append(group);
    }
    const available = [...choices.keys()].filter((ref) => !chapters.some((c) => c.mission === ref));
    if (available.length)
      body.append(
        button('Add mission', async () => {
          const next = await choose(
            'Add mission',
            'Continue from the last mission.',
            available.map((value) => ({ value, label: name(value), note: doc(value).path })),
          );
          if (next)
            change((d) => {
              d.chapters.at(-1)!.next = next;
              d.chapters.push({ mission: next, next: null });
            });
        }),
      );
    else
      body.append(
        tag('small', 'To extend this story, create another mission here with Missions in Project files.'),
      );
    const guide = tag('div', '', 'missionGoal');
    guide.append(
      tag('h2', 'Trail guide'),
      pick(
        'Motion graph',
        data.guide?.graph ?? '',
        [['', 'No guide'], ...list('motion').map((d) => [projectRef('motion', d.value), d.label])],
        (v) =>
          change((d) => {
            if (v)
              d.guide = {
                name: d.guide?.name ?? 'Guide',
                wait: d.guide?.wait ?? 4,
                graph: v as ProjectRef<'motion'>,
              };
            else delete d.guide;
          }),
      ),
    );
    if (data.guide)
      guide.append(
        row(
          input('Name', data.guide.name, (v) => change((d) => (d.guide!.name = v))),
          input('Wait beyond (m)', data.guide.wait, (v) => change((d) => (d.guide!.wait = v))),
        ),
      );
    body.append(guide);
    body.scrollTop = scroll;
  }
  draw();
  document.body.append(dialog);
  dialog.showModal();
  await new Promise<void>((done) => {
    dialog.onclose = () => {
      dialog.remove();
      done();
    };
  });
}
