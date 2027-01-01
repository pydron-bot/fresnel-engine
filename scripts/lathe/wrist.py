"""Takes the orange streak off the wrists of ready-made arms in gloves. Changes the file it is given."""
import sys, json, struct, io
import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, gaussian_filter, distance_transform_edt
p=sys.argv[1]; b=open(p,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; g=json.loads(b[20:20+n]); base=20+n+8
arms=[x for x in g['meshes'] if x['name']=='arms']
if not arms: print('no gloved arms here: nothing to do'); sys.exit()
m=[g['meshes'][i]['primitives'][0]['material'] for i in range(len(g['meshes'])) if g['meshes'][i]['name']=='arms'][0]; src=g['textures'][g['materials'][m]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']; bv=g['images'][src]['bufferView']
v=lambda i: b[base+g['bufferViews'][i].get('byteOffset',0):][:g['bufferViews'][i]['byteLength']]
a=np.asarray(Image.open(io.BytesIO(v(bv))).convert('RGB')).astype('f4'); mx,mn=a.max(-1),a.min(-1); sat=(mx-mn)/(mx+1); hue=(a[...,1]-mn)/(mx-mn+1)
bad=(mx>205)&(sat>0.8)&(hue<0.56); share=(bad&(mx>20)).sum()/max(1,(mx>20).sum())
if share>.03: print(f'{share:.0%} of the arms is orange: that is a glove or a sleeve, not a streak. Left as it is'); sys.exit()
bad=binary_dilation(bad,iterations=14)&(mx>20)
d,(iy,ix)=distance_transform_edt(bad|(mx<=20),return_indices=True); f=a[iy,ix]; soft=np.stack([gaussian_filter(f[...,c],9) for c in range(3)],-1); w=gaussian_filter(bad.astype('f4'),3)[...,None]; w=np.maximum(w,bad[...,None]); out=a*(1-w)+soft*w+(np.random.default_rng(1).normal(0,3,a.shape[:2])[...,None])*w
o=io.BytesIO(); Image.fromarray(out.clip(0,255).astype('uint8')).save(o,'JPEG',quality=90); print('orange',round(100*bad.mean(),2),'%')
B=bytearray()
for i,q in enumerate(g['bufferViews']):
    x=o.getvalue() if i==bv else v(i)
    while len(B)%4: B.append(0)
    q['byteOffset']=len(B); q['byteLength']=len(x); B+=x
while len(B)%4: B.append(0)
g['images'][src]['mimeType']='image/jpeg'; g['buffers'][0]['byteLength']=len(B); j=json.dumps(g,separators=(',',':')).encode(); j+=b' '*(-len(j)%4)
open(p,'wb').write(struct.pack('<III',0x46546C67,2,28+len(j)+len(B))+struct.pack('<II',len(j),0x4E4F534A)+j+struct.pack('<II',len(B),0x4E4942)+bytes(B))
