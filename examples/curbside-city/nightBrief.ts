import { NightCircuit, nightRoutes } from './nightCircuit';
import './nightBrief.css';

export function nightBrief(run: NightCircuit, launch: (index: number) => void, free: () => void) {
  const panel = document.createElement('dialog');
  panel.id = 'night-radio';
  panel.setAttribute('aria-labelledby', 'night-title');
  panel.innerHTML = `<div class="night-copy"><div class="night-kicker"><i></i> 98.4 FM &nbsp; / &nbsp; NIGHT SERIES</div>
 <h2 id="night-title">After <em>Hours</em></h2>
 <div class="night-tabs" role="group" aria-label="Select contract"></div>
 <h3></h3><p></p><div class="night-target"></div>
 <footer><button id="night-go">Drive</button><button id="night-back">Free drive</button></footer></div>
 <div class="night-icon" aria-hidden="true">
 <svg viewBox="0 0 260 245" fill="none"><defs>
 <linearGradient id="sunset" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#ffdd80"/><stop offset=".6" stop-color="#ff667f"/><stop offset="1" stop-color="#f72998"/></linearGradient>
 <clipPath id="slats"><path d="M0 0H260V103H0ZM0 108H260V124H0ZM0 131H260V144H0ZM0 153H260V164H0ZM0 174H260V182H0ZM0 194H260V199H0Z"/></clipPath></defs>
 <circle cx="130" cy="121" r="109" fill="url(#sunset)" clip-path="url(#slats)"/>
 <path d="M0 186L32 185 32 149H49V126H70V170H92V159H115L128 172H134L147 141H165V103L179 94V160H189V119H211V185H260V245H0Z" fill="#13112b"/>
 <path d="M8 188L104 175H153L252 188M0 205H260M0 224H260M13 245L112 175M246 245L146 175M130 196V179M130 244V212" stroke="#ff488d" stroke-width="3"/>
 </svg></div>`;
  document.body.append(panel);
  const get = (s: string) => panel.querySelector<HTMLElement>(s)!;
  const hud = document.createElement('div');
  hud.id = 'night-hud';
  hud.hidden = true;
  hud.innerHTML = '<span></span><b></b><strong></strong>';
  document.body.append(hud);
  let selected = 0;
  const buttons = nightRoutes.map((r, i) => {
    const b = document.createElement('button');
    b.onclick = () => choose(i);
    b.title = r.name;
    get('.night-tabs').append(b);
    return b;
  });
  function choose(i: number) {
    selected = i;
    const r = nightRoutes[i],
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
      's limit  /  ' +
      r.gold +
      's gold  /  ' +
      (best ? 'Best ' + best.time.toFixed(1) + 's' : '$' + r.pay + ' base');
    get('#night-go').textContent = (best ? 'Replay' : 'Drive') + '  →';
  }
  const close = () => {
    panel.close();
    document.body.classList.remove('night-open');
  };
  get('#night-go').onclick = () => {
    close();
    launch(selected);
  };
  function exit() {
    close();
    hud.hidden = true;
    free();
  }
  get('#night-back').onclick = exit;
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
      if (won)
        get('#night-title').innerHTML = run.records.length === 3 ? 'City <em>Legend</em>' : 'On <em>Air</em>';
      else if (run.phase === 'failed') get('#night-title').innerHTML = 'Try <em>again</em>';
      choose(won ? Math.min(run.route + 1, nightRoutes.length - 1) : run.route);
      document.body.classList.add('night-open');
      panel.showModal();
      get('#night-go').focus();
    },
    update(x: number, z: number, yaw: number, hidden: boolean) {
      hud.hidden = hidden || run.phase !== 'drive';
      if (hud.hidden) return;
      const [gx, gz] = run.target,
        angle = Math.atan2(gx - x, gz - z) - yaw;
      const label = run.missed
        ? 'Reach 50 km/h'
        : run.speedGate
          ? '50 km/h gate'
          : run.route === 2
            ? 'Seal ' + Math.round((1 - run.damage) * 100) + '%'
            : run.mission.name;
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
