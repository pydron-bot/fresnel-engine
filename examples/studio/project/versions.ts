import type { GameProject } from 'fresnel-engine/experimental';
import {
  keepVersion,
  quotaError,
  versionHour,
  listVersions,
  type Reason,
} from '../../../src/experimental/projectVersions';
import { illustrate } from './versionCard';

const short = 'Storage is short. Studio could not keep an extra version. Export a project ZIP to keep a backup.';
const warning = (error: unknown) =>
  quotaError(error) ? short : 'Versions · ' + (error instanceof Error ? error.message : String(error));
export function storageNotice(text: string) {
  const notice = document.createElement('div');
  notice.setAttribute('role', 'alert');
  notice.style.cssText =
    'position:fixed;bottom:12px;left:5%;width:90%;box-sizing:border-box;z-index:10000;padding:14px;background:#462c1a;color:#ffe1b3;border-radius:12px';
  notice.textContent = text;
  document.body.append(notice);
  setTimeout(() => notice.remove(), 9000);
}
/** Extra copies never block the primary action if space has run out. */
export async function checkpoint(p: GameProject, reason: Reason, notify = storageNotice) {
  try {
    const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
    if (estimate?.quota && estimate.usage !== undefined && estimate.quota - estimate.usage < 1024 * 1024)
      throw new DOMException('Storage full', 'QuotaExceededError');
    return await keepVersion(p, reason, illustrate);
  } catch (e) {
    notify(warning(e));
    return undefined;
  }
}
/** Check every minute, taking at most one version per active hour, across tabs. */
export function watchVersions(p: GameProject) {
  let observed = p.commitId;
  const opened = Date.now();
  let checking = false;
  const tick = async () => {
    if (checking || document.hidden || observed === p.commitId) return;
    checking = true;
    try {
      const at = (await listVersions(p)).items[0]?.at ?? opened;
      if (Date.now() - at < versionHour) return;
      const candidate = p.commitId;
      if (await checkpoint(p, 'Hour')) observed = candidate;
    } catch (e) {
      storageNotice(warning(e));
    } finally {
      checking = false;
    }
  };
  const timer = window.setInterval(tick, 60000);
  document.addEventListener('visibilitychange', tick);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', tick);
  };
}
