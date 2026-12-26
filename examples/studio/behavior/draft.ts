/** Unsaved script text, kept for this tab. It says which version of the file it was started from, so a change made elsewhere hides nothing. */
export interface Draft {
  /** The checksum of that version. Empty for a file that is not saved yet. */
  base: string;
  text: string;
}
const PREFIX = 'studio:draft:';
/** For a browser that refuses to store anything. */
const memory = new Map<string, string>();
/** `file`: its ID, or the name of one that has none yet. */
export function drafts(project: string, file: string) {
  const key = PREFIX + JSON.stringify([project, file]);
  return {
    read(): Draft | undefined {
      let text = memory.get(key);
      try {
        text = sessionStorage.getItem(key) ?? text;
      } catch {}
      try {
        const d = JSON.parse(text ?? 'null') as Draft | null;
        if (typeof d?.base === 'string' && typeof d.text === 'string') return d;
      } catch {}
    },
    write(draft: Draft) {
      const text = JSON.stringify(draft);
      memory.set(key, text);
      try {
        sessionStorage.setItem(key, text);
      } catch {}
    },
    clear() {
      memory.delete(key);
      try {
        sessionStorage.removeItem(key);
      } catch {}
    },
  };
}
