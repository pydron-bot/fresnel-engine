/** Prototype (measurement only): three r186's node walk with the same results for less work. */
import * as THREE from 'three/webgpu';
/* eslint-disable */
const T: any = THREE;
let done = false;
export function installFastWalk(): void {
  if (done) return;
  done = true;
  const N = T.Node.prototype, V = T.VarNode.prototype, B = T.NodeBuilder.prototype;
  const plain = Object.prototype;
  const kids = function (this: any, ignores?: Set<any>) {
    const out: any[] = [];
    ignores?.add(this);
    const names = Object.getOwnPropertyNames(this);
    for (let k = 0; k < names.length; k++) {
      const property = names[k];
      if (property.charCodeAt(0) === 95) continue;
      const v = this[property];
      if (v === null || typeof v !== 'object' && typeof v !== 'function' || v === this || ignores?.has(v)) continue;
      if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) { const c = v[i]; if (c && c.isNode === true) out.push({ property, index: i, childNode: c }); } }
      else if (v.isNode === true) out.push({ property, childNode: v });
      else if (Object.getPrototypeOf(v) === plain) for (const s in v) { if (s.charCodeAt(0) === 95) continue; const c = v[s]; if (c && c.isNode === true) out.push({ property, index: s, childNode: c }); }
    }
    return out;
  };
  N._getChildren = kids;
  const getChildren = N.getChildren, setup = N.setup;
  N.setup = function (builder: any) {
    if (this.getChildren !== getChildren) return setup.call(this, builder);
    const p = builder.getNodeProperties(this), c = this._getChildren();
    for (let i = 0; i < c.length; i++) p['node' + i] = c[i].childNode;
    return p.outputNode || null;
  };
  V.isIntent = function (builder: any) { return this.intent && builder.getDataFromNode(this).forceDeclaration !== true; };
  const build = V.build, superBuild = Object.getPrototypeOf(V).build;
  V.build = function (builder: any, output: any = undefined) {
    if (builder.buildStage === 'setup' || arguments.length > 2) return build.apply(this, arguments);
    const ref = this.getShared(builder);
    if (this !== ref) return output === undefined ? ref.build(builder) : ref.build(builder, output);
    if (this.intent) { const d = builder.getDataFromNode(this); if (d.forceDeclaration !== true && d.assign !== true) return output === undefined ? this.node.build(builder) : this.node.build(builder, output); }
    return output === undefined ? superBuild.call(this, builder) : superBuild.call(this, builder, output);
  };
}
