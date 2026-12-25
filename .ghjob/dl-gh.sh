cat > scripts/zz-dl.mjs <<'X'
import { launchGpuBrowser } from './headless-gpu.mjs'; const b=await launchGpuBrowser();
try{const p=await b.newPage(); for(const n of ['Sunrise.zip','Zoë.zip','Über Berg & Tal.zip']){const d=p.waitForEvent('download');await p.evaluate(n=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['x']));a.download=n;document.body.append(a);a.click()},n);console.log(process.env.LC_ALL,n,'->',(await d).suggestedFilename())}}finally{await b.close()}
X
for l in C C.UTF-8 ''; do LC_ALL=$l node scripts/zz-dl.mjs; done; locale | head -2
