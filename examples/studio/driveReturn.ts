import { isPlaceId } from '../curbside-city/places/ids';
// Only a drive of a draft from Curbside Studio gets a return control: `studio` says which one.
const query = new URLSearchParams(location.search);
const draft = query.get('studio') ?? '';
if (query.get('map') === 'custom' && (isPlaceId(draft) || draft === 'import' || /^town-[a-z0-9-]+$/.test(draft))) {
  const button = document.createElement('button');
  button.id = 'edit-town';
  button.type = 'button';
  button.textContent = '‹ Edit town';
  // While driving it stands with the buttons beside the radar, where the thumbs and the street's name leave room. A call,
  // which lies over them, has it beside its own button. Over the loading picture and the title it is at the right edge.
  // A menu has the whole screen to itself: the pause menu has the way back among its own buttons (`game.ts`).
  const style = document.createElement('style');
  style.textContent = `
    #edit-town { min-height: 44px; padding: 0 10px; border: 1px solid #6ee8c1; border-radius: 10px; color: #6ee8c1; background: #152736; font: 600 14px system-ui; white-space: nowrap; cursor: pointer; touch-action: manipulation; }
    body > #edit-town { position: fixed; right: env(safe-area-inset-right, 0); top: 46%; z-index: 10000; border-radius: 10px 0 0 10px; }
    body[data-scene='pause'] > #edit-town { display: none; }
    #topbar #edit-town { grid-column: 1 / -1; order: 2; justify-self: start; }`;
  document.head.append(style);
  button.onclick = () => {
    const from = document.referrer && new URL(document.referrer);
    const editor = new URL('../studio/curbside.html?map=' + draft, location.href);
    // Back is the editor as it was left. From anywhere else, or after the game loaded itself again, open the draft.
    if (from && from.origin === editor.origin && from.pathname === editor.pathname) history.back();
    else location.assign(editor.href);
  };
  const { body } = document;
  const stand = () => {
    const driving = body.dataset.scene === 'play' && !document.querySelector('#cs-loader:not(.done)');
    const at = document.querySelector('#dialogue:not([hidden]) .prog-actions') ?? ((driving && document.getElementById('topbar')) || body);
    if (button.parentElement !== at) at.append(button);
  };
  stand();
  new MutationObserver(stand).observe(body, { attributeFilter: ['data-scene'] });
  // (A call and the loading picture come and go without a word.)
  setInterval(stand, 200);
}

if (query.get('map') === 'custom') void import('./townPlayer').then(({ startTown }) => startTown(query));
