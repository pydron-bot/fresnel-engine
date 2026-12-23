/** Everyone there is to find. The bodies are `public/people/*.glb`; the colours are worn over them. */
export type PersonId = 'ida' | 'jonas' | 'liv' | 'nils' | 'edda' | 'tor' | 'pia' | 'emeka';
export type Body = 'sailor' | 'woman' | 'keeper';

export interface Look {
  body: Body;
  /** 1 a grown-up. */
  size?: number;
  skin: string;
  hair: string;
  shirt: string;
  pants: string;
  shoes?: string;
  accent?: string;
}
export interface Person {
  id: PersonId;
  name: string;
  /** One line for the results. */
  note: string;
  look: Look;
}

export const PEOPLE: readonly Person[] = [
  { id: 'ida', name: 'Ida Strand', note: 'sixteen, and grounded until spring', look: { body: 'woman', size: 0.95, skin: '#e8bd9c', hair: '#c98a3c', shirt: '#e23b2e', pants: '#26343f', accent: '#f2f0e8' } },
  { id: 'jonas', name: 'Jonas Halvorsen', note: 'only wanted to show them the seals', look: { body: 'sailor', skin: '#e0ad8a', hair: '#5a4028', shirt: '#3f6f8f', pants: '#4a4a44' } },
  { id: 'liv', name: 'Liv Halvorsen', note: 'counted the waves the whole way home', look: { body: 'woman', skin: '#f0c7a8', hair: '#3a2418', shirt: '#7c9a4a', pants: '#3a3340', accent: '#e9d9a8' } },
  { id: 'nils', name: 'Nils Halvorsen', note: 'aged seven, would like to go again', look: { body: 'sailor', size: 0.66, skin: '#f0c7a8', hair: '#8a5a2c', shirt: '#f0c22e', pants: '#2f5f8a', shoes: '#c43c2c' } },
  { id: 'edda', name: 'Edda Voss', note: 'forty years with the light', look: { body: 'keeper', skin: '#e6b99a', hair: '#d9d8d2', shirt: '#2f4f68', pants: '#5a4a3c' } },
  { id: 'tor', name: 'Tor Bakke', note: 'skipper of the Solveig', look: { body: 'sailor', size: 1.03, skin: '#cf9a78', hair: '#8b8a86', shirt: '#e0661f', pants: '#30363a' } },
  { id: 'pia', name: 'Pia Lunde', note: 'kept the pumps running', look: { body: 'woman', skin: '#e3b190', hair: '#a4382a', shirt: '#e0661f', pants: '#30363a' } },
  { id: 'emeka', name: 'Emeka Obi', note: 'got the flares up', look: { body: 'sailor', skin: '#6e4630', hair: '#17120f', shirt: '#e0661f', pants: '#30363a' } },
];

export const person = (id: PersonId): Person => PEOPLE.find((p) => p.id === id)!;
