// Render the actual skin and clips. Usage: node scripts/lathe/show-animal-face.mjs model.glb sheet.jpg [Walk]
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { launchGpuBrowser } from '../headless-gpu.mjs';
const [, , src, dst, body = 'Idle'] = process.argv;
const js = await build({
  stdin: { contents: `
    import * as T from 'three';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    window.draw = async (base64, body) => {
      const {scene: model, animations} = await new GLTFLoader().parseAsync(Uint8Array.from(atob(base64), c => c.charCodeAt(0)).buffer, '');
      const scene = new T.Scene(), renderer = new T.WebGLRenderer({antialias:true});
      renderer.setSize(240,240);
      renderer.setClearColor(0xd0dce4);
      scene.add(model, new T.HemisphereLight(0xfffaff,0xe4e8ff,1.85));
      const key = new T.DirectionalLight(0xfff8ea,2.2);
      key.position.set(3,5,4);
      scene.add(key);
      const mixer = new T.AnimationMixer(model);
      const find = name => animations.find(a => a.name === name);
      const eyes = [];
      model.traverse(o => { if(o.isSkinnedMesh && /^eye[-_]/i.test(o.name)) eyes.push(o); });
      if(eyes.length !== 2 || !find(body)) throw Error('Missing eyes or body clip: '+body+' / '+eyes.length);
      const canvas = document.createElement('canvas');
      canvas.width=7*240; canvas.height=510;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#1d2d40'; ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle='#fff';ctx.font='bold 17px sans-serif';ctx.textAlign='center';
      const samples={Idle:.85,Blink:.12,Listen:.52,Pant:.33,Yawn:1.12,Sniff:.3,Growl:.58};
      const head=model.getObjectByName('Head') || model.getObjectByName('head');
      const bind=head.getWorldQuaternion(new T.Quaternion()).invert();
      let focus;
      for (const [i,[name,t]] of Object.entries(samples).entries()){
        mixer.stopAllAction();
        const walk=mixer.clipAction(find(body)).play();
        walk.time=.18;
        const clip=find('Face_'+name);
        if (!clip || clip.duration < t) throw Error('Missing or short clip: '+name);
        mixer.clipAction(clip).play().time=t;
        mixer.update(0);
        model.updateMatrixWorld(true);
        const [l,r]=focus ??= eyes.map(e=>{ e.skeleton.update(); e.computeBoundingBox();return e.localToWorld(e.boundingBox.getCenter(new T.Vector3())); });
        const rot=head.getWorldQuaternion(new T.Quaternion()).multiply(bind);
        const span=l.distanceTo(r);
        const target=l.clone().lerp(r,.5).add(new T.Vector3(0,-.39,.12).multiplyScalar(span).applyQuaternion(rot));
        const h=span*2.28, camera=new T.OrthographicCamera(-h,h,h,-h,.001,100);
        for (const side of [0,1]){
          camera.position.set(side,0,1-side).applyQuaternion(rot).multiplyScalar(5).add(target);
          camera.up.set(0,1,0).applyQuaternion(rot);camera.lookAt(target);
          renderer.render(scene,camera);
          ctx.drawImage(renderer.domElement,i*240,30+240*side);
        }
        ctx.fillText(name,i*240+120,21);
      }
      return canvas.toDataURL('image/jpeg',.94).split(',')[1];
    };`, resolveDir: process.cwd() },
  bundle:true,write:false,
});
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: js.outputFiles[0].text });
  const jpg = await page.evaluate(args => window.draw(...args), [(await readFile(src)).toString('base64'), body]);
  await writeFile(dst,Buffer.from(jpg,'base64'));
} finally { await browser.close(); }
