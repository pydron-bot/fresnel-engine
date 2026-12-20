import { startWorlds } from './worldEditor';
void startWorlds().catch((error) => {
  console.error(error);
  document.getElementById('msg')!.textContent = String(error);
});
