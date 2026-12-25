// Browser session adapter for Phase 5 authoritative multi-human servers.
// Wraps AuthNetClient over a binary WebSocket with reconnect token persistence,
// live role switching, post-match map voting, and net telemetry reporting.

import type { Match, MatchOptions } from '../sim/match.ts';
import type { Input } from '../sim/world.ts';
import { AuthNetClient, type NetStats } from '../net/netClient.ts';
import type { ControlMessage, Snapshot } from '../net/protocol.ts';
import { noAnswer } from './room.ts';

export interface AuthSessionOptions {
  url: string;
  room: string;
  map: string;
  name: string;
  role: number;
  loadout: number;
  partyCode?: string;
  status: (msg: string) => void;
  start: (opts: MatchOptions, playerId: number, team: number) => void;
  roundStart: (opts: MatchOptions, playerId: number) => void;
  lobby: (msg: Extract<ControlMessage, { type: 'lobby' }>) => void;
  events: (events: Snapshot['events']) => void;
  end: (reason: string) => void;
}

const TOKEN_KEY = 'tether.auth.token.';

export function connectAuthSession(opts: AuthSessionOptions) {
  let socket: WebSocket | null = null;
  let closed = false;
  let active = false;
  let pingTimer: number | null = null;
  let worldRef: Match['world'] | undefined;
  const tokStoreKey = `${TOKEN_KEY}${opts.url}|${opts.room}`;
  let savedToken: string | undefined;
  try {
    savedToken = sessionStorage.getItem(tokStoreKey) ?? undefined;
  } catch {
    savedToken = undefined;
  }

  const client = new AuthNetClient((bytes) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(bytes);
  });

  client.onWelcome = (msg) => {
    active = true;
    try {
      sessionStorage.setItem(tokStoreKey, msg.token);
    } catch {
      /* sessionStorage optional */
    }
    opts.status(`Connected · ${msg.team === 0 ? 'Local 9' : 'Cassius Ore'} (${msg.teamSize}v${msg.teamSize})`);
    opts.start(
      {
        map: msg.map,
        seed: msg.seed,
        teamSize: msg.teamSize,
        difficulty: 'normal',
        humanTeam: -1, // authoritative server drives all slots; client reconciles local playerId
      },
      msg.playerId,
      msg.team,
    );
    if (pingTimer === null) {
      pingTimer = window.setInterval(() => client.sendPing(), 2000);
    }
  };

  client.onRoundStart = (msg) => {
    opts.roundStart(
      {
        map: msg.map,
        seed: msg.seed,
        teamSize: msg.teamSize,
        difficulty: 'normal',
        humanTeam: -1,
      },
      msg.playerId,
    );
  };

  client.onLobby = (msg) => opts.lobby(msg);
  client.onEvents = (evs) => opts.events(evs);
  client.onError = (reason) => fail(reason);

  function close(): void {
    closed = true;
    active = false;
    if (pingTimer !== null) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    socket?.close();
    socket = null;
  }

  function fail(reason: string): void {
    if (closed) return;
    close();
    queueMicrotask(() => opts.end(reason));
  }

  try {
    const u = new URL(opts.url);
    if (!['ws:', 'wss:'].includes(u.protocol)) throw Error('Expected ws:// or wss://');
    u.search = new URLSearchParams({
      room: opts.room,
      map: opts.map,
      name: opts.name,
      role: String(opts.role),
      loadout: String(opts.loadout),
      ...(opts.partyCode ? { party: opts.partyCode } : {}),
      ...(savedToken ? { token: savedToken } : {}),
    }).toString();
    socket = new WebSocket(u);
    socket.binaryType = 'arraybuffer';
    socket.addEventListener('message', (e) => {
      if (closed) return;
      if (e.data instanceof ArrayBuffer) {
        client.receive(new Uint8Array(e.data), worldRef);
      }
    });
    socket.addEventListener('close', (e) => {
      if (!closed) fail(e.reason || 'Server disconnected');
    });
    socket.addEventListener('error', () => {
      fail(noAnswer('Shared server unavailable'));
    });
    opts.status('Connecting to the shared server…');
  } catch {
    fail('Check the server address');
  }

  return {
    get active(): boolean {
      return active;
    },
    get playerId(): number {
      return client.playerId;
    },
    get team(): number {
      return client.team;
    },
    get lobby() {
      return client.lobby;
    },
    stats(): NetStats {
      return client.stats();
    },
    bindWorld(w: Match['world']): void {
      worldRef = w;
    },
    sendTick(input: Input, dt: number): void {
      if (!active || !worldRef) return;
      client.sendInput(input, dt, worldRef);
    },
    interpolate(): void {
      if (!active || !worldRef) return;
      client.applyInterpolation(worldRef);
    },
    switchRole(role: number, loadout: number): void {
      client.switchRole(role, loadout);
    },
    voteMap(map: string): void {
      client.voteMap(map);
    },
    close,
  };
}
