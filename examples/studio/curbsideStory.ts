import type { DialogueLine, MapJobStep } from '../curbside-city/missions';
import type { MapContent } from '../curbside-city/workshop/mapContent';
import type { MapFile } from '../curbside-city/workshop/mapFile';
import { ALL_VEHICLE_ARCHETYPES } from '../curbside-city/vehicles';

type Action = NonNullable<MapJobStep['start']>[number];
export type StoryStep = MapJobStep;
export function timeLimit(step: StoryStep, seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0)
    throw Error('Choose zero for no limit or a positive time in seconds.');
  if (seconds) step.timer = seconds;
  else {
    delete step.timer;
    delete step.timeout;
  }
}
export function police(step: StoryStep, stars: number) {
  if (!Number.isInteger(stars) || stars < -1 || stars > 5) throw Error('Choose up to five stars.');
  const actions: Action[] = step.start ?? [];
  const i = actions.findIndex((a) => a.do === 'wanted');
  if (stars < 0) {
    if (i !== -1) actions.splice(i, 1);
  } else if (i === -1) actions.push({ do: 'wanted', stars });
  else actions[i].stars = stars;
  if (actions.length) step.start = actions;
  else delete step.start;
}
export function call(step: StoryStep, index: number, line?: DialogueLine) {
  const actions: Action[] = step.start ?? [];
  const i = actions.findIndex((a) => a.do === 'say');
  const lines = actions[i]?.lines ?? [];
  if (line) lines[index] = line;
  else lines.splice(index, 1);
  if (i === -1 && lines.length) actions.push({ do: 'say', lines });
  else if (i !== -1 && !lines.length) actions.splice(i, 1);
  if (actions.length) step.start = actions;
  else delete step.start;
}
type Edit = (fn: (m: MapFile) => void) => void;
export type Controls = {
  button: (name: string, act: () => void) => HTMLButtonElement;
  picker: (label: string, options: readonly string[], initial: number, set: (i: number) => void) => void;
  field: (label: string, value: number | string, set: (c: MapContent, v: string) => void) => void;
};
export function storyFields(
  root: HTMLElement,
  content: MapContent,
  i: number,
  k: number,
  edit: Edit,
  { button, picker, field }: Controls,
) {
  const step: StoryStep = content.jobs[i].steps[k];
  const update = (change: (s: StoryStep) => void) => edit((m) => change(m.content.jobs[i].steps[k]));
  const title = (text: string) => {
    const h = document.createElement('h3');
    h.textContent = text;
    root.append(h);
  };
  title('Step ' + (k + 1));
  field('Time limit · s (0 off)', step.timer ?? 0, (c, v) => timeLimit(c.jobs[i].steps[k], Number(v)));
  if (step.timer)
    field('Out of time', step.timeout ?? 'Time is up', (c, v) => {
      (c.jobs[i].steps[k] as StoryStep).timeout = v;
    });
  if (!step.tag && (step.kind === 'enter' || step.kind === 'deliver')) {
    const choices = ['Any car', ...ALL_VEHICLE_ARCHETYPES];
    picker(
      'Car supplied',
      choices.map((v, n) => (n ? 'Car · ' + v : v)),
      step.archetype ? choices.indexOf(step.archetype) : 0,
      (n) =>
        update((s) => {
          if (n) s.archetype = choices[n];
          else delete s.archetype;
        }),
    );
  }
  const wanted = (step.start as Action[] | undefined)?.find((a) => a.do === 'wanted');
  picker(
    'Police on arrival',
    ['Keep wanted level', 'Clear police', '1 star', '2 stars', '3 stars', '4 stars', '5 stars'],
    (wanted?.stars ?? -1) + 1,
    (n) => update((s) => police(s, n - 1)),
  );
  const voices = [
    ...new Set([
      'Dispatch',
      'Driver',
      ...content.jobs.flatMap((job) =>
        [
          ...(job.intro ?? []),
          ...(job.outro ?? []),
          ...job.steps.flatMap((s) => [...(s.start ?? []), ...(s.done ?? [])].flatMap((a) => a.lines ?? [])),
        ].map((l) => l.who),
      ),
    ]),
  ];
  for (const phase of ['call', 'intro', 'outro'] as const) {
    const lines =
      phase === 'call'
        ? (step.start as Action[] | undefined)?.find((a) => a.do === 'say')?.lines
        : content.jobs[i][phase];
    title(phase === 'call' ? 'Call on this step' : phase === 'intro' ? 'Opening' : 'Ending');
    const set = (j: number, line?: DialogueLine) =>
      edit((m) => {
        const job = m.content.jobs[i];
        if (phase === 'call') return call(job.steps[k], j, line);
        const list = (job[phase] ??= []);
        if (line) list[j] = line;
        else list.splice(j, 1);
      });
    lines?.forEach((line, j) => {
      picker(phase + ' voice ' + (j + 1), voices, voices.indexOf(line.who), (n) =>
        set(j, { ...line, who: voices[n] }),
      );
      field(phase + ' speaker ' + (j + 1), line.who, (c, v) => {
        const job = c.jobs[i];
        if (phase === 'call') call(job.steps[k], j, { ...line, who: v });
        else job[phase]![j].who = v;
      });
      const t = document.createElement('textarea');
      t.rows = 3;
      t.maxLength = 160;
      t.value = line.text;
      t.setAttribute('aria-label', phase + ' ' + (j + 1));
      t.onchange = () => {
        const value = t.value.trim();
        if (value) set(j, { ...line, text: value });
        else
          edit(() => {
            throw Error('Write a line or tap Remove to delete it.');
          });
      };
      root.append(t);
      button('Remove ' + phase + ' ' + (j + 1), () => set(j));
    });
    button('Add ' + phase + ' line', () =>
      set(lines?.length ?? 0, {
        who: 'Dispatch',
        text: phase === 'outro' ? 'Job complete.' : 'Ready for the next stop?',
      }),
    ).disabled = (lines?.length ?? 0) >= 40;
  }
}
