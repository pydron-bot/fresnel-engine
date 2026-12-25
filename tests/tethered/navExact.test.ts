import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MAPS, PRACTICE_MAPS } from '../../examples/tethered/src/sim/map.ts';
import { buildNav, buildNavAsync, markGates, type NavGraph } from '../../examples/tethered/src/sim/nav.ts';

function digest(nav: NavGraph): { nodes: number; links: number; dead: number; sha256: string } {
  const h = createHash('sha256');
  let links = 0;
  let dead = 0;
  for (const n of nav.nodes) {
    if (n.dead) dead++;
    links += n.links.length;
    h.update(`${n.pos.x},${n.pos.y},${n.pos.z},${n.pad ? 1 : 0},${n.dead ? 1 : 0}|`);
    for (const l of n.links) h.update(`${l.to}:${l.cost}:${l.jump ? 1 : 0}:${l.gate ?? ''};`);
    h.update('\n');
  }
  return { nodes: nav.nodes.length, links, dead, sha256: h.digest('hex') };
}

// Golden hashes captured from buildNav before the fast-path / stuck-exit / async slicing changes.
const GOLDEN: Record<string, { nodes: number; links: number; dead: number; sha256: string }> = {
  terminal: { nodes: 2871, links: 22108, dead: 84, sha256: 'd01330398de10e7bb220e4157f7c798b783d986d0ec5c0d9fae675a395f025d4' },
  yard: { nodes: 887, links: 7118, dead: 16, sha256: '3c6c769b1705d758a09a79eee69a5a7d332d93ec64b777fa6dc8c0ddca1fb309' },
  deepcut: { nodes: 4307, links: 33663, dead: 460, sha256: 'df96f3feb8d486db67f96eec2ca0c340acb8a65173ff6964402b29b742124031' },
  smelter: { nodes: 1191, links: 8792, dead: 58, sha256: '0d35ac7e869f5e6d031155aea9fbbeda48c463f2a65c9187ebd1072220d3808f' },
  railhead: { nodes: 2741, links: 21592, dead: 166, sha256: '9c826df229c9ddd047ec3e96ff90754be5b696f0227afd886d7e1fb083d4eb14' },
  basin: { nodes: 15836, links: 146660, dead: 326, sha256: '65fac09b364354187b3190a5ab85dc55b6fa730a95aa3ab99ff3391f1c63dce8' },
  nightfall: { nodes: 1346, links: 10284, dead: 0, sha256: 'd39bbe1eb4139e462c0fac1c745e7986a57e85f8c2979e76fb58023e006b8d51' },
  rift: { nodes: 7944, links: 64092, dead: 996, sha256: 'e07328f32e39b5fd940c4f9d379703fd198deea743bd1ae25a99979d758bc593' },
  range: { nodes: 4278, links: 32658, dead: 23, sha256: 'bc7a443b8b4519a6f7d89961d1e2c49be84d27bd8e9da79a4ca53b9314e5756f' },
};

describe('TETHER buildNav exactness', () => {
  it('matches golden node/link graphs bit-for-bit on all 9 maps', () => {
    const all = { ...MAPS, ...PRACTICE_MAPS };
    for (const [id, make] of Object.entries(all)) {
      const map = make();
      const nav = buildNav(map);
      if (map.assault) markGates(nav, map.assault.gates);
      else if (map.shutters) markGates(nav, map.shutters);
      expect(digest(nav), id).toEqual(GOLDEN[id]);
    }
  }, 30000);

  it('produces identical graphs via sliced buildNavAsync', async () => {
    for (const id of ['basin', 'rift'] as const) {
      const map = MAPS[id]();
      const syncNav = buildNav(map);
      const asyncNav = await buildNavAsync(map, undefined, 12);
      expect(digest(asyncNav), id).toEqual(digest(syncNav));
    }
  }, 30000);
});
