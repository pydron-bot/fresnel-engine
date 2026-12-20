import * as T from 'three/webgpu';
import { createBaySession, BAY_MAX_PEERS, type BaySession } from '../../src/experimental/baySession';
export function roomMarkers(scene: T.Scene) {
  let session: BaySession | undefined;
  let remote = false;
  const peers = new T.InstancedMesh(
    new T.CapsuleGeometry(0.29, 1.15, 3, 7),
    new T.MeshStandardMaterial({ color: 0x00e8c4, emissive: 0x045249 }),
    BAY_MAX_PEERS,
  );
  peers.count = 0;
  peers.frustumCulled = false;
  scene.add(peers);
  const position = new T.Matrix4();
  return {
    join(room: string, endpoint?: string) {
      const next = createBaySession(room, endpoint);
      session?.dispose();
      session = next;
      remote = endpoint !== undefined;
    },
    leave() {
      session?.dispose();
      session = undefined;
      remote = false;
      peers.count = 0;
    },
    get status() {
      return session?.status ?? 'solo';
    },
    get remote() {
      return remote;
    },
    get open() {
      return !!session?.open;
    },
    requestGate(x: number, z: number) {
      return session?.requestGate(x, z) ?? false;
    },
    get count() {
      return peers.count;
    },
    get active() {
      return !!session;
    },
    step(dt: number, x: number, z: number, open: boolean) {
      if (!session) return false;
      session.update(dt, x, z, !remote && open);
      peers.count = session.players.length;
      session.players.forEach((p, i) => peers.setMatrixAt(i, position.makeTranslation(p.x, 0.9, p.z)));
      if (peers.count) peers.instanceMatrix.needsUpdate = true;
      return session.open;
    },
  };
}
