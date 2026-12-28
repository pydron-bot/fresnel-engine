import type { MapContent } from "../curbside-city/workshop/mapContent";
import type { MapFile, Pt } from "../curbside-city/workshop/mapFile";

import {
  destinations,
  objectiveFields,
  positive,
  switchKind,
} from "./jobFields";
import { actionFields, failureFields } from "./jobActions";
import { storyFields } from "./curbsideStory";
import {
  sections,
  addActivity,
  gateName,
  removeActivity,
  stepPoint,
  jobStep,
  stepTypes,
  type Group,
} from "./curbsideTasks";
import { explain } from "./activityHelp";
import {
  emptyContent,
  WEAPON_KINDS,
} from "../curbside-city/workshop/mapContent";
const singular = {
  jobs: "job",
  races: "race",
  frenzies: "frenzy",
  payphones: "payphone",
  packages: "package",
};
interface Host {
  edit(update: (m: MapFile) => void): void;
  locate(p: Pt | undefined): void;
  place(update: (m: MapFile, p: Pt) => void, hint?: string): void;
}
export class Activities {
  group: Group = "jobs";
  index = 0;
  gate = 0;
  getPoints(c: MapContent | undefined): Pt[] {
    if (!c) return [];
    if (this.group === "races") return c.races?.[this.index]?.points ?? [];
    if (this.group === "jobs") {
      const s = c.jobs?.[this.index]?.steps[this.gate];
      if (!s) return [];
      return destinations(c, c.jobs[this.index], this.gate);
    }
    const p = c[this.group]?.[this.index];
    return p ? [[p.x, p.z]] : [];
  }
  private help = false;
  render(root: HTMLElement, raw: MapContent | undefined, host: Host) {
    this.build(root, raw, host);
    const help = document.createElement("button");
    help.textContent = "Field help";
    help.setAttribute("aria-pressed", String(this.help));
    root.classList.toggle("help", this.help);
    help.onclick = () => {
      this.help = !this.help;
      root.classList.toggle("help", this.help);
      help.setAttribute("aria-pressed", String(this.help));
    };
    root.prepend(help);
    root
      .querySelectorAll<HTMLElement>("select,input,textarea")
      .forEach((input, n) => {
        const name = input.getAttribute("aria-label")!;
        let label = input.closest("label");
        if (!label) {
          label = document.createElement("label");
          label.textContent = name;
          input.replaceWith(label);
          label.append(input);
          label.classList.add("stack");
        }
        const hint = document.createElement("small");
        hint.id = "activity-hint-" + n;
        hint.textContent = explain(name, this.group);
        input.setAttribute("aria-describedby", hint.id);
        label.append(hint);
      });
  }
  private build(root: HTMLElement, raw: MapContent | undefined, host: Host) {
    root.replaceChildren();
    const groups = sections,
      c = { ...emptyContent(), ...raw };
    const button = (label: string, fn: () => void) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.onclick = fn;
      root.append(b);
      return b;
    };
    const g = this.group;
    const items = c[g];
    this.index = Math.max(0, Math.min(this.index, items.length - 1));
    const i = this.index;
    const picker = (
      label: string,
      names: readonly string[],
      value: number,
      set: (n: number) => void,
    ) => {
      const s = document.createElement("select");
      s.setAttribute("aria-label", label);
      names.forEach((n, index) => s.add(new Option(n, String(index))));
      s.selectedIndex = value;
      s.onchange = () => {
        set(s.selectedIndex);
        if (!s.isConnected) return;
        if (label.startsWith("Add ")) {
          s.selectedIndex = 0;
          return;
        }
        this.render(root, raw, host);
        locate();
      };
      root.append(s);
    };
    const locate = () => {
      const points = this.getPoints(c);
      const p = points[this.gate] ?? points[0];
      host.locate(p);
    };
    const field = (
      name: string,
      value: string | number,
      set: (data: MapContent, v: string) => void,
    ) => {
      const l = document.createElement("label");
      l.textContent = name;
      const input = document.createElement("input");
      input.type = typeof value === "number" ? "number" : "text";
      input.setAttribute("aria-label", name);
      if (input.type === "text") input.maxLength = 160;
      else input.step = "any";
      input.value = String(value);
      input.onchange = () => {
        if (!input.value.trim()) {
          host.edit(() => {
            throw Error("Enter a value for " + name + ".");
          });
          return;
        }
        host.edit((m) => set(m.content, input.value.trim()));
      };
      l.append(input);
      root.append(l);
    };
    picker(
      "Category",
      groups.map(
        (key) => key[0].toUpperCase() + key.slice(1) + " · " + c[key].length,
      ),
      groups.indexOf(g),
      (n) => {
        this.group = groups[n];
        this.index = this.gate = 0;
      },
    );
    button("Add " + singular[g], () =>
      host.place(
        (m, p) => {
          this.index = addActivity(m, g, p);
          this.gate = 0;
        },
        g === "races"
          ? "Tap the finish · starts at town start"
          : g === "jobs"
            ? "Tap the destination · calls from the first phone"
            : "Tap the map to place it",
      ),
    ).className = "accent";
    if (!items.length) return;
    button("Delete " + singular[g], () =>
      host.edit((m) => removeActivity(m.content, g, i)),
    );
    picker(
      "Activity",
      items.map((item, j) =>
        "title" in item
          ? item.title
          : "name" in item
            ? item.name
            : "id" in item
              ? item.id
              : "Package " + (j + 1),
      ),
      i,
      (n) => {
        this.index = n;
        this.gate = 0;
      },
    );
    if (g === "jobs") {
      const job = c.jobs[i];
      field("Title", job.title, (d, v) => (d.jobs[i].title = v));
      field("Reward", job.reward, (d, v) => {
        if (+v < 0) throw Error("Reward cannot be negative.");
        d.jobs[i].reward = +v;
      });
      if (!job.direct && c.payphones.length)
        picker(
          "Phone",
          c.payphones.map((p) => p.id),
          Math.max(
            0,
            c.payphones.findIndex(
              (p) =>
                p.id ===
                (job.phone ??
                  c.arcs.find((a) => a.id === (job.arc ?? "main"))?.phone),
            ),
          ),
          (n) =>
            host.edit((m) => (m.content.jobs[i].phone = c.payphones[n].id)),
        );
      const steps = job.steps;
      const k = (this.gate = Math.min(this.gate, steps.length - 1));
      picker(
        "Step",
        steps.map((s, j) => j + 1 + " · " + s.kind),
        k,
        (j) => (this.gate = j),
      );
      const step = steps[k];
      const point = stepPoint(c, step);
      const types: string[] = [...stepTypes];
      if (!types.includes(step.kind)) types.push(step.kind);
      picker("Step type", types, types.indexOf(step.kind), (j) =>
        host.edit((m) => {
          const p = m.places.spawn;
          switchKind(
            m.content.jobs[i],
            k,
            stepTypes[j],
            this.getPoints(c)[0] ?? [p.x, p.z],
          );
        }),
      );
      field(
        "Instruction",
        step.text ?? "",
        (d, v) => (d.jobs[i].steps[k].text = v),
      );
      if (step.seconds !== undefined)
        field(
          "Seconds",
          step.seconds,
          (d, v) => (d.jobs[i].steps[k].seconds = positive(v, "Seconds")),
        );
      if (point) {
        if (step.kind === "goto" || step.kind === "deliver") {
          for (const [key, idx] of [
            ["x", 0],
            ["z", 1],
          ] as const)
            field("Destination " + key, point[idx], (d, v) => {
              const next = d.jobs[i].steps[k];
              delete next.at;
              Reflect.deleteProperty(next, "off");
              Reflect.deleteProperty(next, "snap");
              Object.assign(next, { x: point[0], z: point[1], [key]: +v });
            });
        }
        button("Locate", locate);
        button("Move on map", () =>
          host.place((m, [x, z]) => {
            const s = m.content.jobs[i].steps[k];
            if (s.near) {
              s.near = { x, z, r: s.near.r ?? 100 };
              return;
            }
            delete s.at;
            Reflect.deleteProperty(s, "snap");
            Reflect.deleteProperty(s, "off");
            Object.assign(s, { x, z });
          }),
        );
      }
      const controls = { button, picker, field };
      objectiveFields(
        c,
        i,
        k,
        (fn) => host.edit((m) => fn(m.content.jobs[i].steps[k])),
        (fn, hint) =>
          host.place((m, p) => fn(m.content.jobs[i].steps[k], p), hint),
        host.locate,
        controls,
      );
      button("Add step", () =>
        host.place((m, p) => {
          m.content.jobs[i].steps.splice(k + 1, 0, jobStep("goto", p));
          this.gate = k + 1;
        }),
      ).disabled = steps.length >= 40;
      button("Delete step", () =>
        host.edit((m) => m.content.jobs[i].steps.splice(k, 1)),
      ).disabled = steps.length === 1;
      const tools: Parameters<typeof failureFields>[3] = {
        root,
        ...controls,
        update: (fn) => host.edit((m) => fn(m.content.jobs[i].steps[k])),
        place: (fn, hint) =>
          host.place((m, p) => fn(m.content.jobs[i].steps[k], p), hint),
        locate: host.locate,
      };
      storyFields(root, c, i, k, (fn) => host.edit(fn), controls);
      failureFields(c, i, k, tools);
      actionFields(c, i, k, "start", tools);
      actionFields(c, i, k, "done", tools);
      return;
    }
    if (g === "races") {
      const race = c.races[i];
      field("Name", race.name, (d, v) => (d.races[i].name = v));
      this.gate = Math.min(this.gate, race.points.length - 1);
      picker(
        "Checkpoint",
        race.points.map((_, k) => gateName(k, race.points.length)),
        this.gate,
        (n) => (this.gate = n),
      );
      const k = this.gate;
      button("Add checkpoint", () =>
        host.place((m, p) => {
          m.content.races[i].points.splice(k + 1, 0, p);
          this.gate = k + 1;
        }),
      ).disabled = race.points.length >= 40;
      button("Delete checkpoint", () =>
        host.edit((m) => m.content.races[i].points.splice(k, 1)),
      ).disabled = race.points.length <= 3;
    }
    if (g === "frenzies") {
      const goals = [
        "knockdown",
        "wreck",
        "drift",
        "nearMiss",
        "carjack",
        "hitAndRun",
        "smash",
        "combo",
      ] as const;
      picker("Goal", goals, goals.indexOf(c.frenzies[i].goal), (j) =>
        host.edit((m) => (m.content.frenzies[i].goal = goals[j])),
      );
      field("Target", c.frenzies[i].target, (d, v) => {
        if (!Number.isInteger(+v) || +v < 1)
          throw Error("Enter a whole target of at least one.");
        d.frenzies[i].target = +v;
      });
      const gift = c.frenzies[i].gift;
      picker(
        "Gift",
        ["No gift", ...WEAPON_KINDS],
        gift ? WEAPON_KINDS.indexOf(gift) + 1 : 0,
        (n) =>
          host.edit((m) => {
            if (n) m.content.frenzies[i].gift = WEAPON_KINDS[n - 1];
            else delete m.content.frenzies[i].gift;
          }),
      );
      field("Seconds", c.frenzies[i].seconds, (d, v) => {
        if (+v < 5 || +v > 600) throw Error("Use 5 to 600 seconds.");
        d.frenzies[i].seconds = +v;
      });
    }
    const focus = document.createElement("button");
    focus.textContent = "Locate";
    focus.onclick = locate;
    const move = document.createElement("button");
    move.textContent = "Move on map";
    const k = this.gate;
    move.onclick = () =>
      host.place((m, [x, z]) => {
        if (g === "races") m.content.races[i].points[k] = [x, z];
        else Object.assign(m.content[g][i], { x, z });
      });
    root.append(focus, move);
  }
}
