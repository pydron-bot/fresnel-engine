/**
 * Get a text report off a device: clipboard (with the hidden-textarea fallback iOS Safari needs outside a secure
 * context), the share sheet (`navigator.share`, falling back to the clipboard) and file download. Used by
 * `DebugDiagnostics` and `GameBenchmark`.
 */

/** Copy `text` to the clipboard. Resolves to whether it worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the textarea fallback */
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    // No keyboard for it.
    ta.readOnly = true;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Open the share sheet with `text` (phones: Mail, Messages, Notes …); falls back to {@link copyText}. */
export async function shareText(title: string, text: string): Promise<'shared' | 'copied' | 'failed'> {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { share?: (d: { title?: string; text?: string }) => Promise<void> }) : null;
  if (nav?.share) {
    try {
      await nav.share({ title, text });
      return 'shared';
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'failed';
    }
  }
  return (await copyText(text)) ? 'copied' : 'failed';
}

/** Save `text` as a file download. */
export function downloadText(filename: string, text: string, mime = 'text/plain;charset=utf-8'): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Hand over `text` as a file: the share sheet on a touch device that takes files (Save to Files, Mail …), where a
 * download is easily lost, else {@link downloadText}. Resolves to what became of it; `closed`: the player put the sheet
 * away. Call it straight from a `click`: a share sheet opens for nothing else.
 */
export async function shareFile(filename: string, text: string, mime: string): Promise<'shared' | 'saved' | 'closed'> {
  const nav = typeof navigator === 'undefined' ? null : navigator;
  if (nav?.maxTouchPoints && typeof nav.canShare === 'function') {
    // Not every share sheet takes JSON; a text file they all do.
    for (const [name, type] of [[filename, mime], [`${filename}.txt`, 'text/plain']]) {
      const files = [new File([text], name, { type })];
      if (!nav.canShare({ files })) continue;
      try {
        await nav.share({ files });
        return 'shared';
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return 'closed';
      }
    }
  }
  downloadText(filename, text, mime);
  return 'saved';
}
