// Line changes relative to the ancestor. A behavior holds at most 500 runnable lines.
type Patch = { at: number; end: number; lines: string[] };
export function edits(a: string[], b: string[]): Patch[] {
  if (a.length > 500 || b.length > 500) return [{ at: 0, end: a.length, lines: b }];
  const rows = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      rows[i][j] = a[i] === b[j] ? 1 + rows[i + 1][j + 1] : Math.max(rows[i + 1][j], rows[i][j + 1]);
  const out: Patch[] = [];
  let p: Patch | undefined;
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
      p = undefined;
      continue;
    }
    if (!p) {
      p = { at: i, end: i, lines: [] };
      out.push(p);
    }
    if (j < b.length && (i === a.length || rows[i][j + 1] > rows[i + 1][j])) p.lines.push(b[j++]);
    else p.end = ++i;
  }
  return out;
}

export function mergeLines(
  base: string,
  left: string,
  right: string,
  choose: (at: number, base: string, left: string, right: string) => string,
) {
  const a = base.split('\n'),
    out: string[] = [];
  const all = [
    ...edits(a, left.split('\n')).map((p) => ({ ...p, side: 0 })),
    ...edits(a, right.split('\n')).map((p) => ({ ...p, side: 1 })),
  ].sort((x, y) => x.at - y.at || x.end - y.end);
  let from = 0;
  for (let i = 0; i < all.length;) {
    const { at } = all[i];
    let end = all[i].end;
    out.push(...a.slice(from, at));
    const start = i++;
    while (i < all.length && (all[i].at < end || (all[i].at === at && all[i].end === end))) {
      end = Math.max(end, all[i++].end);
    }
    const variant = (side: number) => {
      const patches = all.slice(start, i).filter((x) => x.side === side);
      if (!patches.length) return;
      const lines = a.slice(at, end);
      for (const p of patches.reverse()) lines.splice(p.at - at, p.end - p.at, ...p.lines);
      return lines;
    };
    const l = variant(0),
      r = variant(1);
    if (l && r && JSON.stringify(l) !== JSON.stringify(r)) {
      const value = choose(at, a.slice(at, end).join('\n'), l.join('\n'), r.join('\n'));
      out.push(...(value === l.join('\n') ? l : r));
    } else out.push(...(l ?? r!));
    from = end;
  }
  return [...out, ...a.slice(from)].join('\n');
}
