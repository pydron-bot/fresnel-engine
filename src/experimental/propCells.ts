import { encodeScene, type SceneDocument, type SceneNode } from './scene';

/** Stable, unique ownership for static leaf props. Keep collision and animation in the always-live scene. */
export class PropCells {
  private readonly cells = new Map<string, SceneNode[]>();
  private readonly owners = new Map<string, string>();
  private readonly hidden = new Set<string>();
  constructor(
    private readonly doc: SceneDocument,
    size: number,
  ) {
    if (!Number.isFinite(size) || size <= 0) throw new RangeError('Invalid cell size');
    const parents = new Set(doc.nodes.map((n) => n.parent));
    for (const n of doc.nodes) {
      if (!n.prop || n.parent !== null || parents.has(n.id) || n.falling || n.collider) continue;
      const key = Math.floor(n.position[0] / size) + ',' + Math.floor(n.position[2] / size);
      if (!this.cells.has(key)) this.cells.set(key, []);
      this.cells.get(key)!.push(n);
      this.owners.set(n.id, key);
    }
  }
  get count() {
    return this.owners.size;
  }
  owns(id: string) {
    return this.owners.has(id);
  }
  has(key: string) {
    return this.cells.has(key);
  }
  members(key: string) {
    return (this.cells.get(key) ?? []).filter((n) => !this.hidden.has(n.id));
  }
  /** Session changes are stored independently of loaded meshes. */
  setHidden(id: string, value: boolean) {
    const key = this.owners.get(id);
    if (!key) throw Error('Unknown streamed prop');
    if (value) this.hidden.add(id);
    else this.hidden.delete(id);
    return key;
  }
  /** Full scene for a client. Only static leaf props can leave interest independently. */
  visibleScene(interest: ReadonlySet<string>) {
    return encodeScene({
      ...this.doc,
      nodes: this.doc.nodes.filter((n) => {
        const key = this.owners.get(n.id);
        return key === undefined || (!this.hidden.has(n.id) && interest.has(key));
      }),
    });
  }
  /** Return just the cells whose presentation changed. Invalid data leaves the index untouched. */
  applyCheckpoint(text: string, sceneRevision: string): string[] {
    const previous = this.snapshot();
    this.loadCheckpoint(text, sceneRevision);
    const changed = new Set(previous);
    for (const id of this.hidden) if (!changed.delete(id)) changed.add(id);
    return [...new Set([...changed].map((id) => this.owners.get(id)!))].sort();
  }
  checkpoint(sceneRevision: string) {
    if (!sceneRevision) throw Error('Missing scene revision');
    return JSON.stringify({ version: 1, sceneRevision, hidden: this.snapshot() });
  }
  loadCheckpoint(text: string, sceneRevision: string) {
    const state = JSON.parse(text);
    if (
      !sceneRevision ||
      state?.version !== 1 ||
      state.sceneRevision !== sceneRevision ||
      !Array.isArray(state.hidden) ||
      new Set(state.hidden).size !== state.hidden.length
    )
      throw Error('Invalid prop checkpoint');
    this.restore(state.hidden);
  }
  snapshot() {
    return [...this.hidden].sort();
  }
  restore(ids: readonly string[]) {
    if (ids.some((id) => !this.owners.has(id))) throw Error('Unknown streamed prop');
    this.hidden.clear();
    for (const id of ids) this.hidden.add(id);
  }
}
