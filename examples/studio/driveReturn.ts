import { isPlaceId } from '../curbside-city/places/ids';
// Only a drive of a draft from Curbside Studio gets a return control: `studio` says which one.
const query = new URLSearchParams(location.search);
const draft = query.get('studio') ?? '';
if (query.get('map') === 'custom' && (isPlaceId(draft) || draft === 'import' || /^town-[a-z0-9-]+$/.test(draft))) {
  const button = document.createElement('button');
  button.textContent = '‹ Edit town';
  button.style.cssText =
    'position:fixed;left:env(safe-area-inset-left,0);top:46%;z-index:10000;min-height:44px;padding:0 10px;border:1px solid #6ee8c1;border-radius:0 10px 10px 0;color:#6ee8c1;background:#152736;font:600 14px system-ui;touch-action:manipulation';
  button.onclick = () => {
    const from = document.referrer && new URL(document.referrer);
    const editor = new URL('../studio/curbside.html?map=' + draft, location.href);
    // Back is the editor as it was left. From anywhere else, or after the game loaded itself again, open the draft.
    if (from && from.origin === editor.origin && from.pathname === editor.pathname) history.back();
    else location.assign(editor.href);
  };
  document.body.append(button);
}

if (query.get('map') === 'custom') void import('./townPlayer').then(({ startTown }) => startTown(query));
