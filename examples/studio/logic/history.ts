import { checkGraph, type Block, type LogicFile, type Wire, portOf } from './graph';
export function graphHistory(original: LogicFile) {
  const history: LogicFile[] = [structuredClone(original)];
  let cursor = 0;
  function change(write: (g: LogicFile) => void) {
    const next = structuredClone(history[cursor]);
    write(next);
    checkGraph(next);
    if (JSON.stringify(next) === JSON.stringify(history[cursor])) return;
    history.splice(++cursor, Infinity, next);
    if (cursor > 100) {
      history.shift();
      cursor--;
    }
  }
  return {
    get file() {
      return history[cursor];
    },
    get canUndo() {
      return cursor > 0;
    },
    get canRedo() {
      return cursor < history.length - 1;
    },
    undo() {
      if (cursor) cursor--;
    },
    redo() {
      if (cursor < history.length - 1) cursor++;
    },
    add(block: Block) {
      change((g) => g.blocks.push(block));
    },
    edit(id: string, field: string, value: number | string) {
      change((g) =>
        Object.assign(
          g.blocks.find((b) => b.id === id)!,
          { [field]: value },
        ),
      );
    },
    move(id: string, x: number, y: number) {
      change((g) =>
        Object.assign(
          g.blocks.find((b) => b.id === id)!,
          { x, y },
        ),
      );
    },
    remove(id: string) {
      change((g) => {
        g.blocks = g.blocks.filter((b) => b.id !== id);
        g.wires = g.wires.filter((w) => w.from !== id && w.to !== id);
      });
    },
    wire(w: Wire) {
      change((g) => {
        g.wires = g.wires.filter((f) => portOf(f) !== portOf(w));
        if (w.to) g.wires.push(w);
      });
    },
  };
}
