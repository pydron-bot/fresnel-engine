import { startWorlds } from './worldEditor';
const start = ['roads', 'town', 'blank', 'dockside'].includes(
  new URLSearchParams(location.search).get('world') ?? '',
)
  ? () => import('./roadEditor').then((m) => m.startRoads())
  : startWorlds;
void start().catch((error) => {
  console.error(error);
  document.getElementById('msg')!.textContent = String(error);
});
