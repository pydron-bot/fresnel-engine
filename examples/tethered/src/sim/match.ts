// A match: the World plus the bots filling every slot a human isn't in.
// Runs headless (tests, tools/botmatch.ts) or under the renderer.

import { Bot, COMPANY_NAMES, makeProfile, TeamBoard, UNION_NAMES, type Difficulty } from './bot.ts';
import { DEFAULT_MAP, makeMap, MAPS, PRACTICE_MAPS, type GameMap } from './map.ts';
import { buildNav, buildNavAsync, markGates, type NavGraph } from './nav.ts';
import { Radio } from './radio.ts';
import { Rng } from './rng.ts';
import { ROLES, teamRoles } from './roles.ts';
import { TICK, World, type Input, type MatchSettings } from './world.ts';

export interface MatchOptions extends Partial<MatchSettings> {
  difficulty: Difficulty;
  /** Team the human plays on, or -1 for an all-bot match (spectate / attract mode). */
  humanTeam: number;
  humanName?: string;
  /** Reserve the first slot on each team for the two LAN operators. */
  paired?: boolean;
  /** Map id (see MAPS); defaults to the one set with setDefaultMap. */
  map?: string;
  /** Per-team bot skill (balance lab: hard vs normal); defaults to `difficulty` for both. */
  teamDifficulty?: [Difficulty, Difficulty];
  /** Frames per team when the teams differ (practice: you alone against the dummies); default teamSize each. */
  teamSizes?: [number, number];
  /** The human's role (roles.ts) when roles are on. */
  humanRole?: number;
  /** The human's loadout within the role (roles.ts `alt`: 1 = Marksman). */
  humanLoadout?: number;
}

// Maps and their nav graphs are built once per id and shared by every match.
const cache = new Map<string, { map: GameMap; nav: NavGraph }>();
const builtMaps: string[] = [];
let defaultMap = DEFAULT_MAP;

/** Pick the map new matches use when they don't name one (e.g. from ?map=). Unknown ids are ignored. */
export function setDefaultMap(id: string | null | undefined): void {
  if (id && MAPS[id]) defaultMap = id;
}

/** Drop a map's cached map + nav graph (after editing or re-registering it). */
export function forgetMap(id: string): void {
  cache.delete(id);
}

/** Map ids whose geometry and nav graph were actually built in this session (in order). */
export function getBuiltMaps(): readonly string[] {
  return builtMaps;
}

/** Reset the built-map log and cache (tests only). */
export function resetMapBuildsForTest(): void {
  cache.clear();
  builtMaps.length = 0;
}

/** Decide the single map and launch mode for a URL so cold boot never builds a throwaway arena. */
export function resolveBootTarget(params: URLSearchParams, savedMap?: string | null): { mode: 'watch' | 'course' | 'menu'; map: string } {
  const fallback = savedMap && MAPS[savedMap] ? savedMap : DEFAULT_MAP;
  const req = params.get('map');
  const map = req && MAPS[req] ? req : fallback;
  if (params.has('autoplay') || params.has('watch')) return { mode: 'watch', map };
  if (params.get('drill') === 'course') return { mode: 'course', map: 'range' };
  return { mode: 'menu', map };
}

function mapAndNav(id: string): { map: GameMap; nav: NavGraph } {
  let c = cache.get(id);
  if (!c) {
    builtMaps.push(id);
    const map = PRACTICE_MAPS[id] ? PRACTICE_MAPS[id]() : makeMap(id);
    const nav = buildNav(map);
    if (map.assault) markGates(nav, map.assault.gates);
    else if (map.shutters) markGates(nav, map.shutters);
    c = { map, nav };
    cache.set(id, c);
  }
  return c;
}

/** Pre-build and cache a map's geometry + nav graph in slices so the loading screen stays responsive. */
export async function prepareMatchMap(id?: string): Promise<void> {
  const key = id && (MAPS[id] || PRACTICE_MAPS[id]) ? id : defaultMap;
  if (cache.has(key)) return;
  builtMaps.push(key);
  const map = PRACTICE_MAPS[key] ? PRACTICE_MAPS[key]() : makeMap(key);
  const nav = await buildNavAsync(map);
  if (map.assault) markGates(nav, map.assault.gates);
  else if (map.shutters) markGates(nav, map.shutters);
  cache.set(key, { map, nav });
}

export class Match {
  readonly world: World;
  readonly bots: Bot[] = [];
  readonly human: number;
  readonly remote: number;
  readonly nav: NavGraph;
  /** Bot radio chatter (flavour only; its own Rng, never touches the fight). */
  readonly radio: Radio;

  constructor(opts: MatchOptions) {
    const { map, nav } = mapAndNav(opts.map && (MAPS[opts.map] || PRACTICE_MAPS[opts.map]) ? opts.map : defaultMap);
    this.nav = nav;
    // The map sets the default team size and score limit; options left undefined don't override them.
    const given = Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined));
    // Roles are on in every match except the Firing Range (where you carry everything).
    this.world = new World(map, { teamSize: map.teamSize, scoreLimit: map.scoreLimit, roles: !map.practice, ...given });
    const rng = new Rng((opts.seed ?? 1) * 7919 + 17);
    const boards = [new TeamBoard(), new TeamBoard()];
    const size = this.world.settings.teamSize;
    const names = [rng.shuffled(UNION_NAMES), rng.shuffled(COMPANY_NAMES)];
    let human = -1;
    let remote = -1;
    const sizes = opts.teamSizes ?? [size, size];
    // Bot roles: a spread of every role per team (its own Rng, so names and skills don't shift).
    const roleRng = new Rng((opts.seed ?? 1) * 104729 + 3);
    const roles = [0, 1].map((t) => {
      const list = teamRoles(sizes[t], () => roleRng.next());
      if (opts.paired || (t === opts.humanTeam && opts.humanRole !== undefined)) {
        // The human takes one of their team's slots for their own role.
        const i = list.indexOf((opts.paired ? 0 : opts.humanRole) as never);
        list.splice(i >= 0 ? i : 0, 1);
      }
      return list;
    });
    // Interleave teams so spawn order is fair.
    for (let i = 0; i < Math.max(...sizes); i++) {
      for (const team of [0, 1]) {
        if (i >= sizes[team]) continue;
        if (opts.paired && i === 0) {
          // The server and both clients must add the same players in the same
          // order. Only the local camera and input ownership differ.
          const id = this.world.addPlayer(team ? 'Cassius pilot' : 'Union pilot', team, false).id;
          if (team === opts.humanTeam) human = id;
          else remote = id;
          continue;
        }
        if (human < 0 && team === opts.humanTeam) {
          human = this.world.addPlayer(opts.humanName ?? 'You', team, false, opts.humanRole ?? 0, opts.humanLoadout ?? 0).id;
          continue;
        }
        const name = names[team][i % names[team].length];
        const role = roles[team].shift() ?? 0;
        // Some bots take the role's alternative loadout (Marksman); more of them on open ground.
        const alt = ROLES[role].alt && roleRng.next() < (map.terrain ? 0.6 : 0.25) ? 1 : 0;
        const p = this.world.addPlayer(name, team, true, role, alt);
        this.bots.push(new Bot(this.world, this.nav, boards[team], p.id, makeProfile(name, opts.teamDifficulty?.[team] ?? opts.difficulty, rng), rng.int(1e9)));
      }
    }
    this.human = human;
    this.remote = remote;
    this.radio = new Radio(opts.seed ?? 1);
  }

  /** One fixed tick. */
  step(humanInput?: Input, remoteInput?: Input): void {
    if (this.world.over) {
      this.world.step([]); // clears last tick's events
      this.radio.process(this.world); // the sign-off lines are still to come
      return;
    }
    const inputs: (Input | undefined)[] = [];
    // Dev "freeze bots": brains skipped, frames stand idle.
    if (!this.world.dev.freezeBots) for (const b of this.bots) inputs[b.id] = b.think(TICK);
    if (this.human >= 0) inputs[this.human] = humanInput;
    if (this.remote >= 0) inputs[this.remote] = remoteInput;
    this.world.step(inputs);
    this.radio.process(this.world);
  }
}
