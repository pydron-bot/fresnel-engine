/**
 * Name and version the GPU tools (diagnostics report, benchmark baselines) stamp into their output, so a pasted
 * report always says which build it came from. Defaults to the engine; a game calls {@link setAppInfo} once.
 */
import { ENGINE_VERSION } from '../../version';

export interface AppInfo { name: string; version: string }
const info: AppInfo = { name: 'Fresnel Engine', version: ENGINE_VERSION };

/** Override the app name / version reported by diagnostics and benchmarks. */
export function setAppInfo(next: Partial<AppInfo>): void { Object.assign(info, next); }
/** The current app name / version. */
export function appInfo(): Readonly<AppInfo> { return info; }

/**
 * True in a bundler's development build (`import.meta.env.DEV`, set by Vite); false in production and in Node.
 * Read without depending on `vite/client` types so the engine compiles for any bundler.
 */
export const IS_DEV: boolean = !!(import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV;
