import { writeFile } from 'node:fs/promises';
import { component, field } from 'fresnel-engine/experimental';

const settings = component('pit-kit/settings', {
  label: 'Pit Kit',
  fields: {
    banner: field.text('Sunset challenge', { label: 'Event name' }),
    paint: field.color('#ffc55e', { label: 'Start colour' }),
    goal: field.integer(20, { label: 'Time limit', min: 1, max: 300, hint: 'Seconds to reach the gate' }),
  },
});
const pack = {
  api: 1,
  engine: 9,
  id: 'pit-kit',
  version: '1.0.0',
  label: settings.label,
  fields: settings.fields,
  command: 'Set up a time trial',
  preset: {
    base: 'web',
    label: 'Timed challenge',
    bind: { accent: 'paint', subtitle: 'banner', seconds: 'goal' },
  },
};
await writeFile(new URL('pit-kit.studio.json', import.meta.url), JSON.stringify(pack, null, 2) + '\n');
