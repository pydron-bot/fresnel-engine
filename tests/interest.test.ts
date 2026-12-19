import { test, expect } from 'vitest';
import { PropCells } from '../src/experimental/propCells';
import { box, encodeScene, type SceneDocument } from '../src/experimental/scene';
import { SceneReplica } from '../src/experimental/timeline';

function fixture() {
  const scene: SceneDocument = {
    version: 1,
    nodes: [
      box('root'),
      { ...box('child'), parent: 'root', prop: 'rock' },
      { ...box('east'), prop: 'pine' },
      { ...box('west'), position: [-1, 0, 0], prop: 'rock' },
    ],
  };
  return new PropCells(scene, 6);
}
test('persist edits independently from residency and reject wrong revisions atomically', () => {
  const cells = fixture();
  cells.setHidden('east', true);
  const data = cells.checkpoint('revA');
  const reopened = fixture();
  reopened.loadCheckpoint(data, 'revA');
  expect(reopened.members('0,0')).toEqual([]);
  expect(() => reopened.loadCheckpoint(fixture().checkpoint('revB'), 'revA')).toThrow();
  expect(() => reopened.loadCheckpoint(data.replace('east', 'missing'), 'revA')).toThrow();
  expect(reopened.checkpoint('revA')).toBe(data);
});

test('late join, changing interest, loss, duplication and stale delivery after resync', () => {
  const authority = fixture(),
    clients = [new SceneReplica(), new SceneReplica()];
  let seed = 19;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const queue: { due: number; deliver: () => boolean }[] = [];
  let bytes = 0,
    drops = 0,
    duplicates = 0,
    peak = 0;
  const interest = (i: number, tick: number) => new Set([(i === 0) === tick < 10 ? '0,0' : '-1,0']);
  for (let tick = 0; tick < 30; tick++) {
    if (tick === 20) authority.setHidden('east', true);
    clients.forEach((client, i) => {
      if (i === 1 && tick < 5) return;
      const payload = authority.visibleScene(interest(i, tick));
      bytes += new TextEncoder().encode(payload).length;
      if (random() < 0.25) {
        drops++;
        return;
      }
      const deliver = () => client.receive(tick, payload);
      queue.push({ due: tick + Math.floor(random() * 6), deliver });
      if (random() < 0.4) {
        duplicates++;
        queue.push({ due: tick + 12, deliver });
      }
    });
    peak = Math.max(peak, queue.length);
    for (let j = queue.length - 1; j >= 0; j--) if (queue[j].due <= tick) queue.splice(j, 1)[0].deliver();
  }
  expect(drops * duplicates * queue.length).toBeGreaterThan(0);
  clients.forEach((client, i) => expect(client.receive(30, authority.visibleScene(interest(i, 30)))).toBe(true));
  for (const packet of queue) expect(packet.deliver()).toBe(false);
  clients.forEach((client, i) => {
    expect(encodeScene(client.read())).toBe(authority.visibleScene(interest(i, 30)));
    expect(client.read().nodes.map((n) => n.id)).toEqual(i ? ['root', 'child'] : ['root', 'child', 'west']);
  });
  console.log({ bytesPerTick: bytes / 30, peak, drops, duplicates });
});

test('invalidates just the changed cells on checkpoint replacement', () => {
  const nodes = [0, 1, 12].map((x) => {
    const n = box('tree-' + x);
    n.prop = 'pine';
    n.position[0] = x;
    return n;
  });
  const cells = new PropCells({ version: 1, nodes }, 6);
  cells.restore(['tree-0', 'tree-12']);
  const checkpoint = cells.checkpoint('rev');
  cells.restore(['tree-1', 'tree-12']);
  expect(cells.applyCheckpoint(checkpoint, 'rev')).toEqual(['0,0']);
  expect(cells.applyCheckpoint(checkpoint, 'rev')).toEqual([]);
  expect(() => cells.applyCheckpoint(checkpoint, 'different')).toThrow();
  expect(cells.snapshot()).toEqual(['tree-0', 'tree-12']);
});
