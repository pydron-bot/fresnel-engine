import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CurbsideDocument } from '../examples/studio/curbsideDocument';
import { readMap } from '../examples/curbside-city/workshop/roads';

describe.each(['sterling', 'testlake', 'city', 'lowkey', 'northridge', 'northpass', 'palmera'])('Studio · %s', (id) => {
  const file = readFileSync('examples/public/assets/curbside/maps/' + id + '.json', 'utf8');
  // A town exported from Studio has its street plants in a list of their own; a draft has them among its props.
  const text = 'planting' in JSON.parse(file) ? new CurbsideDocument(file).export() : file;
  it('preserves the exact file, road and mission records across replacement and history', () => {
    const doc = new CurbsideDocument(text);
    expect(doc.export()).toBe(text);
    expect(JSON.parse(doc.exportForGame())).toEqual(JSON.parse(file));
    const before = JSON.parse(text),
      kind = doc.map.props[0].kind;
    doc.replace(kind, 'picnic_table');
    const saved = JSON.parse(doc.export());
    expect(saved.content).toEqual(before.content);
    expect(saved.roads).toEqual(before.roads);
    expect(saved.lots).toEqual(before.lots);
    expect(readMap(doc.export()).props[0].kind).toBe('picnic_table');
    doc.history(false);
    expect(doc.export()).toBe(text);
    doc.history(true);
    expect(doc.map.props[0].kind).toBe('picnic_table');
  });
  it('leaves the document unchanged on invalid edits', () => {
    const doc = new CurbsideDocument(text);
    expect(() => doc.edit((m) => m.roads.nodes.splice(0, 1))).toThrow();
    expect(doc.canUndo).toBe(false);
    expect(doc.export()).toBe(text);
  });
});
