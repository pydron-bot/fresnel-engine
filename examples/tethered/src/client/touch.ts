import { ROLES } from '../sim/roles.ts';
import { T, W } from '../sim/weapons.ts';
import type { Player } from '../sim/world.ts';
import { TouchState, type TouchAction } from './touchState.ts';
import './touch.css';

export type TouchPlayer = Pick<
  Player,
  'alive' | 'weapon' | 'vehicle' | 'seat' | 'role' | 'abilityCd' | 'nade' | 'nades' | 'nextRole' | 'traversalHint' | 'traversal' | 'slideT'
>;
const glyphs = {
  board: 'M4 5h16v14H4zM4 10h16M10 10v9M6.5 7.5h1',
  pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
  fire: 'M12 2v5m0 10v5M2 12h5m10 0h5M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M11 12h2',
  ads: 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  alt: 'M4 18l6-6-4-4 11-4-3 6 6 2-11 8 2-5z',
  jump: 'M5 11l7-7 7 7M5 19l7-7 7 7',
  crouch: 'M3 20h18M6 16h10l-6-4 4-5 4 4h3M16 4a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  dodge: 'M4 5l7 7-7 7m9-14 7 7-7 7',
  reload: 'M20 10a8 8 0 1 0-2 7M20 4v6h-6',
  swap: 'M4 8h15l-4-4M20 16H5l4 4',
  throw: 'M10 7V4h5l4 4M6 13l3-5h6l3 5v5l-3 3H9l-3-3zM6 14h12M12 9v11',
  throwAlt: 'M3 17h18M5 13c0-10 14-12 14 0m-4-3 4 4 3-5',
  ability: 'M12 2l8 5v10l-8 5-8-5V7zM13 6l-4 7h6l-4 5',
  use: 'M11 4h9v16h-9M3 12h12m-5-5 5 5-5 5',
};
const actions = {
  board: 'Scores',
  pause: 'Pause',
  stick: 'Move',
  fire: 'Fire',
  ads: 'Aim',
  alt: 'Alt',
  jump: 'Jump',
  crouch: 'Slide',
  dodge: 'Dodge',
  reload: 'Load',
  swap: 'Swap',
  throw: 'Throw',
  throwAlt: 'Roll',
  ability: 'Skill',
  use: 'Enter',
  role0: 'Assault',
  role1: 'Engineer',
  role2: 'Infiltrator',
  role3: 'Support',
} as const;
type Button = keyof typeof actions;
const buttons = Object.keys(actions) as Button[];
const altThrow = ['Roll', 'Roll', 'Chaff', 'Wire'];

/** The overlay only owns contacts that started on its controls or the playing canvas. */
export class TouchControls {
  readonly state = new TouchState();
  private root = document.createElement('div');
  private controls = {} as Record<Button, HTMLButtonElement>;
  private ready = false;
  private active = false;
  private mirrored = false;
  private mode = '';
  private stickRadius = 42;
  private weapon = -1;
  private readonly contacts = new Map<number, HTMLElement>();
  constructor(
    private canvas: HTMLElement,
    private activate: () => void,
    private pause: () => void,
    private look: (dx: number, dy: number) => void,
  ) {
    const root = this.root;
    root.id = 'touch-controls';
    root.hidden = true;
    const roles = document.createElement('div');
    roles.className = 'tt-roles';
    for (const action of buttons) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tt-control';
      btn.dataset.action = action;
      btn.tabIndex = -1;
      const title = actions[action];
      btn.setAttribute('aria-label', title);
      if (action in glyphs) {
        const d = glyphs[action as keyof typeof glyphs];
        btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + d + '"/></svg>';
      }
      const label = document.createElement('span');
      label.textContent = title;
      btn.appendChild(label);
      this.controls[action] = btn;
      (action.startsWith('role') ? roles : root).appendChild(btn);
    }
    root.appendChild(roles);
    document.body.appendChild(root);
    for (const el of [canvas, root]) {
      el.addEventListener('pointerdown', this.start);
      el.addEventListener('lostpointercapture', this.stop);
    }
    window.addEventListener('pointermove', this.drag);
    window.addEventListener('pointerup', this.stop);
    window.addEventListener('pointercancel', this.stop);
    window.addEventListener('resize', this.clear);
    window.addEventListener('blur', this.clear);
    document.addEventListener('visibilitychange', this.clear);
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  get visible() {
    return this.active;
  }
  private show(on: boolean) {
    if (on === this.active) return;
    this.active = on;
    this.root.hidden = !on;
    document.body.classList.toggle('touch-playing', on);
    if (!on) this.clear();
  }
  private start = (event: PointerEvent) => {
    if (!this.ready || (!this.active && event.pointerType === 'mouse')) return;
    const button = (event.target as Element).closest<HTMLButtonElement>('.tt-control');
    if (!button && event.currentTarget !== this.canvas) return;
    event.preventDefault();
    this.activate();
    this.show(true);
    const x = event.clientX,
      y = event.clientY;
    const freeMove =
      (this.mirrored ? innerWidth - x : x) < innerWidth * 0.39 &&
      y > innerHeight * 0.45 &&
      !this.controls.stick.hidden;
    const action = (button?.dataset.action ?? (freeMove ? 'stick' : 'look')) as TouchAction;
    let ox = x,
      oy = y;
    if (action === 'stick') {
      const box = this.controls.stick.getBoundingClientRect();
      this.stickRadius = box.width * 0.36;
      if (button) {
        ox = box.left + box.width / 2;
        oy = box.top + box.height / 2;
      }
    }
    const id = event.pointerId;
    if (!this.state.begin(id, action, ox, oy, action === 'stick' ? this.stickRadius : 48)) return;
    const owner = button ?? this.canvas;
    this.contacts.set(id, owner);
    if (owner.hasPointerCapture(id) === false) owner.setPointerCapture(id);
    if (action !== 'look') this.controls[action].classList.add('tt-down');
    if (action === 'stick') this.drag(event);
  };
  private drag = (e: PointerEvent) => {
    if (!this.contacts.has(e.pointerId)) return;
    const delta = this.state.drag(e.pointerId, e.clientX, e.clientY);
    if (delta) {
      const scale = 1.8 / Math.max(280, Math.min(innerWidth, innerHeight, 520));
      this.look(delta.x * scale, delta.y * scale);
    } else this.paint();
  };
  private stop = (e: PointerEvent) => {
    if (!this.contacts.delete(e.pointerId)) return;
    const id = e.pointerId,
      action = this.state.action(id);
    if (action === 'swap' && e.type === 'pointerup') this.state.drag(id, e.clientX, e.clientY);
    const pressed = this.state.end(id, e.type !== 'pointerup');
    if (action && action !== 'look') this.controls[action].classList.remove('tt-down');
    this.paint();
    if (pressed === 'pause') {
      this.hide();
      this.pause();
    }
  };
  clear = () => {
    const saved = [...this.contacts];
    this.contacts.clear();
    for (const [id, el] of saved) if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
    this.state.clear();
    for (const key of buttons) this.controls[key].classList.remove('tt-down');
    this.paint();
  };
  hide() {
    if (!this.ready) return;
    this.ready = false;
    document.body.classList.remove('touch-ready');
    this.show(false);
  }
  private paint() {
    const { stick, fire, ads } = this.controls;
    const { move, aim } = this.state;
    stick.style.setProperty('--dx', move.x * this.stickRadius + 'px');
    stick.style.setProperty('--dy', move.y * this.stickRadius + 'px');
    fire.style.setProperty('--dx', aim.x * 13 + 'px');
    fire.style.setProperty('--dy', aim.y * 13 + 'px');
    ads.setAttribute('aria-pressed', String(this.state.ads));
  }
  private label(key: Button, text: string) {
    const btn = this.controls[key],
      span = btn.lastElementChild!;
    if (span.textContent === text) return;
    span.textContent = text;
    btn.setAttribute('aria-label', text);
  }
  /** `rig`: what the driver of this vehicle can do besides steering. `repair`: something of yours to mend is in front of you. */
  frame(
    p: TouchPlayer,
    roles: boolean,
    pad: boolean,
    left: boolean,
    canUse: boolean,
    deployable: boolean,
    rig: { gun: boolean; flies: boolean } = { gun: false, flies: false },
    repair = false,
  ) {
    if (!this.ready) {
      this.ready = true;
      document.body.classList.add('touch-ready');
    }
    if (this.mirrored !== left) {
      this.clear();
      this.mirrored = left;
      document.body.classList.toggle('touch-left-handed', left);
    }
    const seated = p.vehicle >= 0,
      gunner = seated && p.seat === 1,
      foot = p.alive && !seated;
    const mode = !p.alive ? 'down' : !seated ? 'foot' : gunner ? 'gunner' : 'driver';
    if (mode !== this.mode) {
      this.clear();
      this.mode = mode;
      this.root.dataset.mode = mode;
    }
    this.show(!pad || this.state.count > 0);
    if (this.weapon !== p.weapon) {
      this.weapon = p.weapon;
      this.state.ads = false;
      this.paint();
    }
    const c = this.controls;
    const set = (key: Button, visible: boolean) => {
      if (c[key].hidden !== visible) return;
      c[key].hidden = !visible;
    };
    set('stick', p.alive && !gunner);
    const driver = p.alive && seated && !gunner;
    set('fire', foot || (p.alive && gunner) || (driver && rig.gun));
    for (const key of ['jump', 'crouch'] as const) set(key, foot || (driver && rig.flies));
    for (const key of ['dodge', 'swap', 'alt'] as const) set(key, foot);
    set('ads', foot && p.weapon !== W.Blade);
    set('use', canUse && p.alive);
    // Mending has its own place: a damaged vehicle is one you can also get into.
    set('reload', foot && (repair || (!canUse && p.weapon === W.Pistol)));
    c.reload.classList.toggle('tt-repair', foot && repair);
    this.label('reload', foot && repair ? 'Repair' : 'Load');
    set('throw', foot && p.nades > 0);
    set('throwAlt', foot && p.nades > 0);
    set('ability', foot ? roles : p.alive && seated && !gunner && deployable);
    const technique = p.traversal?.kind ?? p.traversalHint;
    this.label('jump', driver ? 'Up' : technique === 'vault' ? 'Vault' : technique === 'mantle' ? 'Climb' : 'Jump');
    this.label('crouch', driver ? 'Down' : 'Slide');
    c.jump.classList.toggle('tt-selected', foot && !!technique);
    c.crouch.classList.toggle('tt-selected', p.slideT > 0);
    this.label('use', seated ? 'Exit' : 'Enter');
    this.label('throw', p.nade === T.Mine ? 'Plant' : 'Throw');
    this.label('throwAlt', altThrow[p.nade] ?? 'Alt');
    const skill = ROLES[p.role]?.ability ?? 'skill';
    this.label(
      'ability',
      p.abilityCd > 0 ? Math.ceil(p.abilityCd) + 's' : seated ? 'Deploy' : skill === 'bulwark' ? 'Shield' : skill,
    );
    c.ability.classList.toggle('tt-cooling', p.abilityCd > 0);
    for (let i = 0; i < 4; i++) {
      const key = ('role' + i) as Button;
      set(key, !p.alive && roles);
      if (!p.alive && roles) c[key].classList.toggle('tt-selected', p.nextRole === i);
    }
  }
}
