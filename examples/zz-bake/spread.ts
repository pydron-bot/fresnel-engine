// What a standard and a Lambert surface show when the environment (or three's DFG table) holds a bad value.
export async function spread({ THREE, TSL, r, sky, scene, camera, bake, look, half, say }: any) {
  const out: any[] = [];
  const s2 = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(50, 2, 0.1, 100); cam.position.set(0, 1.5, 6); cam.lookAt(0, 0, 0);
  const grabbed: any = {}; const up = r._textures.updateTexture; r._textures.updateTexture = function (t: any, ...a: any[]) { if (t?.name === 'DFG_LUT') grabbed.lut = t; return up.call(this, t, ...a); };
  bake(15.2);
  const env = sky.envRT.texture;
  const std = new THREE.MeshStandardNodeMaterial({ color: 0x888888, roughness: 0.85, metalness: 0 }); std.envMap = env; std.envMapIntensity = 0.16;
  const car = new THREE.MeshStandardNodeMaterial({ color: 0x3399ff, roughness: 0.3, metalness: 0.4 });
  const lam = new THREE.MeshLambertNodeMaterial({ color: 0x888888 });
  const g = new THREE.SphereGeometry(0.9, 32, 16); [std, car, lam].forEach((m, i) => { const o = new THREE.Mesh(g, m); o.position.x = (i - 1) * 2; s2.add(o); });
  s2.environment = env; s2.environmentIntensity = 0.35;
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(2, 4, 3); s2.add(sun, new THREE.HemisphereLight(0x99bbff, 0x332211, 0.6), new THREE.AmbientLight(0xffffff, 0.2));
  const rt = new THREE.RenderTarget(256, 128, { type: THREE.HalfFloatType });
  const kinds: any[] = []; s2.traverse((o: any) => { if (o.isMesh) kinds.push(o); });
  const shot = async (name: string) => { const res: any = { name };
    for (const [i, o] of kinds.entries()) { kinds.forEach((k) => (k.visible = k === o));
      const c = r.getClearColor(new THREE.Color()).clone(), al = r.getClearAlpha(); r.setClearColor(0, 0); r.setRenderTarget(rt); r.render(s2, cam); r.setRenderTarget(null); r.setClearColor(c, al); await new Promise((f) => setTimeout(f, 30));
      const a: any = await r.readRenderTargetPixelsAsync(rt, 0, 0, 256, 128); let nan = 0, inf = 0, zero = 0, n = 0, sum = 0;
      for (let p = 0; p < 256 * 128; p++) { if (!a[p * 4 + 3]) continue; n++; const v = a[p * 4 + 1]; if ((v & 0x7c00) === 0x7c00) { if (v & 0x3ff) nan++; else inf++; } else { const f = half(v); if (f <= 0) zero++; sum += f; } }
      res[['standard', 'car', 'lambert'][i]] = { n, nan: +(nan / n).toFixed(3), inf: +(inf / n).toFixed(3), zero: +(zero / n).toFixed(3), mean: +(sum / n).toFixed(4) }; }
    say(JSON.stringify(res)); out.push(res);
  };
  await shot('good');
  // 1. One NaN texel in the sky the bake draws (0/0 from a uniform), then the whole real chain.
  const z = TSL.uniform(0); const bad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, depthTest: false, transparent: false }));
  bad.material.fragmentNode = TSL.vec4(z.div(z), z.div(z), z.div(z), 1); bad.renderOrder = 99; bad.frustumCulled = false; bad.material.fog = false;
  for (const [name, dir, size] of [['one NaN texel in the sky', [0.31, 0.52, 0.8], 0.0079], ['one NaN texel straight up', [0.004, 1, 0.004], 0.0079], ['one NaN texel in the ground', [0.31, -0.52, 0.4], 0.0079]] as any) {
    const d = new THREE.Vector3(...dir).normalize(); const face = Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)); bad.position.copy(d).multiplyScalar(1 / face); bad.lookAt(0, 0, 0); bad.scale.setScalar(size);
    sky.envScene.add(bad); bake(15.2); const l = await look(sky.envRT); sky.envScene.remove(bad);
    say(name, JSON.stringify(l)); await shot(name);
  }
  bake(15.2); say('baked again without it', JSON.stringify(await look(sky.envRT))); await shot('baked again without it');
  // 2. The environment cleared to nothing (a bake that never ran, or whose target lost its contents).
  const clear = (v: number) => { const c = r.getClearColor(new THREE.Color()).clone(), al = r.getClearAlpha(); r.setClearColor(new THREE.Color(v, v, v), v ? 1 : 0); r.setRenderTarget(sky.envRT); r.clear(); r.setRenderTarget(null); r.setClearColor(c, al); };
  clear(0); await shot('environment all zero');
  clear(60000); await shot('environment 65000');
  clear(1e9); say('inf env', JSON.stringify(await look(sky.envRT))); await shot('environment infinite');
  bake(15.2); await shot('baked again');
  // 2b. Rubbish left in the bake's second target, where no pass ever draws or clears: does a bake read it?
  { const pp = sky.pmrem._pingPongRenderTarget, keep = sky.envRT; sky.envRT = pp; clear(1e9); sky.envRT = keep; say('second target filled', JSON.stringify(await look(pp))); bake(15.2); say('bake beside rubbish', JSON.stringify(await look(sky.envRT))); await shot('bake beside rubbish');
    bake(15.4); say('and the next bake', JSON.stringify(await look(sky.envRT))); clear(0); }
  bake(15.2);
  // 3. Three's own DFG table reading zero (only standard and physical materials read it, sun light included).
  const lut = grabbed.lut; say('dfg table found', !!lut);
  if (lut) {
    const keep = lut.image.data.slice(); lut.image.data.fill(0); lut.needsUpdate = true; r._textures.updateTexture(lut); await shot('DFG table all zero');
    s2.remove(sun); await shot('DFG table all zero, no sun'); s2.add(sun);
    const lamp = new THREE.PointLight(0xffffff, 5, 1); lamp.position.set(40, 0, 0); s2.add(lamp); await shot('DFG table all zero, and a lamp out of reach'); s2.remove(lamp);
    lut.image.data.set(keep); lut.needsUpdate = true; r._textures.updateTexture(lut); await shot('DFG table back');
  }
  return out;
}
