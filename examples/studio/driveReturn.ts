// Only a Test drive from the local map editor gets a return control.
const query = new URLSearchParams(location.search);
if (query.get('map') === 'custom' && query.get('studio') === '1') {
  const button = document.createElement('button');
  button.textContent = '‹ Edit town';
  button.style.cssText =
    'position:fixed;left:env(safe-area-inset-left,0);top:46%;z-index:10000;min-height:44px;padding:0 10px;border:1px solid #6ee8c1;border-radius:0 10px 10px 0;color:#6ee8c1;background:#152736;font:600 14px system-ui;touch-action:manipulation';
  button.onclick = () => {
    const from = document.referrer && new URL(document.referrer);
    const editor = new URL('../studio/curbside.html', location.href);
    if (from && from.origin === editor.origin && from.pathname === editor.pathname) history.back();
    else location.assign(editor.href);
  };
  document.body.append(button);
}
export {};

if (query.get('map') === 'custom') void import('./townPlayer').then(({ startTown }) => startTown(query));
