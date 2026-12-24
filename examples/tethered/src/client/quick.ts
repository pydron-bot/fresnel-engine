export type Pilot = {
  id: number;
  callsign: string;
  xp: number;
  games: number;
  wins: number;
  kills: number;
  deaths: number;
};

export function quickOrigin(value: string) {
  const url = new URL(value);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  // An isolated tailnet preview may lack a TLS route. Only its own origin
  // can connect, and only by literal address in the shared 100.64/10 range.
  const preview =
    typeof location !== 'undefined' &&
    location.protocol === 'http:' &&
    location.host === url.host &&
    /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(url.hostname);
  if (
    !(url.protocol === 'wss:' || ((local || preview) && url.protocol === 'ws:')) ||
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    url.pathname !== '/'
  )
    throw Error('Use a secure WebSocket origin');
  return url.origin;
}

export function validPilot(p: Pilot) {
  return (
    p &&
    typeof p.callsign === 'string' &&
    /^[A-Za-z]+-\d{3,6}$/.test(p.callsign) &&
    [p.id, p.xp, p.games, p.wins, p.kills, p.deaths].every((n) => Number.isSafeInteger(n) && n >= 0)
  );
}
export interface PilotLogin {
  key: string;
  /** Missing when the stored record isn't one this version reads. The next match brings it back. */
  profile?: Pilot;
}
/**
 * A stored pilot login. The key is the pilot: without it the next match starts a new one, so a readable key counts
 * whatever became of the record beside it. Fields a newer version added stay on the object.
 */
export function readPilotLogin(raw: string | null): PilotLogin | null {
  try {
    const saved = JSON.parse(raw || 'null');
    if (!saved || !validKey(saved.key)) return null;
    return { ...saved, profile: validPilot(saved.profile) ? saved.profile : undefined };
  } catch {
    return null;
  }
}
export const validKey = (k: string) => typeof k === 'string' && /^[\w-]{43}$/.test(k);

// Each operator owns a distinct account namespace. Never auto-connect or read keys from a URL.
export function pilotPanel() {
  const el = (id: string) => document.getElementById(id)!;
  const server = el('quick-server') as HTMLInputElement;
  const restore = el('quick-key') as HTMLInputElement;
  const record = el('quick-record');
  const status = el('quick-status');
  const sessions = new Map<string, PilotLogin>();
  const storage = (url: string) => 'tether.pilot.1.' + url;
  const origin = () => {
    try {
      return quickOrigin(server.value.trim());
    } catch {
      return '';
    }
  };
  // A standalone site may proxy /quick on its own origin. Subdirectory builds need an operator.
  if (/^\/(index\.html)?$/.test(location.pathname)) server.value = location.origin.replace(/^http/, 'ws');
  function draw() {
    const url = origin();
    if (url && !sessions.has(url)) {
      try {
        const saved = readPilotLogin(localStorage.getItem(storage(url)));
        if (saved) sessions.set(url, saved);
      } catch {
        /* Browser storage is optional. */
      }
    }
    const login = sessions.get(url);
    const p = login?.profile;
    record.textContent = p
      ? p.callsign +
        ' · ' +
        p.xp +
        ' XP · ' +
        p.wins +
        (p.wins === 1 ? ' win / ' : ' wins / ') +
        p.games +
        (p.games === 1 ? ' game · ' : ' games · ') +
        p.kills +
        ' K / ' +
        p.deaths +
        ' D'
      : login
        ? 'Your pilot is saved. Its record shows after the next match.'
        : 'First match creates a pilot on this server.';
    el('pilot-tools').hidden = !login;
    el('restore-tool').hidden = !!login;
  }
  server.oninput = () => {
    restore.value = '';
    status.textContent = '';
    draw();
  };
  el('copy-key').onclick = async () => {
    const saved = sessions.get(origin());
    if (!saved) return;
    try {
      await navigator.clipboard.writeText(saved.key);
      status.textContent = 'Key copied. Keep it private and save it somewhere safe.';
    } catch {
      window.prompt('Copy your private pilot key. Anyone with this key can use your pilot.', saved.key);
    }
  };
  el('forget-key').onclick = () => {
    const url = origin();
    if (!confirm('Remove this login from this device? You need a saved key to return to this pilot.')) return;
    try {
      localStorage.removeItem(storage(url));
    } catch {}
    sessions.delete(url);
    status.textContent = '';
    draw();
  };
  draw();
  return {
    request() {
      const url = origin();
      const key = sessions.get(url)?.key ?? (restore.value.trim() || null);
      if (!url || (key !== null && !validKey(key))) {
        status.textContent = !url
          ? 'Enter a trusted wss:// server address.'
          : 'Enter your 43-character pilot key.';
        return;
      }
      restore.value = '';
      let login = key;
      return {
        url,
        key,
        receive(profile: Pilot, issued?: string) {
          login ??= issued ?? null;
          if (!login) return;
          const entry: PilotLogin = { ...sessions.get(url), key: login, profile };
          sessions.set(url, entry);
          draw();
          try {
            localStorage.setItem(storage(url), JSON.stringify(entry));
          } catch {
            record.textContent += ' · Session only. Copy your key.';
          }
        },
      };
    },
    busy(on: boolean) {
      server.disabled = restore.disabled = on;
      (el('forget-key') as HTMLButtonElement).disabled = on;
      el('quick-find').textContent = on ? 'Cancel search' : 'Find match';
    },
  };
}
