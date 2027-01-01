# Save and reopen progress · integration notes

[Current guide](../guides/save.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 3.4 `EventBus`, `SaveStore`, `SeededRandom`

```ts
type GameEvents = { hit: { targetId: number; damage: number }; checkpoint: { gate: number; time: number } };
const bus = new EventBus<GameEvents>();
const off = bus.on('hit', ({ targetId, damage }) => console.info(targetId, damage));
bus.once('checkpoint', ({ gate }) => console.info('first gate', gate));
bus.emit('hit', { targetId: 4, damage: 35 });
off();
```

`SaveStore` wraps `localStorage` with an in-memory fallback, for Node or private browsing. Its behaviour:

- **Copies in and out.** Data is deep-copied both ways, so callers can never mutate the cache or the defaults.
- **Per-field validation.** Each loaded field is checked against the type of its default; a field of the wrong type
  falls back to the default.
- **Migration.** A version change runs `migrate(old, fromVersion)`. Without it, or when it returns `null`, the save
  resets.
- **Reported write failures.** Failed writes show up in `persisted` / `lastError`.

```ts
// v2 renamed `best` to `bestLap`: migrate v1 saves instead of resetting them.
const store = new SaveStore('my-game', 2, { bestLap: 999, unlocked: [] as number[] }, {
  migrate: (old, fromVersion) => (fromVersion === 1 ? { bestLap: Number(old.best ?? 999) } : null),
});
const data = store.data; // deep copy; mutating it does not touch the store
data.unlocked.push(3);
store.save({ unlocked: data.unlocked, bestLap: 41.7 });
if (!store.persisted) console.warn('save failed', store.lastError); // quota / private mode
```

`SeededRandom` is a mulberry32 generator: the same seed gives the same sequence on every platform. It is not
cryptographically secure. Pass it where a system accepts an RNG: `DebrisSystem({ rng })`,
`TrafficSystem(…, { rng: () => r.next() })`, `SidewalkCrowdSim(…, { rng })`, `MusicDirector(…, { rng })`. Then a
fixed-step simulation is reproducible.

```ts
const rng = new SeededRandom(1234);
const spread = rng.range(-0.02, 0.02);
const debrisRng = rng.fork(7); // independent child stream, same for the same parent state + seed
const saved = rng.getState();
const a = rng.next();
rng.setState(saved);
console.assert(rng.next() === a); // replayable
```
