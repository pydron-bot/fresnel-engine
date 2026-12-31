/** What the settings sheet offers, on the title and in the pause menu alike. */
import type { SettingsSectionSpec } from '../../../src/index';
import type { SteeringMode } from '../../curbside-ui/curbsideSettings';
import { QUALITY_CHOICES, type QualityChoice } from '../pictureQuality';
import { DRIVE_MODES, driveMode, type DriveMode } from '../driving';
import type { CurbsideSettings } from '../parityUi';

/** The game's side of the settings: what they are now, and what changing one does. */
export interface SettingsPort {
  readonly settings: Readonly<CurbsideSettings>;
  apply(patch: Partial<CurbsideSettings>): void;
  vibration(): boolean;
  setVibration(on: boolean): void;
  handling(): DriveMode;
  quality(): QualityChoice;
  setQuality(choice: QualityChoice): void;
  /** What the choice made means, in a line. */
  qualityLine(): string;
  batterySaver(): boolean;
  setBatterySaver(on: boolean): void;
  /** True when the browser, WebGPU backend, and screen support extended-range HDR output. */
  hdrPossible?(): boolean;
  testSound(): void;
  practice(): void;
  replayOpening(): void;
  /** The performance report to the clipboard, and the whole session as a file; each says what became of it. */
  copyReport(): Promise<string>;
  shareSession(): Promise<string>;
  version: string;
  openVersions(): void;
}

/** The reading settings a save holds; anything it doesn't know is left at its default. */
export function savedReading(saved: Partial<Record<keyof CurbsideSettings, unknown>> | undefined): Pick<CurbsideSettings, 'textSize' | 'subtitles' | 'safeColours' | 'hud'> {
  const one = <T extends string>(value: unknown, of: readonly T[]): T => (of.includes(value as T) ? (value as T) : of[0]);
  return {
    textSize: one(saved?.textSize, ['normal', 'large', 'larger'] as const),
    subtitles: one(saved?.subtitles, ['on', 'large', 'off'] as const),
    safeColours: saved?.safeColours === true,
    hud: one(saved?.hud, ['smart', 'always', 'minimal'] as const),
  };
}

export function settingsSections(port: SettingsPort): SettingsSectionSpec[] {
  return [
    {
      id: 'audio',
      title: 'Audio',
      column: 0,
      controls: [
        {
          kind: 'toggle', id: 'sound', label: 'Sound',
          get: () => port.settings.sound,
          set: (v) => port.apply({ sound: v }),
        },
        {
          kind: 'action', id: 'testSound', label: 'Sound check', buttonText: 'Test sound',
          onAction: () => port.testSound(),
        },
        {
          kind: 'toggle', id: 'sound3d', label: '3D sound',
          get: () => port.settings.sound3d !== false,
          set: (v) => port.apply({ sound3d: v }),
        },
        {
          kind: 'slider', id: 'musicVol', label: 'Music', min: 0, max: 1, step: 0.05,
          get: () => port.settings.musicVol,
          set: (v) => port.apply({ musicVol: v }),
          format: (v) => `${Math.round(v * 100)}%`,
        },
        {
          kind: 'slider', id: 'radioVol', label: 'Car radio', min: 0, max: 1, step: 0.05,
          get: () => port.settings.radioVol ?? 0.8,
          set: (v) => port.apply({ radioVol: v }),
          format: (v) => `${Math.round(v * 100)}%`,
        },
        {
          kind: 'slider', id: 'scoreVol', label: 'Score', min: 0, max: 1, step: 0.05,
          get: () => port.settings.scoreVol ?? 0.8,
          set: (v) => port.apply({ scoreVol: v }),
          format: (v) => `${Math.round(v * 100)}%`,
        },
        {
          kind: 'toggle', id: 'pauseMusic', label: 'Music when paused',
          get: () => port.settings.pauseMusic === true,
          set: (v) => port.apply({ pauseMusic: v }),
        },
        {
          kind: 'slider', id: 'sfxVol', label: 'Effects', min: 0, max: 1, step: 0.05,
          get: () => port.settings.sfxVol,
          set: (v) => port.apply({ sfxVol: v }),
          format: (v) => `${Math.round(v * 100)}%`,
        },
        {
          kind: 'slider', id: 'voiceVol', label: 'Voices', min: 0, max: 1, step: 0.05,
          get: () => port.settings.voiceVol ?? 0.8,
          set: (v) => port.apply({ voiceVol: v }),
          format: (v) => `${Math.round(v * 100)}%`,
        },
      ],
    },
    {
      id: 'controls',
      title: 'Controls',
      column: 0,
      controls: [
        {
          kind: 'choice', id: 'steering', label: 'Top-down steering',
          options: [
            { value: 'directional' as SteeringMode, label: 'Point' },
            { value: 'classic' as SteeringMode, label: 'Classic' },
          ],
          get: () => (port.settings.touchSteering === 'classic' ? 'classic' : 'directional'),
          set: (v: SteeringMode) => port.apply({ touchSteering: v === 'classic' ? 'classic' : 'point' }),
        },
        {
          kind: 'slider', id: 'lookSensitivity', label: 'Look speed', min: 0.2, max: 2.5, step: 0.1,
          get: () => port.settings.lookSensitivity ?? 1,
          set: (v) => port.apply({ lookSensitivity: v }),
          format: (v) => `${v.toFixed(1)}×`,
        },
        {
          kind: 'toggle', id: 'invertY', label: 'Invert up and down', note: 'Pushing up looks down.',
          get: () => port.settings.invertY === true,
          set: (v) => port.apply({ invertY: v }),
        },
        {
          kind: 'toggle', id: 'leftHanded', label: 'Left-handed', note: 'Mirrors the touch controls and the display.',
          get: () => port.settings.leftHanded,
          set: (v) => port.apply({ leftHanded: v }),
        },
        {
          kind: 'toggle', id: 'haptics', label: 'Vibration',
          get: () => port.vibration(),
          set: (v) => port.setVibration(v),
        },
      ],
    },
    {
      id: 'driving',
      title: 'Driving',
      column: 1,
      controls: [
        {
          kind: 'choice', id: 'driving', label: 'Handling',
          options: DRIVE_MODES,
          get: () => port.handling(),
          set: (v) => port.apply({ driving: driveMode(v) }),
        },
        {
          kind: 'toggle', id: 'horizontalStick', label: 'Horizontal steering', note: 'Only left and right on the stick steer.',
          get: () => !!port.settings.horizontalStick,
          set: (v) => port.apply({ horizontalStick: v }),
        },
        {
          kind: 'action', id: 'course', label: 'Test course', buttonText: 'Practise',
          onAction: () => port.practice(),
        },
      ],
    },
    {
      id: 'display',
      title: 'Display',
      column: 1,
      controls: [
        {
          kind: 'choice', id: 'quality', label: 'Picture quality', note: () => port.qualityLine(),
          options: QUALITY_CHOICES.map((value) => ({ value, label: value === 'auto' ? 'Automatic' : value[0].toUpperCase() + value.slice(1) })),
          get: () => port.quality(),
          set: (v: string) => port.setQuality(v as QualityChoice),
        },
        {
          kind: 'choice', id: 'cameraStyle', label: 'Camera',
          options: [
            { value: 'overhead', label: 'Top-down' },
            { value: 'chase', label: 'Chase' },
          ],
          get: () => port.settings.cameraStyle,
          set: (v: string) => port.apply({ cameraStyle: v === 'chase' ? 'chase' : 'overhead' }),
        },
        {
          kind: 'toggle', id: 'reduceMotion', label: 'Reduce motion', note: 'Less shake and flashing, a still title, and menus that cut instead of slide.',
          get: () => !!port.settings.reduceMotion,
          set: (v) => port.apply({ reduceMotion: v }),
        },
        {
          kind: 'toggle', id: 'batterySaver', label: 'Battery saver', note: '30 frames a second.',
          get: () => port.batterySaver(),
          set: (v) => port.setBatterySaver(v),
        },
        {
          kind: 'toggle', id: 'crtFilter', label: 'Neon filter', note: 'More contrast and colour.',
          get: () => port.settings.crtFilter,
          set: (v) => port.apply({ crtFilter: v }),
        },
        ...(port.hdrPossible?.() ? [{
          kind: 'choice' as const, id: 'hdr', label: 'Brighter lights (HDR)', note: 'Brighter sun, headlights, and sirens on HDR screens. Default off.',
          options: [
            { value: 'off', label: 'Off' },
            { value: 'soft', label: 'Soft' },
            { value: 'full', label: 'Full' },
          ],
          get: () => port.settings.hdr ?? 'off',
          set: (v: string) => port.apply({ hdr: v === 'full' ? 'full' : v === 'soft' ? 'soft' : 'off' }),
        }] : []),
        {
          kind: 'toggle', id: 'dayCycle', label: 'Day and night', note: 'Off keeps the hour where it is.',
          get: () => port.settings.dayCycle,
          set: (v) => port.apply({ dayCycle: v }),
        },
      ],
    },
    {
      id: 'reading',
      title: 'Reading and colour',
      column: 0,
      controls: [
        {
          kind: 'choice', id: 'textSize', label: 'Text size',
          options: [
            { value: 'normal', label: 'Normal' },
            { value: 'large', label: 'Large' },
            { value: 'larger', label: 'Larger' },
          ],
          get: () => port.settings.textSize ?? 'normal',
          set: (v: string) => port.apply({ textSize: v as CurbsideSettings['textSize'] }),
        },
        {
          kind: 'choice', id: 'subtitles', label: 'Subtitles',
          options: [
            { value: 'off', label: 'Off' },
            { value: 'on', label: 'On' },
            { value: 'large', label: 'Large' },
          ],
          get: () => port.settings.subtitles ?? 'on',
          set: (v: string) => port.apply({ subtitles: v as CurbsideSettings['subtitles'] }),
        },
        {
          kind: 'choice', id: 'hud', label: 'Driving display', note: 'Smart shows each part when it matters. Minimal keeps only warnings.',
          options: [
            { value: 'smart', label: 'Smart' },
            { value: 'always', label: 'Always' },
            { value: 'minimal', label: 'Minimal' },
          ],
          get: () => port.settings.hud ?? 'smart',
          set: (v: string) => port.apply({ hud: v as CurbsideSettings['hud'] }),
        },
        {
          kind: 'toggle', id: 'safeColours', label: 'Colour-blind safe', note: 'Orange and blue in place of red and green. Markers keep their shapes and letters.',
          get: () => port.settings.safeColours === true,
          set: (v) => port.apply({ safeColours: v }),
        },
      ],
    },
    {
      id: 'about',
      title: 'About',
      column: 1,
      controls: [
        {
          kind: 'action', id: 'replayOpening', label: 'Opening', buttonText: 'Play it again',
          onAction: () => port.replayOpening(),
        },
        {
          kind: 'action', id: 'report', label: 'Performance report', note: 'Where it ran slowly and why. Nothing is sent: paste it where you like.', buttonText: 'Copy',
          needsClick: true,
          onAction: () => port.copyReport(),
        },
        {
          kind: 'action', id: 'session', label: 'Session file', note: 'This session in full.', buttonText: 'Share or save',
          needsClick: true,
          onAction: () => port.shareSession(),
        },
        {
          kind: 'action', id: 'versions', label: 'Version history', buttonText: `v${port.version}`,
          onAction: () => port.openVersions(),
        },
      ],
    },
  ];
}
