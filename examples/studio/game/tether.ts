import { boot } from './boot';
const { controls } = await boot('tether');
await import('../../tethered/src/main');
controls();
document.getElementById('deploy')?.click();
