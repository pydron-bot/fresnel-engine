// Specialist pages own their own save actions. Return only to a project on this origin.
const query = new URLSearchParams(location.search);
const id = query.get('workspace');
if (id && /^p-[a-z0-9]{16}$/.test(id)) {
  const link = document.createElement('a');
  const back = new URL('../studio/shell.html', location.href);
  back.searchParams.set('id', id);
  back.searchParams.set('doc', query.get('source') ?? '');
  link.href = back.href;
  link.textContent = '‹ Studio';
  link.title = 'Return to the workspace with saved changes';
  link.style.cssText =
    'position:fixed;right:env(safe-area-inset-right,0);top:45%;z-index:10000;display:grid;place-items:center;min-height:44px;padding:0 10px;border:1px solid #6ee8c1;border-radius:10px 0 0 10px;color:#6ee8c1;background:#152736;font:600 14px system-ui;text-decoration:none';
  document.body.append(link);
}
export {};
