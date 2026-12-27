import { existsSync, statSync } from 'node:fs';
import { dirname, posix } from 'node:path';

const LIVE = 'https://deeek.org/fresnel-engine/';
/** Pages the site serves from another folder than the repository keeps them in (`build:games`, `build:storm-rescue`). */
const MOVED = {
  'examples/tethered/index.html': 'tether/index.html',
  'examples/curbside-city/index.html': 'curbside/index.html',
  'external/storm-rescue/index.html': 'storm-rescue/index.html',
};

/** Every page in the menu, in order. A `waiting` page may be missing and is never published. */
export function pagesOf(site) {
  return site.sections.flatMap((section) =>
    section.groups.flatMap((group) => group.pages.filter((page) => page.status !== 'waiting').map((page) => ({ ...page, section }))),
  );
}

/** The id GitHub gives a heading, so that one link works there and here. */
export function headingId(text, used = new Map()) {
  const id = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replaceAll(' ', '-');
  const seen = used.get(id);
  used.set(id, (seen ?? -1) + 1);
  return seen === undefined ? id : id + '-' + (seen + 1);
}

/** Where the site serves a page of the repository, from its root. */
export const siteAddress = (path) => MOVED[path] ?? path.replace(/^examples\//, '');

/** The address of an export in the API reference, as `examples/learn/main.ts` writes it. */
export const apiAddress = (name, entry) => '../learn/index.html#' + (entry.split('/')[1] ?? 'core') + '/' + name;

/**
 * Turns a link in a Markdown file into one for the reader. `problem` says what is wrong with it.
 * @param {string} href as written
 * @param {string} from the file it stands in
 * @param {{ site: object, anchors: (file: string) => Set<string>, exists?: (path: string) => boolean }} docs
 * @returns {{ href: string, kind: 'here' | 'page' | 'site' | 'github' | 'web', log?: boolean, path?: string, problem?: string }}
 */
export function resolveLink(href, from, { site, anchors, exists = existsSync }) {
  if (href.startsWith(LIVE)) {
    const path = href.slice(LIVE.length) || 'index.html';
    return { href: '../' + (/^[^?#]*\/$/.test(path) ? path + 'index.html' : path), kind: 'site' };
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(href)) return { href, kind: 'web' };
  const [address, hash = ''] = href.split('#');
  const id = decodeURIComponent(hash);
  if (!address) return { href, kind: 'here', problem: anchors(from).has(id) ? undefined : `no heading #${id} in ${from}` };
  const [file, query = ''] = address.split(/(?=\?)/);
  const path = posix.normalize(posix.join(dirname(from), decodeURIComponent(file))).replace(/\/$/, '');
  if (path.startsWith('..')) return { href, kind: 'web', problem: `${href} leads out of the repository` };
  if (!exists(path)) return { href, kind: 'web', problem: `${path} does not exist` };
  const problem = hash && path.endsWith('.md') && !anchors(path).has(id) ? `no heading #${id} in ${path}` : undefined;
  const page = pagesOf(site).find((one) => one.file === path);
  const tail = hash ? '#' + hash : '';
  if (page) return { href: page.name + '.html' + tail, kind: 'page', path, problem };
  if (/^(examples|external\/storm-rescue)\/.*\.html$/.test(path)) return { href: '../' + siteAddress(path) + query + tail, kind: 'site', path, problem };
  const folder = exists === existsSync && statSync(path).isDirectory();
  return { href: `${site.repository}/${folder ? 'tree' : 'blob'}/main/${path}${tail}`, kind: 'github', log: site.logs.includes(path), path, problem };
}
