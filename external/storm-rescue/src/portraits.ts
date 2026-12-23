/** Small faces for the radio and the results, drawn from the same colours the bodies wear. */
import { person, type PersonId } from './people';
import type { Speaker } from './script';

interface Face {
  skin: string;
  hair: string;
  coat: string;
  style: 'short' | 'tied' | 'long' | 'cap' | 'sou';
  beard?: boolean;
  young?: boolean;
  glasses?: boolean;
}
const EXTRA: Partial<Record<Speaker, Partial<Face>>> = {
  maren: { skin: '#dcae8c', hair: '#6d6a66', coat: '#f0b52c', style: 'tied', glasses: true },
  you: { skin: '#cf9f7e', hair: '#3a2c22', coat: '#e2541b', style: 'cap' },
  ida: { style: 'tied', young: true },
  liv: { style: 'tied' },
  pia: { style: 'long' },
  nils: { style: 'short', young: true },
  edda: { style: 'long', glasses: true },
  tor: { style: 'cap', beard: true },
  emeka: { style: 'short', beard: true },
  jonas: { style: 'sou', beard: true },
};

function face(who: Speaker): Face {
  const own = who !== 'maren' && who !== 'you' ? person(who as PersonId).look : null;
  return { skin: own?.skin ?? '#dcae8c', hair: own?.hair ?? '#444', coat: own?.shirt ?? '#e2541b', style: 'short', ...EXTRA[who] };
}

export function portrait(who: Speaker): string {
  const f = face(who);
  const cy = f.young ? 35 : 33, r = f.young ? 14.5 : 15;
  const back = f.style === 'long' ? `<path d="M15 34c0-13 7-20 17-20s17 7 17 20v14H15z" fill="${f.hair}"/>` : f.style === 'tied' ? `<path d="M45 26c7 3 8 12 5 20-3-2-6-6-7-11z" fill="${f.hair}"/>` : '';
  const top = {
    short: `<path d="M17 ${cy - 3}c-1-12 6-18 15-18s16 6 15 18c-3-6-6-9-9-9-7 2-13 1-16 0-2 2-4 5-5 9z" fill="${f.hair}"/>`,
    tied: `<path d="M17 ${cy}c-2-14 6-20 15-20s17 6 15 20c-2-8-7-12-12-13-6 4-14 5-18 13z" fill="${f.hair}"/>`,
    long: `<path d="M17 ${cy + 2}c-2-15 6-22 15-22s17 7 15 22c-1-9-6-14-13-15-5 5-13 6-17 15z" fill="${f.hair}"/>`,
    cap: `<path d="M16 ${cy - 6}c0-10 7-15 16-15s16 5 16 15z" fill="#22384a"/><path d="M15 ${cy - 7}h34v4H15z" fill="#182a38"/>`,
    sou: `<path d="M12 ${cy - 4}c3-13 10-18 20-18s17 5 20 18c-6-3-12-4-20-4s-14 1-20 4z" fill="#e0b62f"/><path d="M18 ${cy - 8}c8-2 20-2 28 0" stroke="#b98d17" stroke-width="1.6" fill="none"/>`,
  }[f.style];
  const beard = f.beard ? `<path d="M18 ${cy + 2}c0 11 6 17 14 17s14-6 14-17c-3 5-6 6-14 6s-11-1-14-6z" fill="${f.hair}"/>` : '';
  const glasses = f.glasses ? `<g fill="none" stroke="#2a2c30" stroke-width="1.3"><circle cx="26" cy="${cy + 1}" r="4.3"/><circle cx="38" cy="${cy + 1}" r="4.3"/><path d="M30.3 ${cy + 1}h3.4"/></g>` : '';
  return `<svg class="face" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" fill="#18394a"/><path d="M0 44c16-6 40-6 64 0v20H0z" fill="#0f2836"/>${back}`
    + `<path d="M8 66c1-13 10-18 24-18s23 5 24 18z" fill="${f.coat}"/><path d="M24 48l8 9 8-9" fill="none" stroke="rgb(0 0 0 / .28)" stroke-width="2"/><path d="M27 42h10v8q-5 4-10 0z" fill="${f.skin}"/><path d="M27 45q5 4 10 0v3q-5 4-10 0z" fill="rgb(0 0 0 / .16)"/>`
    + `<ellipse cx="32" cy="${cy}" rx="${r - 0.6}" ry="${r + 1.4}" fill="${f.skin}"/><path d="M46.6 ${cy}a14.6 16.4 0 0 1-14.6 16.4 17 17 0 0 0 8-31.6 14.6 16.4 0 0 1 6.6 15.2z" fill="rgb(0 0 0 / .1)"/>${beard}`
    + `<g fill="#1c1a1a"><ellipse cx="26" cy="${cy + 1}" rx="1.7" ry="2.1"/><ellipse cx="38" cy="${cy + 1}" rx="1.7" ry="2.1"/></g><path class="mouth" d="M28 ${cy + 9}q4 2.6 8 0" stroke="#5a2a22" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M22.6 ${cy - 4}q3-1.8 6 0M35.4 ${cy - 4}q3-1.8 6 0" stroke="${f.hair}" stroke-width="1.6" fill="none"/>${glasses}${top}</svg>`;
}
