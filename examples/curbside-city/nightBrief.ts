import { onTap } from '../../src/ui/tap';
import type { NightCircuit } from './nightCircuit';
import { placeFor, placeList } from './places/index';
import './nightBrief.css';

/** Each poster shares the slatted dusk disc. Only the place's own landscape enters the DOM. */
function landscape(art: string) {
  return `<svg viewBox="0 0 260 245" fill="none" aria-hidden="true"><defs>
    <linearGradient id="night-sunset" x2="0" y2="1"><stop stop-color="var(--gold)"/><stop offset=".6" stop-color="var(--neon)"/><stop offset="1" stop-color="var(--dusk)"/></linearGradient>
    <clipPath id="night-slats"><path d="M0 0H260V103H0ZM0 108H260V124H0ZM0 131H260V144H0ZM0 153H260V164H0ZM0 174H260V182H0ZM0 194H260V199H0Z"/></clipPath>
    </defs>
    <circle cx="130" cy="121" r="109" fill="url(#night-sunset)" clip-path="url(#night-slats)"/>
    ${art}
  </svg>`;
}

function regionLink(map: string) {
  const next = new URLSearchParams({ map, afterhours: '1' });
  const current = new URLSearchParams(location.search);
  for (const key of ['tier', 'backend', 'seed']) {
    const value = current.get(key);
    if (value !== null) next.set(key, value);
  }
  return '?' + next.toString();
}

export function nightBrief(run: NightCircuit, launch: (index: number) => void, free: () => void) {
  const panel = document.createElement('dialog');
  panel.id = 'night-radio';
  const place = placeFor(run.mapId);
  const region = place.afterHours;
  const colours = (el: HTMLElement) => {
    el.dataset.region = place.id;
    for (const [name, colour] of Object.entries(region.palette ?? {})) el.style.setProperty('--' + name, colour);
  };
  colours(panel);
  panel.setAttribute('aria-labelledby', 'night-title');
  panel.innerHTML = `<div class="night-copy"><div class="night-kicker"><i></i> 98.4 FM · Night series</div>
 <h2 id="night-title">After <em>Hours</em></h2>
 <div class="night-tabs" role="group" aria-label="Select contract"></div>
 <h3></h3><p></p><div class="night-target"></div>
 <footer><button id="night-go">Drive</button><button id="night-back">Free drive</button></footer></div>
 <div class="night-region-panel">
   <div class="night-icon" aria-hidden="true">${landscape(region.art)}</div>
   <nav class="night-regions" aria-label="After Hours region"></nav>
 </div>`;
  const links = panel.querySelector('.night-regions')!;
  // (The sandbox last, as it is off the title's list.)
  for (const { id, afterHours } of [...placeList].sort((a, b) => Number(!!a.title.hidden) - Number(!!b.title.hidden))) {
    const link = document.createElement('a');
    link.dataset.map = id;
    link.href = regionLink(id);
    link.textContent = afterHours.label;
    if (id === place.id) {
      link.setAttribute('aria-current', 'page');
      link.onclick = (e) => e.preventDefault();
    }
    links.append(link);
  }
  document.body.append(panel);
  const get = (s: string) => panel.querySelector<HTMLElement>(s)!;
  const hud = document.createElement('div');
  hud.id = 'night-hud';
  colours(hud);
  hud.hidden = true;
  hud.innerHTML = '<span></span><b></b><strong></strong>';
  (document.querySelector('#hud-stage .hs-obj') ?? document.body).append(hud);
  let selected = 0;
  const buttons = run.routes.map((r, i) => {
    const b = document.createElement('button');
    onTap(b, () => choose(i));
    b.title = r.name;
    get('.night-tabs').append(b);
    return b;
  });
  function choose(i: number) {
    selected = i;
    const r = run.routes[i],
      best = run.records[i];
    buttons.forEach((el, j) => {
      el.disabled = j > run.records.length;
      el.setAttribute('aria-pressed', String(j === i));
      el.textContent =
        '0' +
        (j + 1) +
        (el.disabled ? ' · Locked' : run.records[j] ? ' · ' + '★'.repeat(run.records[j].stars) : '');
    });
    get('h3').textContent = r.name;
    get('p').textContent = best?.ghost.length ? r.brief + ' Race the cyan ghost of your best run.' : r.brief;
    get('.night-target').textContent =
      r.limit +
      ' s limit · ' +
      r.gold +
      ' s for gold · ' +
      (best ? 'best ' + best.time.toFixed(1) + ' s' : '$' + r.pay);
    get('#night-go').textContent = (best ? 'Replay' : 'Drive') + '  →';
  }
  const close = () => {
    panel.close();
    document.body.classList.remove('night-open');
  };
  onTap(get('#night-go'), () => {
    close();
    launch(selected);
  });
  function exit() {
    close();
    hud.hidden = true;
    free();
  }
  onTap(get('#night-back'), exit);
  panel.oncancel = (e) => {
    e.preventDefault();
    exit();
  };
  return {
    get open() {
      return panel.open;
    },
    show() {
      hud.hidden = true;
      const won = run.phase === 'won';
      get('.night-kicker').textContent = won
        ? '★'.repeat(run.stars) +
          '  ·  ' +
          run.elapsed.toFixed(1) +
          's  ·  +$' +
          run.reward +
          (run.saved ? '' : ' · Session only')
        : run.phase === 'failed'
          ? run.reason
          : '98.4 FM   /   NIGHT SERIES';
      get('#night-title').innerHTML = won
        ? run.records.length === run.routes.length
          ? region.legend + ' <em>Legend</em>'
          : 'On <em>Air</em>'
        : run.phase === 'failed'
          ? 'Try <em>again</em>'
          : 'After <em>Hours</em>';
      choose(won ? Math.min(run.route + 1, run.routes.length - 1) : run.route);
      document.body.classList.add('night-open');
      panel.showModal();
      get('#night-go').focus();
    },
    update(x: number, z: number, yaw: number, hidden: boolean) {
      hud.hidden = hidden || run.phase !== 'drive';
      if (hud.hidden) return;
      const [gx, gz] = run.target,
        angle = Math.atan2(gx - x, gz - z) - yaw;
      const { minSpeed, maxSpeed, seal } = run.mission;
      const gate =
        run.stopGate && maxSpeed !== undefined
          ? (run.missed ? 'Slow to ' : 'Max ') + maxSpeed + ' km/h'
          : run.speedGate && minSpeed !== undefined
            ? (run.missed ? 'Reach ' : 'Min ') + minSpeed + ' km/h'
            : '';
      const integrity = seal !== undefined ? 'Seal ' + Math.round((1 - run.damage) * 100) + '%' : '';
      const label = gate && integrity ? gate + ' · ' + integrity : gate || integrity || run.mission.name;
      const fields = [
        label + '  ' + (run.gate + 1) + '/' + run.mission.gates.length,
        '↑↖←↙↓↘→↗'[((Math.round((angle * 4) / Math.PI) % 8) + 8) % 8] +
          ' ' +
          Math.round(Math.hypot(gx - x, gz - z)) +
          'm',
        Math.ceil(run.remaining) + 's',
      ];
      for (let i = 0; i < fields.length; i++)
        if (hud.children[i].textContent !== fields[i]) hud.children[i].textContent = fields[i];
      hud.classList.toggle('urgent', run.remaining <= 10 || run.missed);
    },
  };
}
