import release from '../../release.json' with { type: 'json' };
import { MAPS } from '../sim/map.ts';
import type { Match, MatchOptions } from '../sim/match.ts';
import type { Input } from '../sim/world.ts';
import {
  ROOM_LEAD,
  ROOM_PROTOCOL,
  parseControls,
  roomCheck,
  roomOptions,
  validRoomName,
  type RoomFrame,
  type RoomNotice,
} from './roomProtocol.ts';

declare const __TETHER_RULES__: string;

export interface TetherRoomOptions {
  url: string;
  name: string;
  map: string;
  status: (message: string) => void;
  start: (options: MatchOptions) => void;
  end: (reason: string) => void;
}

/** Trusted LAN session. The two local cameras differ. Both simulations consume
 * the server's ordered pairs of controls, including the local player's own input.
 */
export function connectTetherRoom(options: TetherRoomOptions) {
  const queue: RoomFrame[] = [];
  let socket: WebSocket | undefined;
  let closed = false,
    active = false;
  let team = -1,
    tick = 0,
    sent = 0;
  let pending: Input | undefined;
  let failure = '';
  function close() {
    closed = true;
    active = false;
    socket?.close();
    queue.length = 0;
  }
  function fail(reason: string) {
    if (closed) return;
    close();
    queueMicrotask(() => options.end(reason));
  }
  function receive(event: MessageEvent) {
    if (closed) return;
    let message: RoomNotice;
    try {
      message = JSON.parse(event.data);
    } catch {
      return fail('Invalid room packet');
    }
    if (!message || typeof message !== 'object') return fail('Invalid room packet');
    if (!active && message.type === 'waiting') {
      options.status('Waiting for a second pilot');
    } else if (
      !active &&
      message.type === 'start' &&
      (message.team === 0 || message.team === 1) &&
      Object.hasOwn(MAPS, message.map) &&
      Number.isSafeInteger(message.seed)
    ) {
      team = message.team;
      active = true;
      options.status('Linked · ' + (team === 0 ? 'Local 9' : 'Cassius Ore'));
      options.start(roomOptions(team, message.map, message.seed));
    } else if (
      active &&
      message.type === 'frame' &&
      message.tick === tick + queue.length + 1 &&
      message.tick <= sent &&
      Array.isArray(message.inputs) &&
      message.inputs.length === 2 &&
      message.inputs.every((input) => parseControls(input) !== null)
    ) {
      queue.push(message);
    } else fail('Room sequence mismatch');
  }
  try {
    const url = new URL(options.url);
    if (
      !['ws:', 'wss:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hash ||
      url.pathname !== '/'
    )
      throw Error();
    if (!validRoomName(options.name) || !Object.hasOwn(MAPS, options.map)) throw Error();
    url.search = new URLSearchParams({
      room: options.name,
      map: options.map,
      v: String(ROOM_PROTOCOL),
      release: release.version,
      rules: __TETHER_RULES__,
    }).toString();
    socket = new WebSocket(url);
    socket.addEventListener('message', receive);
    socket.addEventListener('error', () => {
      failure = 'Room server unavailable';
    });
    socket.addEventListener('close', (event) => fail(event.reason || failure || 'Room disconnected'));
    options.status('Connecting…');
  } catch {
    fail('Check the server address, room name and arena');
  }

  return {
    get active() {
      return active;
    },
    close,
    report() {
      return { active, team, tick, buffered: queue.length, room: options.name };
    },
    /** Return true only when a shared tick produced a new batch of world events. */
    step(match: Match, input: Input): boolean {
      if (!active || socket?.readyState !== WebSocket.OPEN || match.world.over) return false;
      if (match.human !== team || match.remote !== 1 - team) {
        fail('Room ownership mismatch');
        return false;
      }
      // Preserve one-shot commands while the other player catches up.
      if (pending) {
        input = {
          ...input,
          dodge: input.dodge || pending.dodge,
          weapon: input.weapon < 0 ? pending.weapon : input.weapon,
          use: input.use || pending.use,
          ability: input.ability || pending.ability,
          jump: input.jump || pending.jump,
          crouch: input.crouch || pending.crouch,
          reload: input.reload || pending.reload,
          fire: input.fire || pending.fire,
        };
      }
      if (sent - tick < ROOM_LEAD) {
        socket.send(JSON.stringify({ seq: ++sent, input }));
        pending = undefined;
      } else pending = input;

      const frame = queue.shift();
      if (!frame) return false;
      match.step(frame.inputs[team], frame.inputs[1 - team]);
      tick = frame.tick;
      if ((tick % 60 === 0 || match.world.over || frame.check !== undefined) && roomCheck(match) !== frame.check) {
        fail('Simulation mismatch. Check versions and tuning.');
        return false;
      }
      return true;
    },
  };
}
