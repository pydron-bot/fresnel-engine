import { startWorlds } from '../../tools/editor/worldEditor';
void startWorlds().catch((error) => {
  console.error(error);
  document.getElementById('msg')!.textContent = String(error);
});
