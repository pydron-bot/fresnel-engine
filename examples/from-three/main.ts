/** Plays one of the four steps: `?step=1` to `?step=4`, the last one without it. */
const steps = Object.entries(import.meta.glob<{ stats: () => { backend: string } }>('./[1-9]-*.ts'));
const asked = Number(new URLSearchParams(location.search).get('step'));
const step = asked >= 1 && asked <= steps.length ? Math.floor(asked) : steps.length;
document.querySelector(`nav a[href="?step=${step}"]`)!.setAttribute('aria-current', 'page');
// The other links keep `?backend=` and the rest of the address.
for (const link of document.querySelectorAll<HTMLAnchorElement>('nav a')) {
  const kept = new URLSearchParams(location.search);
  kept.set('step', new URLSearchParams(new URL(link.href).search).get('step')!);
  link.href = '?' + kept;
}
const { stats } = await steps.find(([file]) => file.startsWith(`./${step}-`))![1]();
document.getElementById('drawn')!.textContent = `Drawn by ${stats().backend}.`;

let frames = 0;
const count = () => (frames++, requestAnimationFrame(count));
count();
Object.assign(globalThis, { __fresnel: { stats: () => ({ ...stats(), step, frames }) } });
