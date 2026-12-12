/**
 * High-Density GPU Prop Batcher (`PropInstancer`) for Fresnel Engine:
 *  - Renders thousands of placed world props (7,788+ in Curbside City!) in ~10 instanced draw calls
 *  - Supports streetlamps (night-dimmed emissive bulbs), tall/round/palm trees, hedges & flowering shrubs,
 *    and rich urban street furniture (hydrants, benches, dumpsters, food carts, vending machines, ATMs, etc.)
 *  - Automatically registers solid tree trunks into `CollisionWorld`
 */
import * as THREE from 'three';
import type { CollisionWorld } from '../physics/collision';
import type { MapPropDef } from './cityMap';

interface BoxSpec { w: number; h: number; d: number; y: number; hex: number; glowHex?: number; }
interface CylSpec { rt: number; rb: number; h: number; y: number; hex: number; }

const BOX_PROPS: Record<string, BoxSpec> = {
  bench:            { w: 1.85, h: 0.55, d: 0.62, y: 0.42, hex: 0x7c4f2b },
  dumpster:         { w: 2.15, h: 1.35, d: 1.35, y: 0.68, hex: 0x2f5e42 },
  vending_machine:  { w: 1.12, h: 1.95, d: 0.82, y: 0.98, hex: 0xd9383a, glowHex: 0x7fd8ff },
  atm:              { w: 0.92, h: 1.85, d: 0.72, y: 0.92, hex: 0x1e3a5f, glowHex: 0x38e8ff },
  food_cart_coffee: { w: 1.95, h: 1.45, d: 1.15, y: 0.74, hex: 0x8b4513, glowHex: 0xffc66e },
  food_cart_hotdog: { w: 1.95, h: 1.45, d: 1.15, y: 0.74, hex: 0xd97706, glowHex: 0xffd166 },
  fruit_stand:      { w: 2.45, h: 1.35, d: 1.25, y: 0.68, hex: 0x2f855a, glowHex: 0xf6c478 },
  mailbox:          { w: 0.52, h: 1.18, d: 0.52, y: 0.59, hex: 0x1d4ed8 },
  newspaper_box:    { w: 0.58, h: 1.08, d: 0.48, y: 0.54, hex: 0xd97706 },
  planter:          { w: 1.45, h: 0.62, d: 1.45, y: 0.31, hex: 0x8b7e74 },
  recycling_bin:    { w: 0.68, h: 1.05, d: 0.68, y: 0.52, hex: 0x2563eb },
  cafe_table:       { w: 1.15, h: 0.82, d: 1.15, y: 0.41, hex: 0xd4c5b2 },
  bike_rack:        { w: 2.1,  h: 0.72, d: 0.45, y: 0.36, hex: 0x94a3b8 },
  shopping_cart:    { w: 0.62, h: 0.95, d: 0.98, y: 0.48, hex: 0xcbd5e1 },
  milk_crates:      { w: 0.65, h: 0.58, d: 0.65, y: 0.29, hex: 0x0284c7 },
  cardboard_boxes:  { w: 0.85, h: 0.62, d: 0.75, y: 0.31, hex: 0xb08968 },
  old_sofa:         { w: 1.95, h: 0.82, d: 0.92, y: 0.41, hex: 0x6b4f4f },
  mattress:         { w: 1.85, h: 0.26, d: 1.15, y: 0.13, hex: 0xd6d3d1 },
  old_fridge:       { w: 0.85, h: 1.72, d: 0.78, y: 0.86, hex: 0xdbe4ef },
  loose_litter:     { w: 0.55, h: 0.08, d: 0.45, y: 0.04, hex: 0x9ca3af },
};

const CYL_PROPS: Record<string, CylSpec> = {
  hydrant:       { rt: 0.16, rb: 0.20, h: 0.84, y: 0.42, hex: 0xdc2626 },
  trash_bin:     { rt: 0.30, rb: 0.26, h: 0.94, y: 0.47, hex: 0x334155 },
  parking_meter: { rt: 0.09, rb: 0.10, h: 1.38, y: 0.69, hex: 0x64748b },
  bollard:       { rt: 0.13, rb: 0.15, h: 0.92, y: 0.46, hex: 0xeab308 },
  trash_bags:    { rt: 0.34, rb: 0.42, h: 0.58, y: 0.29, hex: 0x1e293b },
  tyres:         { rt: 0.38, rb: 0.38, h: 0.48, y: 0.24, hex: 0x18181b },
};

export class PropInstancer {
  readonly group = new THREE.Group();
  readonly totalPlaced: number;
  readonly lampCount: number;
  readonly treeCount: number;

  private readonly lampBulbMat: THREE.MeshStandardMaterial;
  private readonly glowPropMat: THREE.MeshStandardMaterial;

  constructor(
    scene: THREE.Scene,
    props: readonly MapPropDef[],
    collisionWorld?: CollisionWorld,
    heightAt: (x: number, z: number) => number = () => 0,
  ) {
    const lamps: MapPropDef[] = [];
    const tallTrees: MapPropDef[] = [];
    const roundTrees: MapPropDef[] = [];
    const palms: MapPropDef[] = [];
    const shrubs: { p: MapPropDef; hex: number; sx: number; sy: number; sz: number }[] = [];
    const boxes: { p: MapPropDef; s: BoxSpec }[] = [];
    const cyls: { p: MapPropDef; s: CylSpec }[] = [];
    const glows: { x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number; hex: number }[] = [];

    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      if (p.kind === 'streetlamp') {
        lamps.push(p);
      } else if (p.kind === 'tree_tall') {
        tallTrees.push(p);
        collisionWorld?.addCircle(`ptree-${i}`, p.x, p.z, 0.45, 'tree', 7);
      } else if (p.kind === 'tree_round') {
        roundTrees.push(p);
        collisionWorld?.addCircle(`ptree-${i}`, p.x, p.z, 0.45, 'tree', 6);
      } else if (p.kind === 'palm') {
        palms.push(p);
        collisionWorld?.addCircle(`ptree-${i}`, p.x, p.z, 0.42, 'tree', 8);
      } else if (p.kind === 'shrub' || p.kind === 'shrub_flower' || p.kind === 'hedge' || p.kind === 'potted_plant') {
        const hex = p.kind === 'shrub_flower' ? 0xd946ef : p.kind === 'hedge' ? 0x2d6a3e : 0x3b7a48;
        const sx = p.kind === 'hedge' ? 1.8 : p.kind === 'potted_plant' ? 0.52 : 0.95;
        const sy = p.kind === 'hedge' ? 0.95 : p.kind === 'potted_plant' ? 0.85 : 0.78;
        const sz = p.kind === 'hedge' ? 0.85 : sx;
        shrubs.push({ p, hex, sx, sy, sz });
      } else if (BOX_PROPS[p.kind]) {
        const s = BOX_PROPS[p.kind];
        boxes.push({ p, s });
        if (s.glowHex) {
          glows.push({
            x: p.x,
            y: heightAt(p.x, p.z) + s.h + 0.16,
            z: p.z,
            sx: s.w * 0.72,
            sy: 0.24,
            sz: s.d * 0.72,
            rot: p.heading ?? 0,
            hex: s.glowHex,
          });
        }
      } else if (CYL_PROPS[p.kind]) {
        cyls.push({ p, s: CYL_PROPS[p.kind] });
      }
    }

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    // 1. Streetlamps (2 draw calls: poles + warm emissive bulbs!)
    this.lampBulbMat = new THREE.MeshStandardMaterial({ color: 0xfff0cc, emissive: 0xffc66e, emissiveIntensity: 3.8 });
    if (lamps.length > 0) {
      const poleMesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.08, 0.13, 6.2, 6),
        new THREE.MeshStandardMaterial({ color: 0x2c3442, roughness: 0.52, metalness: 0.62 }),
        lamps.length,
      );
      const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 7, 5), this.lampBulbMat, lamps.length);
      for (let i = 0; i < lamps.length; i++) {
        const l = lamps[i];
        const y = heightAt(l.x, l.z);
        dummy.position.set(l.x, y + 3.1, l.z);
        dummy.rotation.set(0, l.heading ?? 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(l.x + Math.sin(l.heading ?? 0) * 0.75, y + 6.2, l.z + Math.cos(l.heading ?? 0) * 0.75);
        dummy.updateMatrix();
        bulbMesh.setMatrixAt(i, dummy.matrix);
      }
      poleMesh.instanceMatrix.needsUpdate = true;
      bulbMesh.instanceMatrix.needsUpdate = true;
      this.group.add(poleMesh, bulbMesh);
    }

    // 2. Urban Forest Trunks + Conifer / Deciduous / Palm Crowns (4 draw calls total!)
    const totalTrees = tallTrees.length + roundTrees.length + palms.length;
    if (totalTrees > 0) {
      const trunkMesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.16, 0.28, 1.0, 6),
        new THREE.MeshStandardMaterial({ color: 0x6b472c, roughness: 0.92 }),
        totalTrees,
      );
      trunkMesh.castShadow = true;
      let ti = 0;
      const addTrunk = (p: MapPropDef, h: number, tilt = 0) => {
        const y = heightAt(p.x, p.z);
        dummy.position.set(p.x, y + h * 0.5, p.z);
        dummy.rotation.set(tilt, p.heading ?? 0, 0);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(ti++, dummy.matrix);
      };
      tallTrees.forEach((p) => addTrunk(p, 3.4));
      roundTrees.forEach((p) => addTrunk(p, 2.8));
      palms.forEach((p) => addTrunk(p, 6.2, 0.09));
      trunkMesh.instanceMatrix.needsUpdate = true;
      this.group.add(trunkMesh);
    }

    if (tallTrees.length > 0) {
      const coneMesh = new THREE.InstancedMesh(
        new THREE.ConeGeometry(2.0, 5.4, 7),
        new THREE.MeshStandardMaterial({ color: 0x2f6b3c, roughness: 0.84 }),
        tallTrees.length,
      );
      coneMesh.castShadow = true;
      tallTrees.forEach((p, i) => {
        const y = heightAt(p.x, p.z);
        const sc = 0.85 + ((i * 37) % 35) * 0.01;
        dummy.position.set(p.x, y + 5.2 * sc, p.z);
        dummy.rotation.set(0, p.heading ?? i, 0);
        dummy.scale.set(sc, sc, sc);
        dummy.updateMatrix();
        coneMesh.setMatrixAt(i, dummy.matrix);
      });
      coneMesh.instanceMatrix.needsUpdate = true;
      this.group.add(coneMesh);
    }

    if (roundTrees.length + shrubs.length > 0) {
      const count = roundTrees.length + shrubs.length;
      const foliageMesh = new THREE.InstancedMesh(
        new THREE.IcosahedronGeometry(1.0, 1),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 }),
        count,
      );
      foliageMesh.castShadow = true;
      let idx = 0;
      roundTrees.forEach((p, i) => {
        const y = heightAt(p.x, p.z);
        const sc = 1.9 + ((i * 29) % 30) * 0.025;
        dummy.position.set(p.x, y + 4.3, p.z);
        dummy.rotation.set(0, i, 0);
        dummy.scale.set(sc, sc * 0.85, sc);
        dummy.updateMatrix();
        foliageMesh.setMatrixAt(idx, dummy.matrix);
        col.setHex(i % 3 === 0 ? 0x3a7d44 : i % 3 === 1 ? 0x4d8b46 : 0x2f6e3f);
        foliageMesh.setColorAt(idx, col);
        idx++;
      });
      shrubs.forEach((s) => {
        const y = heightAt(s.p.x, s.p.z);
        dummy.position.set(s.p.x, y + s.sy * 0.45, s.p.z);
        dummy.rotation.set(0, s.p.heading ?? 0, 0);
        dummy.scale.set(s.sx * 0.65, s.sy * 0.6, s.sz * 0.65);
        dummy.updateMatrix();
        foliageMesh.setMatrixAt(idx, dummy.matrix);
        col.setHex(s.hex);
        foliageMesh.setColorAt(idx, col);
        idx++;
      });
      foliageMesh.instanceMatrix.needsUpdate = true;
      if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true;
      this.group.add(foliageMesh);
    }

    if (palms.length > 0) {
      // Sculpted Miami-deco flared palm frond crown (1 draw call!)
      const palmCrown = new THREE.InstancedMesh(
        new THREE.ConeGeometry(2.6, 1.35, 6),
        new THREE.MeshStandardMaterial({ color: 0x3b8c4a, roughness: 0.78 }),
        palms.length,
      );
      palmCrown.castShadow = true;
      palms.forEach((p, i) => {
        const y = heightAt(p.x, p.z);
        dummy.position.set(p.x, y + 6.4, p.z + 0.3);
        dummy.rotation.set(0, p.heading ?? i, 0);
        dummy.scale.set(1.1, 1.0, 1.1);
        dummy.updateMatrix();
        palmCrown.setMatrixAt(i, dummy.matrix);
      });
      palmCrown.instanceMatrix.needsUpdate = true;
      this.group.add(palmCrown);
    }

    // 3. Street Furniture Boxes & Cylinders + Glowing Kiosk Accents (3 draw calls total!)
    if (boxes.length > 0) {
      const bm = new THREE.InstancedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.16 }),
        boxes.length,
      );
      boxes.forEach(({ p, s }, i) => {
        const y = heightAt(p.x, p.z);
        dummy.position.set(p.x, y + s.y, p.z);
        dummy.rotation.set(0, p.heading ?? 0, 0);
        dummy.scale.set(s.w, s.h, s.d);
        dummy.updateMatrix();
        bm.setMatrixAt(i, dummy.matrix);
        col.setHex(s.hex);
        bm.setColorAt(i, col);
      });
      bm.instanceMatrix.needsUpdate = true;
      if (bm.instanceColor) bm.instanceColor.needsUpdate = true;
      this.group.add(bm);
    }

    if (cyls.length > 0) {
      const cm = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(1, 1, 1, 8),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.32 }),
        cyls.length,
      );
      cyls.forEach(({ p, s }, i) => {
        const y = heightAt(p.x, p.z);
        dummy.position.set(p.x, y + s.y, p.z);
        dummy.rotation.set(0, p.heading ?? 0, 0);
        dummy.scale.set(s.rb, s.h, s.rb);
        dummy.updateMatrix();
        cm.setMatrixAt(i, dummy.matrix);
        col.setHex(s.hex);
        cm.setColorAt(i, col);
      });
      cm.instanceMatrix.needsUpdate = true;
      if (cm.instanceColor) cm.instanceColor.needsUpdate = true;
      this.group.add(cm);
    }

    this.glowPropMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 3.0 });
    if (glows.length > 0) {
      const gm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.glowPropMat, glows.length);
      glows.forEach((g, i) => {
        dummy.position.set(g.x, g.y, g.z);
        dummy.rotation.set(0, g.rot, 0);
        dummy.scale.set(g.sx, g.sy, g.sz);
        dummy.updateMatrix();
        gm.setMatrixAt(i, dummy.matrix);
        col.setHex(g.hex);
        gm.setColorAt(i, col);
      });
      gm.instanceMatrix.needsUpdate = true;
      if (gm.instanceColor) gm.instanceColor.needsUpdate = true;
      this.group.add(gm);
    }

    this.lampCount = lamps.length;
    this.treeCount = totalTrees;
    this.totalPlaced = lamps.length + totalTrees + shrubs.length + boxes.length + cyls.length;
    scene.add(this.group);
  }

  update(night: number): void {
    this.lampBulbMat.emissiveIntensity = 0.8 + night * 5.2;
    this.glowPropMat.emissiveIntensity = 1.0 + night * 3.6;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).geometry.dispose();
        const m = (o as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m.dispose();
      }
    });
  }
}
