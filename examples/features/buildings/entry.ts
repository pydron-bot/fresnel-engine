import { kindOf, setPlaces } from './page';

setPlaces();
const place = kindOf();
if (place === 'cottage' || place === 'village') await import('./main');
else if ((place === 'brick' || place === 'garage') && new URLSearchParams(location.search).has('collapse'))
  await import('./collapsePage');
else await import('./districtPage');
export {};
