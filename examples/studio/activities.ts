import type { MapContent } from '../curbside-city/workshop/mapContent';
import type { MapFile, Pt } from '../curbside-city/workshop/mapFile';

const sections = ['jobs', 'races', 'frenzies', 'payphones', 'packages'] as const;
type Group = (typeof sections)[number];
interface Host {
  edit(update: (m: MapFile) => void): void;
  locate(p: Pt | undefined): void;
  place(update: (m: MapFile, p: Pt) => void): void;
}
export class Activities {
  group: Group = 'jobs';
  index = 0;
  gate = 0;
  getPoints(c: MapContent | undefined): Pt[] {
    if (!c) return [];
    if (this.group === 'races') return c.races?.[this.index]?.points ?? [];
    if (this.group === 'jobs') return [];
    const p = c[this.group]?.[this.index];
    return p ? [[p.x, p.z]] : [];
  }
  render(root: HTMLElement, c: MapContent | undefined, host: Host) {
    root.replaceChildren();
    const groups = sections.filter((key) => c?.[key]?.length);
    if (!c || !groups.length) {
      root.textContent = 'This map has no activities to edit. Every town but Test Lake has some.';
      return;
    }
    if (!groups.includes(this.group)) {
      this.group = groups[0];
      this.index = this.gate = 0;
    }
    const g = this.group;
    const items = c[g];
    this.index = Math.min(this.index, items.length - 1);
    const i = this.index;
    const picker = (label: string, names: readonly string[], value: number, set: (n: number) => void) => {
      const s = document.createElement('select');
      s.setAttribute('aria-label', label);
      names.forEach((n, index) => s.add(new Option(n, String(index))));
      s.selectedIndex = value;
      s.onchange = () => {
        set(s.selectedIndex);
        this.render(root, c, host);
        locate();
      };
      root.append(s);
    };
    const locate = () => {
      const points = this.getPoints(c);
      const p = points[this.gate] ?? points[0];
      host.locate(p);
    };
    const field = (name: string, value: string | number, set: (data: MapContent, v: string) => void) => {
      const l = document.createElement('label');
      l.textContent = name;
      const input = document.createElement('input');
      input.type = typeof value === 'number' ? 'number' : 'text';
      input.setAttribute('aria-label', name);
      input.value = String(value);
      input.onchange = () => {
        if (!input.value.trim()) {
          input.value = String(value);
          return;
        }
        host.edit((m) => set(m.content, input.value.trim()));
      };
      l.append(input);
      root.append(l);
    };
    picker(
      'Category',
      groups.map((key) => key[0].toUpperCase() + key.slice(1) + ' · ' + c[key].length),
      groups.indexOf(g),
      (n) => {
        this.group = groups[n];
        this.index = this.gate = 0;
      },
    );
    picker(
      'Activity',
      items.map((item, j) =>
        'title' in item ? item.title : 'name' in item ? item.name : 'id' in item ? item.id : 'Package ' + (j + 1),
      ),
      i,
      (n) => {
        this.index = n;
        this.gate = 0;
      },
    );
    if (g === 'jobs') {
      const job = c.jobs[i];
      field('Title', job.title, (d, v) => (d.jobs[i].title = v));
      field('Reward', job.reward, (d, v) => (d.jobs[i].reward = +v));
      for (const phase of ['intro', 'outro'] as const)
        job[phase]?.forEach((line, j) => {
          const who = document.createElement('p');
          who.textContent = phase + ' · ' + line.who;
          root.append(who);
          const script = document.createElement('textarea');
          script.rows = 3;
          script.setAttribute('aria-label', phase + ' ' + (j + 1));
          script.value = line.text;
          script.onchange = () => host.edit((m) => (m.content.jobs[i][phase]![j].text = script.value.trim()));
          root.append(script);
        });
      return;
    }
    if (g === 'races') {
      const race = c.races[i];
      field('Name', race.name, (d, v) => (d.races[i].name = v));
      this.gate = Math.min(this.gate, race.points.length - 1);
      picker(
        'Checkpoint',
        race.points.map((_, k) => (k === 0 ? 'Start' : k === race.points.length - 1 ? 'Finish' : 'Gate ' + k)),
        this.gate,
        (n) => (this.gate = n),
      );
    }
    if (g === 'frenzies') {
      field('Target', c.frenzies[i].target, (d, v) => (d.frenzies[i].target = +v));
      field('Seconds', c.frenzies[i].seconds, (d, v) => (d.frenzies[i].seconds = +v));
    }
    const focus = document.createElement('button');
    focus.textContent = 'Locate';
    focus.onclick = locate;
    const move = document.createElement('button');
    move.textContent = 'Move on map';
    const k = this.gate;
    move.onclick = () =>
      host.place((m, [x, z]) => {
        if (g === 'races') m.content.races[i].points[k] = [x, z];
        else Object.assign(m.content[g][i], { x, z });
      });
    root.append(focus, move);
  }
}
