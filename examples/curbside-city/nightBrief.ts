import { onTap } from '../../src/ui/tap';
import type { NightCircuit } from './nightCircuit';
import './nightBrief.css';

// Each print shares the slatted dusk disc. Only the selected landscape enters the DOM.
const regions = [
  {
    map: 'city',
    label: 'The City',
    legend: 'City',
    art: `<path fill="var(--ink)" d="M0 186L27 176V149H42V122H54V106H63V122H70V170H92V159H115L128 172H134L147 141H165V103L179 94V160H189V119H211V154H228V178L260 186V245H0Z"/>
      <path stroke="var(--gold)" stroke-width="3" d="M48 128h6m5 0h6m-17 8h6m5 0h6m-17 8h6m5 0h6m107-32v36m22-19h12m-12 9h12m-12 9h12"/>
      <path stroke="var(--neon)" stroke-width="3" d="M8 188L104 175H153L252 188M0 205H260M0 224H260M13 245L112 175M246 245L146 175M130 196V179M130 244V212"/>
      <path stroke="var(--gold)" stroke-width="2" d="M57 104V82M174 96V72"/><circle cx="174" cy="70" r="3" fill="var(--neon)"/>`,
  },
  {
    map: 'lowkey',
    label: 'Low Key',
    legend: 'Island',
    art: `<g fill="var(--ink)">
      <path d="M2 196Q58 152 116 193L139 193L130 196Q95 201 79 215Q69 228 14 227ZM21 214Q47 150 39 84L46 82Q61 157 43 214Z"/>
      <path id="key-palm" d="M43 92Q24 80 2 112Q0 85 30 79Q10 68 1 73Q13 50 40 70Q28 46 14 44Q43 37 49 71Q63 38 92 59Q73 57 57 77Q91 59 113 94Q78 76 58 87Q82 97 70 127Q62 104 43 92Z"/>
      <use href="#key-palm" transform="translate(105 64) scale(-.52 .52)"/>
      <path d="M72 181Q73 142 80 106L85 108Q79 142 82 181ZM179 169L196 123L211 169ZM199 126L227 163H213Z"/>
      <path d="M174 171H232L222 180H182Z"/></g>
      <path stroke="var(--neon)" stroke-width="3" d="M6 209L49 199H103M97 217H175M110 229H164M136 204H234M183 194H222M19 233H75"/>
      <path stroke="var(--gold)" stroke-width="3" d="M121 187H163M108 196H158M102 208H139M139 237H152M175 185H195"/>`,
  },
  {
    map: 'northridge',
    label: 'Northridge',
    legend: 'Ridge',
    art: `<path fill="var(--ink)" d="M0 194L52 107L74 124L138 34L173 99L190 82L260 194V245H0Z"/>
      <path fill="#fcfaff" d="M86 108L138 34L168 90L141 66L147 92L126 73L101 111L105 92ZM32 141L52 107L74 124L57 120L61 133L48 122ZM177 98L190 82L216 124L188 99L193 109Z"/>
      <path fill="var(--neon)" opacity=".55" d="M138 34L173 99L190 82L231 151L187 117L177 141L155 110L163 153Z"/>
      <defs><g id="ridge-fir"><path fill="#0a1531" d="M19 0L5 30H12L1 51H11L0 75H38L26 51H36L25 30H33Z"/>
      <path stroke="var(--neon)" stroke-width="2" d="M19 6L10 25H15M15 32L6 47H13M14 54L5 70"/></g></defs>
      <use href="#ridge-fir" x="207" y="109"/><use href="#ridge-fir" transform="translate(10 88) scale(1.25)"/><use href="#ridge-fir" x="37" y="131"/>
      <path fill="var(--neon)" d="M85 245C116 215 225 209 143 185S135 149 151 145Q85 157 149 174Q253 203 159 229L130 245Z"/>
      <path stroke="var(--gold)" stroke-width="3" d="M50 244C116 205 192 211 132 188S101 162 107 159"/>`,
  },
  {
    map: 'sterling', label: 'Port Sterling', legend: 'Port',
    art: `<path fill="var(--ink)" d="M0 192H260V208H0ZM115 153H229L216 178H129ZM135 151V132H161V151ZM167 151V132H193V151Z"/>
      <path stroke="var(--ink)" stroke-width="8" fill="none" d="M30 193L62 60L97 193M14 99H204M47 133H81"/>
      <path stroke="var(--gold)" stroke-width="3" fill="none" d="M10 99L62 54L204 99M178 98V123M184 98V123"/>
      <path stroke="var(--neon)" stroke-width="4" d="M12 215H81M127 215H234M43 226H117M174 226H211M10 239H54M142 239H201"/>`,
  },
  {
    map: 'testlake',
    label: 'Test Lake',
    legend: 'Lake',
    art: `<path fill="var(--ink)" d="M0 158L43 145L85 161L123 148L171 166L208 147L260 161V171H0Z"/>
      <path stroke="var(--ink)" stroke-width="5" d="M53 196V94M204 196V94"/>
      <path stroke="var(--ink)" stroke-width="3" d="M17 184L53 99Q129 218 204 99L249 184M77 129V180M105 151V180M153 151V180M181 129V180"/>
      <path stroke="var(--neon)" stroke-width="6" d="M10 184H250"/>
      <path fill="var(--ink)" d="M90 245L118 187H142L170 245Z"/>
      <path stroke="var(--gold)" stroke-width="3" d="M130 237V218M130 209V195M48 197H89M169 197H208M175 224H215M66 211H88M195 208H246"/>
      <g fill="var(--ink)"><path d="M55 96V64H103V96Z"/><path d="M206 96V64H254V96Z"/></g>
      <path fill="#ffeec9" id="buoy-flag" d="M55 64H71V80H87V96H71V80H55ZM87 64H103V80H87Z"/>
      <use href="#buoy-flag" x="151"/>`,
  },
] as const;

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
  const region = regions.find((r) => r.map === run.mapId) ?? regions[0];
  panel.dataset.region = region.map;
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
  for (const option of regions) {
    const link = document.createElement('a');
    link.dataset.map = option.map;
    link.href = regionLink(option.map);
    link.textContent = option.label;
    if (option === region) {
      link.setAttribute('aria-current', 'page');
      link.onclick = (e) => e.preventDefault();
    }
    links.append(link);
  }
  document.body.append(panel);
  const get = (s: string) => panel.querySelector<HTMLElement>(s)!;
  const hud = document.createElement('div');
  hud.id = 'night-hud';
  hud.dataset.region = region.map;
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
