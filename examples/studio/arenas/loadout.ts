import { guns, defaults, bounds, type Arsenal, type ArenaRules, type Stat } from './rules.ts';
import { tryWeapon } from './range.ts';

const stats: Stat[] = ['damage', 'refire', 'spread', 'reload', 'range'];
export function weaponTable(root: HTMLElement, read: () => ArenaRules, save: (arsenal: Arsenal) => void) {
  root.innerHTML = `<div class="ap-scroll"><table><caption>Primary fire · select a row for the range</caption><thead><tr><th>Weapon</th><th>Damage</th><th>Shots/s</th><th>Spread °</th><th>Reload s</th><th>Range m</th></tr></thead><tbody></tbody></table></div>
 <div class="ap-range"><div class="ap-tools"><select aria-label="Range weapon"></select><select aria-label="Target distance"><option value="2">2 m</option><option value="10" selected>10 m</option><option value="25">25 m</option><option value="50">50 m</option></select>
 <button data-try>Try it</button><button data-reset>Reset row</button></div>
 <canvas aria-label="Shot timing and damage events over four seconds" width="780" height="90"></canvas><output></output>
 <p>Four seconds of primary fire at a stationary target. Damage is per projectile before armor, range falloff and headshots. Reload means magazine time for the pistol, load time for the launcher and charge time for the rifle. Dashes mark mechanics the weapon doesn't use. The values hold in matches on this device and in private rooms that host this file, and nowhere else.</p></div>`;
  const [weapon, distance] = root.querySelectorAll('select'),
    output = root.querySelector('output')!;
  const canvas = root.querySelector('canvas')!,
    ctx = canvas.getContext('2d')!;
  const tbody = root.querySelector('tbody')!;
  for (const [i, g] of guns.entries()) weapon.add(new Option(g.name, String(i)));
  const highlight = () => {
    Array.from(tbody.rows).forEach((r, i) => r.classList.toggle('chosen', weapon.selectedIndex === i));
  };
  const test = () => {
    const result = tryWeapon(read(), weapon.selectedIndex, Number(distance.value));
    ctx.clearRect(0, 0, 780, 90);
    ctx.font = 'bold 16px system-ui';
    ctx.fillStyle = '#a5bccc';
    ctx.fillText('SHOTS', 10, 29);
    ctx.fillText('HITS', 10, 69);
    for (let i = 0; i <= 4; i++) ctx.fillRect(85 + 170 * i, 3, 1, 84);
    for (const k of result.shots) {
      ctx.fillStyle = '#ffc874';
      ctx.fillRect(86 + (k * 680) / 240, 10, 4, 24);
    }
    for (const k of result.hits) {
      ctx.fillStyle = '#61e2d2';
      ctx.fillRect(86 + (k * 680) / 240, 50, 4, 24);
    }
    output.textContent =
      result.shots.length + ' fired · ' + result.hits.length + ' hits · ' + result.damage + ' damage';
    highlight();
  };
  function render() {
    const rules = read();
    tbody.replaceChildren();
    for (const [i, g] of guns.entries()) {
      const row = tbody.insertRow(),
        values = defaults(g);
      const choose = document.createElement('button');
      choose.textContent = g.name;
      choose.onclick = () => {
        weapon.selectedIndex = i;
        test();
      };
      row.insertCell().append(choose);
      for (const key of stats) {
        const cell = row.insertCell(),
          original = values[key];
        if (original === undefined) {
          cell.textContent = '—';
          continue;
        }
        const field = document.createElement('input');
        field.type = 'number';
        field.step = 'any';
        field.setAttribute('aria-label', g.name + ' ' + key);
        const display = (v: number) => (key === 'refire' ? 1 / v : key === 'spread' ? (v * 180) / Math.PI : v);
        const limit = bounds[key].map(display);
        field.min = String(Math.min(...limit));
        field.max = String(Math.max(...limit));
        const value = rules.arsenal?.[g.id]?.[key] ?? original;
        field.value = String(+display(value).toFixed(4));
        field.classList.toggle('edited', value !== original);
        field.onchange = () => {
          const v = field.valueAsNumber;
          if (!Number.isFinite(v) || !field.checkValidity()) {
            output.textContent = 'Use ' + Number(field.min).toFixed(2) + ' to ' + Number(field.max).toFixed(2);
            field.value = String(+display(value).toFixed(4));
            return;
          }
          weapon.selectedIndex = i;
          const arsenal = structuredClone(read().arsenal ?? {});
          const changes = (arsenal[g.id] ??= {});
          changes[key] = key === 'refire' ? 1 / v : key === 'spread' ? (v * Math.PI) / 180 : v;
          save(arsenal);
          render();
        };
        cell.append(field);
      }
    }
    test();
  }
  root.querySelector<HTMLButtonElement>('[data-try]')!.onclick = test;
  root.querySelector<HTMLButtonElement>('[data-reset]')!.onclick = () => {
    const arsenal = structuredClone(read().arsenal ?? {});
    delete arsenal[guns[weapon.selectedIndex].id];
    save(arsenal);
    render();
  };
  weapon.onchange = distance.onchange = test;
  return render;
}
