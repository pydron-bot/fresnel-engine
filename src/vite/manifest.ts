/** A web app manifest: name, icons, `display`, `orientation` … written as given. */
export type WebManifest = Record<string, unknown>;

interface Picture {
  src?: string;
  sizes?: string;
  type?: string;
  purpose?: string;
  form_factor?: string;
}

/** The size of a PNG or JPEG picture, and whether it can have see-through parts; null for anything else. */
export function pictureSize(file: Uint8Array): { width: number; height: number; alpha: boolean } | null {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length > 32 && view.getUint32(0) === 0x89504e47) return { width: view.getUint32(16), height: view.getUint32(20), alpha: file[25] === 4 || file[25] === 6 };
  if (file.length < 4 || view.getUint16(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 < file.length; at += 2 + view.getUint16(at + 2)) {
    const marker = file[at + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: view.getUint16(at + 7), height: view.getUint16(at + 5), alpha: false };
  }
  return null;
}

const path = (src: string): string => src.replace(/^\.\//, '');

/** The files that only a browser's install dialog shows: a game doesn't store them for offline play. */
export function installScreenshots(manifest: WebManifest): string[] {
  return ((manifest.screenshots as Picture[] | undefined) ?? []).map((shot) => path(shot.src ?? ''));
}

/**
 * What keeps a game from being a whole app on a phone and a computer: a missing field, or an icon that isn't there or
 * isn't the size it says. `read` gives a file of the build by its path, or null. An empty list is what you want.
 * `offlineApp` prints these while it builds.
 */
export function manifestProblems(manifest: WebManifest, read: (path: string) => Uint8Array | null): string[] {
  const found: string[] = [];
  const text = (key: string): string => (typeof manifest[key] === 'string' ? (manifest[key] as string) : '');
  for (const key of ['name', 'short_name', 'description', 'id', 'start_url', 'scope', 'display', 'background_color', 'theme_color', 'orientation']) if (!text(key)) found.push(`no ${key}`);
  // Browsers read `id` from the root of the address, not from the game's folder.
  if (/^\.{1,2}(\/\.{0,2})*$/.test(text('id'))) found.push(`id “${text('id')}” is the root of the address: every game there that says so is one app. Give the game’s own path, such as “/my-game/”`);
  if (text('short_name').length > 12) found.push(`short_name “${text('short_name')}” is cut off under an icon: 12 letters at most`);
  if (text('display') && !/^(fullscreen|standalone|minimal-ui)$/.test(text('display'))) found.push(`display “${text('display')}” opens in a browser tab`);
  if (manifest.prefer_related_applications) found.push('prefer_related_applications keeps browsers from offering the game');
  for (const key of ['background_color', 'theme_color']) if (text(key) && !/^#[\da-f]{6}$/i.test(text(key))) found.push(`${key} “${text(key)}” is not a plain #rrggbb colour`);

  const measure = (what: string, one: Picture): { width: number; height: number } | null => {
    const file = one.src ? read(path(one.src)) : null;
    if (!file) return found.push(`${what} ${one.src} is not in the build`), null;
    const size = pictureSize(file);
    if (!size) return found.push(`${what} ${one.src} is not a PNG or JPEG picture`), null;
    if (`${size.width}x${size.height}` !== one.sizes) found.push(`${what} ${one.src} says ${one.sizes} and is ${size.width}x${size.height}`);
    return size;
  };
  const icons = (manifest.icons as Picture[] | undefined) ?? [];
  for (const icon of icons) measure('icon', icon);
  const has = (size: string, purpose: string): boolean => icons.some((icon) => icon.sizes === size && (icon.purpose ?? 'any').split(' ').includes(purpose));
  for (const size of ['192x192', '512x512']) if (!has(size, 'any')) found.push(`no ${size} icon`);
  if (!has('512x512', 'maskable')) found.push('no 512x512 icon with purpose “maskable”: Android would put a white ring round it');

  for (const shot of (manifest.screenshots as Picture[] | undefined) ?? []) {
    const size = measure('screenshot', shot);
    if (size && (Math.min(size.width, size.height) < 320 || Math.max(size.width, size.height) > 3840 || Math.max(size.width, size.height) > 2.3 * Math.min(size.width, size.height)))
      found.push(`screenshot ${shot.src} is not between 320 and 3840 pixels, or longer than 2.3 times its short side`);
  }
  return found;
}
