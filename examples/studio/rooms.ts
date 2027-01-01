import { keyboardAccess } from './keyboard';
keyboardAccess();
import { LocalPair, readPairLink, type PairPhase } from '../../src/experimental/net/localPair';
import { beacon } from './beacon';

const el = (id: string) => document.getElementById(id)!;
const link = el('link') as HTMLTextAreaElement;
const incoming = el('incoming') as HTMLInputElement;
const qr = el('qr') as HTMLImageElement;
const arena = el('arena') as HTMLCanvasElement;
const game = beacon(arena);
if (import.meta.env.DEV) Object.assign(window, { __beacon: game.stats });
let room: LocalPair | undefined,
  offer = '',
  sender = false;
const handoff =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('fresnel-pair-return') : undefined;
function show(id: string, yes = true) {
  el(id).hidden = !yes;
}
function say(title: string, message: string) {
  el('heading').textContent = title;
  el('status').textContent = message;
}
function clear() {
  for (const id of ['start', 'entry', 'out', 'join', 'qr', 'link']) show(id, false);
  el('error').textContent = '';
  el('scan').textContent = 'Show QR';
  el('copy').textContent = 'Copy link';
  el('hint').hidden = false;
}
function error(e: unknown) {
  el('error').textContent =
    e instanceof Error && !(e instanceof DOMException)
      ? e.message
      : 'Could not connect. Use the same Wi-Fi, check local network access and invite again.';
}
function stop(message = 'Use the same Wi-Fi. One of you starts a room and sends the other a link.') {
  const old = room;
  room = undefined;
  old?.close();
  game.attach();
  offer = incoming.value = link.value = '';
  qr.removeAttribute('src');
  clear();
  show('leave', false);
  show('start');
  say('Play together', message);
}
function entry(reply = false) {
  show('entry');
  incoming.value = '';
  el('apply').textContent = reply ? 'Connect' : 'Open';
  document.querySelector('label')!.textContent = reply ? 'Paste their reply' : 'Paste the invitation';
}
function phase(state: PairPhase) {
  clear();
  show('leave');
  switch (state) {
    case 'gathering':
      say('Finding your phone', 'Keep this tab open while we check the local connection.');
      break;
    case 'invited':
      say('Send your invitation', 'Keep this tab open. Ask your friend to tap Join and send a reply back.');
      entry(true);
      break;
    case 'reply':
      say('Send your reply', 'Share this link with the host. Stay here while they open it.');
      break;
    case 'connecting':
      say('Connecting', 'Stay on the same Wi-Fi. Your boats will appear together.');
      break;
    case 'playing':
      say(
        'Together',
        'Both boats must reach the same ring to light the next beacon. Tap the water or use the arrow keys.',
      );
      link.value = incoming.value = '';
      qr.removeAttribute('src');
      show('hint', false);
      arena.focus({ preventScroll: true });
      break;
    case 'left':
      stop('Your friend left the water. Invite them again to start a fresh round.');
      break;
    case 'failed':
      stop('Check local network access. Guest Wi-Fi may block nearby devices. Start a new invitation.');
      break;
  }
}
async function start(host: boolean) {
  const next = (room = new LocalPair());
  sender = host;
  next.onPhase = (state) => {
    if (room === next) phase(state);
  };
  game.attach(next, host);
  try {
    const address = host ? await next.invite(location.href) : await next.join(offer, location.href);
    if (next !== room || next.phase === 'playing') return;
    link.value = address;
    show('out');
    show('scan', address.length <= 1050);
    show('share', !!navigator.share);
  } catch (e) {
    if (room === next) {
      stop();
      error(e);
    }
  }
}
async function openLink(value: string, opened = false) {
  const signal = await readPairLink(value);
  if (signal.kind === 'offer') {
    if (room) throw Error('Paste the reply your friend sent back, or leave to join a different room.');
    offer = value;
    clear();
    show('join');
    show('leave');
    say('You’re invited', 'Tap Join on the same Wi-Fi. Then send your reply to the other player.');
    return;
  }
  if (room) {
    await room.accept(value);
  } else if (opened) {
    clear();
    show('leave');
    say(
      'Return to your boat',
      'Go back to the original tab. If it is still waiting, copy this link and paste it there.',
    );
    link.value = value;
    show('out');
    show('share', false);
    show('scan', false);
    handoff?.postMessage({ id: signal.id, value });
  } else throw Error('Open your original invitation tab and paste this reply there.');
}
if (handoff)
  handoff.onmessage = ({ data }) => {
    if (!room || room.phase !== 'invited' || room.session !== data?.id || typeof data.value !== 'string')
      return;
    void room.accept(data.value).catch(error);
  };
el('invite').onclick = () => void start(true);
el('join').onclick = () => void start(false);
el('leave').onclick = () => stop();
el('paste').onclick = () => {
  entry();
  incoming.focus();
};
(el('entry') as HTMLFormElement).onsubmit = (e) => {
  e.preventDefault();
  el('error').textContent = '';
  void openLink(incoming.value).catch(error);
};
el('share').onclick = async () => {
  try {
    await navigator.share({ title: sender ? 'Join Beacon Run' : 'Beacon Run reply', url: link.value });
  } catch (e) {
    if (!(e instanceof DOMException && e.name === 'AbortError'))
      el('error').textContent = 'Use Copy link instead.';
  }
};
el('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(link.value);
    el('copy').textContent = 'Copied';
  } catch {
    show('link');
    link.focus();
    link.select();
    el('error').textContent = 'Copy the selected link.';
  }
};
el('scan').onclick = async () => {
  if (!qr.hidden) {
    show('qr', false);
    el('scan').textContent = 'Show QR';
    return;
  }
  const value = link.value;
  try {
    const { default: make } = await import('qrcode-generator');
    if (link.value !== value) return;
    const code = make(0, 'M');
    code.addData(value, 'Byte');
    code.make();
    qr.src = code.createDataURL(5, 20);
    show('qr');
    el('scan').textContent = 'Hide QR';
    qr.scrollIntoView({ block: 'nearest' });
  } catch {
    el('error').textContent = 'Use Copy link to send this invitation.';
  }
};
function readAddress() {
  if (!location.hash) return;
  const fragment = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  void openLink(location.href.split('#')[0] + fragment, true).catch(error);
}
addEventListener('hashchange', readAddress);
addEventListener('pagehide', () => stop());
if (typeof RTCPeerConnection === 'undefined') {
  show('start', false);
  say('Direct play unavailable', 'Open this page in a browser with WebRTC and local network access.');
} else readAddress();
