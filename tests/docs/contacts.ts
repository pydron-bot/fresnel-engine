import { CollisionWorld, type CircleContact } from 'fresnel-engine';

export function walkIntoWall() {
  const world = new CollisionWorld();
  world.addBox('wall', -2, -0.25, 2, 0.25);
  const contacts: CircleContact[] = [];
  const player = world.resolveCircle(0, 0.45, 0.28, undefined, undefined, contacts);
  return { z: player.z, contacts };
}
