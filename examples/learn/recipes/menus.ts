import * as ui from 'fresnel-engine';
import { PerspectiveCamera, Vector3 } from 'three/webgpu';

/** Add a button and move keyboard focus without a pointer. */
export function keyboard() {
  ui.bindTapListeners();
  const { root, card } = ui.overlay('trail');
  const play = ui.menuButton('Play');
  document.body.append(root);
  card.append(play);
  ui.styleSetter(play, 'color')('gold');
  const menu = new ui.MenuNav(root);
  menu.add({ el: play });
  menu.focusElement(play);
  return { label: menu.focusedItem?.el.textContent, key: ui.keyToNavCommand('Enter') };
}

/** Create a title, pause and help screen. Open just one at a time. */
export function frontDoor() {
  const host = document.body;
  const help = new ui.HowToPlaySheet(host, () => title.open());
  const title = new ui.TitleScreenShell(host, {
    wordmark: 'Trail',
    buttons: [
      {
        id: 'help',
        label: 'Help',
        onActivate: () => {
          title.hide();
          help.open();
        },
      },
    ],
  });
  const pause = new ui.PauseOverlayShell(host, { buttons: [], onResume: () => pause.hide() });
  pause.hide();
  help.hide();
  title.open();
  return { title: title.card.textContent, paused: !pause.root.hidden };
}

/** Give a settings switch a typed default. Input read from a file still needs validation. */
export function settings() {
  const store = new ui.SettingsStore({
    storageKey: 'lesson',
    storage: null,
    defaults: { music: true },
    sanitize: (raw, defaults) =>
      typeof raw === 'object' && raw && 'music' in raw && typeof raw.music === 'boolean'
        ? { music: raw.music }
        : defaults,
  });
  const sheet = new ui.SettingsSheet(document.body, {
    sections: [
      {
        id: 'sound',
        title: 'Sound',
        controls: [
          {
            kind: 'toggle',
            id: 'music',
            label: 'Music',
            get: () => store.current.music,
            set: (music) => store.update({ music }),
          },
        ],
      },
    ],
    onClose: () => sheet.hide(),
  });
  sheet.open();
  return { music: store.current.music, label: sheet.card.textContent };
}

/** Show score and search state for one frame. Call update again when they change. */
export function pursuit() {
  const score = new ui.ScoreHudWidget(document.body);
  const wanted = new ui.WantedHudWidget(document.body);
  score.update(320, 600, 2, 'Clean turn');
  wanted.update(1 / 60, { level: 1, searching: true, arrest: 0, spray: 0 });
  return { display: document.body.textContent };
}

/** Different moments use different banners. Clear the first before showing the next. */
export function notices() {
  const host = document.body;
  const toast = new ui.ToastBanner(host);
  toast.show('Go!');
  toast.hide();
  new ui.AreaCardWidget(host).show('North Pier');
  new ui.RadioToastWidget(host).show('Coast', 'Daybreak');
  const moment = new ui.MomentCardWidget(host);
  moment.show('Record', '8 s');
  moment.hide();
  new ui.StampBanner(host).show('First lap', 200);
  new ui.JobCompleteCard(host).show('Deliver', 100);
  return { labels: host.textContent };
}

/** Show a timed countdown after rotation. */
export async function startLine() {
  const rotate = new ui.RotateOverlay(document.body);
  rotate.setVisible(false);
  const count = new ui.CountdownOverlay(document.body);
  const ticks: number[] = [];
  await new Promise<void>((done) => count.start(3, done, (n) => ticks.push(n), 100));
  return { ticks };
}

/** Offer a driver choice followed by an upgrade. */
export function pickDriver() {
  const choices: string[] = [];
  const close = () => choices.push('closed');
  const driver = new ui.CharacterPickerScreen(document.body, (id) => choices.push(id), close);
  driver.open('female');
  driver.back();
  const perks = new ui.PerkPickerOverlay(document.body, (id) => choices.push(id), close);
  perks.open([{ id: 'dash', group: 'Movement', name: 'Dash', description: 'Sprint for longer', nextRank: 1 }]);
  return { choices, options: perks.root.textContent };
}

/** Draw a map with the player in the middle, then clamp a view dragged past the border. */
export function townMap() {
  const bounds = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
  const sheet = new ui.FullMapOverlay(document.body, bounds, () => sheet.hide());
  sheet.open(0, 0, []);
  sheet.draw();
  return ui.mapClampView({ cx: 80, cz: 0, width: 320, height: 400, scale: 8 }, bounds);
}

/** Project a line of dialogue in front of the camera. */
export function greeting() {
  const bubbles = new ui.SpeechBubbleOverlay(document.body);
  const camera = new PerspectiveCamera(60, 1, 0.1, 50);
  bubbles.update([{ id: 'guide', worldPos: new Vector3(0, 0, -5), text: 'This way!' }], camera, 400, 400);
  return { text: bubbles.root.textContent };
}

/** Summarise a failed run and its cost. The overlay does not deduct the money. */
export function results() {
  const end = new ui.EndRunOverlay(document.body);
  end.show({
    kind: 'busted',
    score: 400,
    best: 500,
    isNewBest: false,
    timeAliveSeconds: 30,
    knockouts: 0,
    carsWrecked: 1,
    billLabel: 'CASH FINE',
    billAmount: 50,
    credEarned: 10,
    level: 1,
    leveledUp: false,
  });
  return { text: document.body.textContent };
}
