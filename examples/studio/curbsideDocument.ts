import { readMap } from '../curbside-city/workshop/roads';
import type { MapFile, MapProp } from '../curbside-city/workshop/mapFile';

// Keep authoring data verbatim. Curbside's reader fills defaults and normalises
// content for play, so serialising its output would rewrite untouched records.
export class CurbsideDocument {
  private past: string[] = [];
  private future: string[] = [];
  map: MapFile;
  private text: string;
  constructor(source: string) {
    this.text = source;
    this.map = this.check(source);
  }
  private check(text: string) {
    const parsed = readMap(text);
    const raw = JSON.parse(text);
    raw.props ??= [];
    raw.lots ??= [];
    raw.places ??= {};
    raw.places.spawn ??= parsed.places.spawn;
    return raw as MapFile;
  }
  edit(update: (data: MapFile) => void) {
    const next = structuredClone(this.map);
    update(next);
    const text = JSON.stringify(next);
    const verified = this.check(text);
    if (JSON.stringify(this.map) === text) return;
    this.past.push(this.text);
    if (this.past.length > 16) this.past.shift();
    this.future.length = 0;
    this.text = text;
    this.map = verified;
  }
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  history(redo: boolean) {
    const source = redo ? this.future : this.past;
    if (!source.length) return;
    (redo ? this.past : this.future).push(this.text);
    this.text = source.pop()!;
    this.map = this.check(this.text);
  }
  export() {
    return this.text;
  }
  replace(from: MapProp['kind'], to: MapProp['kind']) {
    this.edit((data) => {
      for (const p of data.props) if (p.kind === from) p.kind = to;
    });
  }
}
