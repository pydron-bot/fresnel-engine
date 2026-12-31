import { ageing, finishes } from '../../../src/experimental/buildings/history';
import { element, type Example } from './panel';

const ages: Example = ({ range, view, say, watch }) => {
  const built = range('Year built', 1500, 2100, 10, 1900);
  const viewed = range('Year viewed', 1500, 2100, 10, 2000);
  const upkeep = range('Upkeep', 0, 100, 5, 55);
  const house = element('div');
  house.className = 'house';
  house.setAttribute('aria-hidden', 'true');
  const wall = element('div');
  wall.append(element('span'), element('span'), element('span'));
  house.append(wall);
  view.append(house);
  watch(() => {
    if (viewed() < built()) {
      house.hidden = true;
      say('The building is not there yet. Move Year viewed forward.');
      return;
    }
    house.hidden = false;
    const a = ageing({ built: built(), viewed: viewed(), wealth: 50, upkeep: upkeep() });
    wall.style.backgroundColor = '#' + finishes[a.period].toString(16).padStart(6, '0');
    wall.style.filter = 'brightness(' + a.shade + ')';
    wall.style.setProperty('--wear', String(a.wear));
    say(
      a.years +
        ' years · ' +
        Math.round(a.wear * 100) +
        '% wear · ' +
        Math.round(a.shade * 100) +
        '% shade factor',
    );
  });
};
export default ages;
