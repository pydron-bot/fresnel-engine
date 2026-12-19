import { CollisionWorld } from '../../../src/physics/collision';
import { BreakablePanel, tileWaypoints, traceRay, type PanelPiece } from '../../../src/experimental/panel';
import { DebrisPool } from '../../../src/experimental/debris';
import { box, type SceneDocument } from '../../../src/experimental/scene';
import { SceneDeltaReplica, SceneReplicator } from '../../../src/experimental/replication';

export const pieces: PanelPiece[] = [];
for (let row = 0; row < 3; row++) {
  for (const column of [-2, -1, 0, 1, 2]) {
    const id = (y: number) => (column === 0 && y === 0 ? 'support' : column + '/' + y);
    pieces.push({
      id: id(row),
      anchored: row === 0,
      neighbors: row === 2 ? [] : [id(row + 1)],
      threshold: 5,
      center: [column * 1.46, row * 0.88 + 0.44, 0],
      size: [1.42, 0.84, 0.48],
    });
  }
}

export class Range {
  readonly world = new CollisionWorld();
  readonly debris = new DebrisPool({ capacity: 24 });
  readonly server = new SceneReplicator({ session: 'lab', maxHistory: 4 });
  readonly client = new SceneDeltaReplica('lab');
  private panel = this.createPanel();
  private tick = 0;
  private createPanel() {
    return new BreakablePanel(this.world, pieces, undefined, { debris: this.debris, shardsPerPiece: 8 });
  }
  reset() {
    this.panel.dispose();
    this.debris.clear();
    this.panel = this.createPanel();
  }
  hit() {
    const hit = this.inspect().ray.hit;
    if (hit) this.panel.commit(++this.tick, [{ id: hit.id, force: 6 }]);
  }
  inspect() {
    const ray = traceRay(this.world, [0, 0.42, 3], [0, 0, -1], 6);
    const route = tileWaypoints(
      [
        { id: 'near', minX: -0.72, maxX: 0.72, minZ: 0, maxZ: 4 },
        { id: 'far', minX: -0.72, maxX: 0.72, minZ: -4, maxZ: 0 },
      ],
      [{ a: 'near', b: 'far', blockers: ['support'] }],
      this.world,
      'near',
      'far',
      0.64,
      {
        startPos: [0, 3],
        endPos: [0, -3],
      },
    );
    return { ray, route };
  }
  document(): SceneDocument {
    return {
      version: 1,
      spawn: [0, 4],
      nodes: pieces
        .filter((p) => this.world.get(p.id))
        .map((p) => {
          const n = box(p.id);
          n.position = [p.center[0], p.center[1] - 0.5, 0]; // Studio floor is y = -0.5 m.
          n.scale = [...p.size];
          n.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
          n.preset = p.id === 'support' ? 'Support' : 'Concrete';
          n.surface.color = p.id === 'support' ? '#ff8238' : '#879db5';
          return n;
        }),
    };
  }
  sync(drop: boolean) {
    const message = this.server.buildPacket('observer', ++this.tick, this.document());
    if (!drop) {
      const result = this.client.receive(message.payload);
      if (result.ack) this.server.ack('observer', result.ack);
    }
    return { kind: message.kind, bytes: message.bytes, count: this.client.read().nodes.length };
  }
}
