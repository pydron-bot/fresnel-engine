// A private capture page owns its clock. Ordinary visitors keep the lab's animation.
const slug = location.pathname.split('/').at(-2)!;
const query = new URLSearchParams(location.search);
if (['test', 'photo'].includes(query.get('qualityRun') ?? '')) {
  let seed = 17;
  Math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
} else if (
  [
    'animals',
    'buildings',
    'deep-surfaces',
    'drawings',
    'dream-passage',
    'effects-system',
    'evening-street',
    'film-camera',
    'furnishings',
    'glass',
    'liquids',
    'live-light',
    'many-shadows',
    'paper',
    'material-sound',
    'portals',
    'room-sound',
    'roadmap',
    'rooms',
    'rt-trial',
    'storm',
    'towns',
    'vehicles',
    'weathering',
  ].includes(slug)
) {
  // These pages have their own specialist controls. Leave the same comparison accessible here.
  const open = async () => {
    const [{ comparison }, { featureBySlug }] = await Promise.all([import('./ui'), import('../catalog')]);
    if (!document.querySelector('.quality-view')) comparison(slug, featureBySlug(slug)?.title ?? slug);
  };
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = document.querySelector('meta[name="quality-pictures"]') ? 'Compare' : 'Test on this device';
  button.setAttribute('aria-haspopup', 'dialog');
  button.className = 'quality-open';
  button.style.cssText =
    'position:fixed;z-index:58;right:max(10px,env(safe-area-inset-right));top:44%;width:auto;min-height:44px;margin:0;padding:8px 12px;border:1px solid #70969a;border-radius:22px;color:white;background:#10292fe8;font:600 14px system-ui;cursor:pointer;touch-action:manipulation';
  button.onclick = open;
  const bar = document.querySelector('.lab-top');
  bar?.querySelector('a')?.setAttribute('aria-label', 'All features');
  (bar ?? document.body).append(button);
  if (query.get('tab') === 'compare') void open();
}
export {};
