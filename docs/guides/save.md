# Save and reopen progress

Finish a round, reload, and check the result survives. Repeat with storage unavailable. The player needs to know whether a result will survive closing the page.

## Give the data a version

```ts
import { SaveStore } from 'fresnel-engine';

const store = new SaveStore('trail-progress', 2, {
  bestTime: 999,
  gates: [] as number[],
}, {
  migrate: (old, version) => {
    if (version !== 1 || typeof old.best !== 'number') return null;
    return { bestTime: old.best, gates: [] };
  },
});
const data = store.data;
if (!data.gates.includes(3)) data.gates.push(3);
store.save({ gates: data.gates, bestTime: Math.min(41.7, data.bestTime) });
if (!store.persisted) console.warn(store.lastError);
```

The returned data is a copy. Editing it alone cannot save. Choose a stable key per game and profile. Keep the old field names in migration tests even after the main code stops writing them.

## Save at a boundary

Write at a checkpoint or the end of a round. Synchronous browser storage and copying large arrays in a render loop will cause hitches. Save stable entity IDs and numeric state. Rebuild meshes and input listeners when reopening.

Local storage can be full, private or cleared by the user. Keep a session result visible when persistence fails. A second device will not see it without a separate transfer or account system.
