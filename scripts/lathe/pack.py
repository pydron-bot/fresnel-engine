"""Makes a model small enough for a phone's download: pictures as WebP at the sizes asked for, moves it doesn't need left out, and the dog's eyes turned forward."""
import sys, json, struct, io, math
import numpy as np
from PIL import Image
from glb import Glb, filled
src,dst,cs,ns,keep,eyes=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]),sys.argv[5].split(','),next((float((a.split('=')+['50'])[1]) for a in sys.argv[6:] if a.startswith('eyes')),None)
b=open(src,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; g=json.loads(b[20:20+n]); base=20+n+8
view=lambda i: b[base+g['bufferViews'][i].get('byteOffset',0):][:g['bufferViews'][i]['byteLength']]
data={i:bytearray(view(i)) for i in range(len(g['bufferViews']))}
color={g['textures'][m['pbrMetallicRoughness']['baseColorTexture']['index']]['source'] for m in g['materials'] if 'baseColorTexture' in m.get('pbrMetallicRoughness',{})}
clear={g['textures'][m['pbrMetallicRoughness']['baseColorTexture']['index']]['source'] for m in g['materials'] if m.get('alphaMode','OPAQUE')!='OPAQUE' and 'baseColorTexture' in m.get('pbrMetallicRoughness',{})} # cut out by their pictures
whole=Glb(src); patches={} # where the triangles lie on each picture, rough and shaded ones too: a black gap there reads as shade
for m in g['meshes']:
    for q in m['primitives']:
        M=g['materials'][q['material']] if 'material' in q else {}; asked=[*M.get('pbrMetallicRoughness',{}).values(),*M.values()]
        for i,k in {(g['textures'][t['index']]['source'],t.get('texCoord',0)) for t in asked if isinstance(t,dict) and 'index' in t}:
            patches.setdefault(i,[]).append(whole.acc(q['attributes'][f'TEXCOORD_{k}'])[whole.acc(q['indices']).astype(int).reshape(-1,3)])
# pictures that repeat have no gaps to fill
patches={i:np.concatenate(t) for i,t in patches.items()}; patches={i:t for i,t in patches.items() if t.min()>=-.001 and t.max()<=1.001}
for i,im in enumerate(g['images']):
    p=Image.open(io.BytesIO(bytes(data[im['bufferView']]))); cut=i in clear and p.mode in ('RGBA','LA','PA'); p=p.convert('RGBA' if cut else 'RGB'); s=cs if i in color else ns
    if i in patches and not cut: p=filled(p,patches[i])
    if max(p.size)>s: k=s/max(p.size); p=p.resize((round(p.width*k),round(p.height*k)),Image.LANCZOS)
    o=io.BytesIO(); p.save(o,'WEBP',quality=84 if i in color else 88,method=6); data[im['bufferView']]=o.getvalue(); im['mimeType']='image/webp'
for t in g['textures']: t['extensions']={'EXT_texture_webp':{'source':t.pop('source')}}
for k in ('extensionsUsed','extensionsRequired'): g[k]=sorted(set(g.get(k,[]))|{'EXT_texture_webp'})
there=[a['name'] for a in g.get('animations',[])]; gone=[k for k in keep if k and k not in there]
if gone: sys.exit(f"no such move: {', '.join(gone)}. This model has: {', '.join(there) or 'none'}")
if 'animations' in g: g['animations']=[a for a in g['animations'] if a['name'] in keep]
if eyes is not None:
    for m in g['meshes']:
        if not m['name'].startswith('eye'): continue
        at=m['primitives'][0]['attributes']; A=g['accessors'][at['POSITION']]; c=np.array([(a+z)/2 for a,z in zip(A['min'],A['max'])]); t=-math.copysign(math.radians(eyes),c[0]); R=np.array([[math.cos(t),0,math.sin(t)],[0,1,0],[-math.sin(t),0,math.cos(t)]])
        for key in ('POSITION','NORMAL'):
            a=g['accessors'][at[key]]; v=g['bufferViews'][a['bufferView']]; st=v.get('byteStride',12); assert a['componentType']==5126
            for q in range(a['count']):
                o=a.get('byteOffset',0)+q*st; x=np.array(struct.unpack_from('<3f',data[a['bufferView']],o)); x=R@(x-c)*1.04+c if key=='POSITION' else R@x; struct.pack_into('<3f',data[a['bufferView']],o,*x)
        g['materials'][m['primitives'][0]['material']]['pbrMetallicRoughness'].update(baseColorFactor=[.45,.45,.45,1],roughnessFactor=.12)
used=set()
def walk(o):
    if isinstance(o,dict):
        for k,x in o.items():
            if k=='bufferView': used.add(x)
            walk(x)
    elif isinstance(o,list): [walk(x) for x in o]
# only the numbers somebody still asks for
acc=set()
for m in g['meshes']:
    for p in m['primitives']: acc|=set(p['attributes'].values())|{p['indices']}|{x for t in p.get('targets',[]) for x in t.values()}
for s in g.get('skins',[]): acc.add(s['inverseBindMatrices'])
for a in g.get('animations',[]): [acc.update((s['input'],s['output'])) for s in a['samplers']]
am={o:i for i,o in enumerate(sorted(acc))}; g['accessors']=[g['accessors'][o] for o in sorted(acc)]
for m in g['meshes']:
    for p in m['primitives']: p['attributes']={k:am[x] for k,x in p['attributes'].items()}; p['indices']=am[p['indices']]; p.update({'targets':[{k:am[x] for k,x in t.items()} for t in p['targets']]} if 'targets' in p else {})
for s in g.get('skins',[]): s['inverseBindMatrices']=am[s['inverseBindMatrices']]
for a in g.get('animations',[]):
    for s in a['samplers']: s['input'],s['output']=am[s['input']],am[s['output']]
walk(g); vm={o:i for i,o in enumerate(sorted(used))}
def remap(o):
    if isinstance(o,dict):
        for k in o:
            if k=='bufferView': o[k]=vm[o[k]]
            else: remap(o[k])
    elif isinstance(o,list): [remap(x) for x in o]
remap(g); V=[g['bufferViews'][o] for o in sorted(used)]; B=bytearray()
for o,v in zip(sorted(used),V):
    while len(B)%4: B.append(0)
    v['byteOffset']=len(B); v['byteLength']=len(data[o]); B+=data[o]
while len(B)%4: B.append(0)
g['bufferViews']=V; g['buffers'][0]['byteLength']=len(B); j=json.dumps(g,separators=(',',':')).encode(); j+=b' '*(-len(j)%4)
open(dst,'wb').write(struct.pack('<III',0x46546C67,2,28+len(j)+len(B))+struct.pack('<II',len(j),0x4E4F534A)+j+struct.pack('<II',len(B),0x4E4942)+bytes(B)); print(dst.split('/')[-1],round((28+len(j)+len(B))/1e6,2),'MB')
