import { kindOf, setPlaces } from './page';

setPlaces();
const place = kindOf();
if (place === 'cottage' || place === 'village') await import('./main');
else await import('./districtPage');
export {};
