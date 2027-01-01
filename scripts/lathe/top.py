"""Paints what no drawing shows: shoulders, sleeves and crown from above. Takes the detail from the side that was drawn, mirrored over the edge."""
import sys, json, struct, io
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree
src,dst=sys.argv[1:3]; size=int(sys.argv[3]) if len(sys.argv)>3 else 2048
b=open(src,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; g=json.loads(b[20:20+n]); base=20+n+8
def view(i): v=g['bufferViews'][i]; o=base+v.get('byteOffset',0); return b[o:o+v['byteLength']]
def acc(i):
    a=g['accessors'][i]; t={5126:'f4',5123:'u2',5125:'u4',5121:'u1',5120:'i1',5122:'i2'}[a['componentType']]; c={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[a['type']]
    v=g['bufferViews'][a['bufferView']]; o=base+v.get('byteOffset',0)+a.get('byteOffset',0); st=v.get('byteStride'); w=np.dtype(t).itemsize*c
    r=np.frombuffer(b,t,a['count']*c,o) if not st or st==w else np.lib.stride_tricks.as_strided(np.frombuffer(b,t,(a['count']-1)*st//np.dtype(t).itemsize+c,o),(a['count'],c),(st,np.dtype(t).itemsize)).reshape(-1)
    r=r.reshape(a['count'],c).astype('f8')
    if a.get('normalized'): r=r/{'u2':65535,'u1':255,'i1':127,'i2':32767}[t]
    return r
mat=g['materials'][0]; ci=g['textures'][mat['pbrMetallicRoughness']['baseColorTexture']['index']]['source']; ni=g['textures'][mat['normalTexture']['index']]['source']
col=np.asarray(Image.open(io.BytesIO(view(g['images'][ci]['bufferView']))).convert('RGB')).astype('f4'); S=col.shape[0]
P=np.full((S,S,3),np.nan,'f4'); N=np.zeros((S,S,3),'f4')
for m in g['meshes']:
    if not m['name'].startswith('body'): continue
    for p in m['primitives']:
        a=p['attributes']; pos,nor,uv=acc(a['POSITION']),acc(a['NORMAL']),acc(a['TEXCOORD_0'])*S-0.5; idx=acc(p['indices']).astype(int).reshape(-1,3)
        for t in idx:
            u=uv[t]; x0,y0=np.floor(u.min(0)-2).astype(int).clip(0); x1,y1=np.ceil(u.max(0)+3).astype(int).clip(0,S)
            d=(u[1,1]-u[2,1])*(u[0,0]-u[2,0])+(u[2,0]-u[1,0])*(u[0,1]-u[2,1])
            if abs(d)<1e-9 or x1<=x0 or y1<=y0: continue
            X,Y=np.meshgrid(np.arange(x0,x1),np.arange(y0,y1)); e=1.5*max(np.ptp(u[:,0]),np.ptp(u[:,1]))/abs(d)
            w0=((u[1,1]-u[2,1])*(X-u[2,0])+(u[2,0]-u[1,0])*(Y-u[2,1]))/d; w1=((u[2,1]-u[0,1])*(X-u[2,0])+(u[0,0]-u[2,0])*(Y-u[2,1]))/d; w2=1-w0-w1
            ins=(w0>=-1e-4)&(w1>=-1e-4)&(w2>=-1e-4); rim=(w0>=-e)&(w1>=-e)&(w2>=-e)&np.isnan(P[y0:y1,x0:x1,0]); k=ins|rim
            W=np.stack([w0,w1,w2],-1)[k]; P[y0:y1,x0:x1][k]=W@pos[t]; N[y0:y1,x0:x1][k]=W@nor[t]
ok=~np.isnan(P[...,0]); p=P[ok]; q=N[ok]; q/=np.linalg.norm(q,axis=1,keepdims=True)+1e-9; c=col[ok]
tall=p[:,1].max(); hi=p[:,1]>tall*0.74; neck=tall*0.85; head=p[:,1]>neck+0.01
ny=q[:,1]; x=p[:,0]; ax=np.abs(x)
# the height to work round, for each slice along x: the middle of the sleeve, or a hand below the top of the shoulder
bins=np.linspace(0,ax.max()+1e-3,90); bi=np.digitize(ax,bins); yc=np.zeros(len(bins)+1); zc=np.zeros(len(bins)+1); use=hi&~head
for i in range(1,len(bins)):
    s=use&(bi==i)
    if s.sum()<30: yc[i],zc[i]=yc[i-1],zc[i-1]; continue
    top=np.percentile(p[s,1],99); near=s&(p[:,1]>top-0.16); yc[i]=max(top-0.085,(np.percentile(p[near,1],2)+top)/2); zc[i]=np.median(p[near,2])
yc=np.convolve(np.pad(yc,2,'edge'),np.ones(5)/5,'valid'); zc=np.convolve(np.pad(zc,2,'edge'),np.ones(5)/5,'valid')
E0=np.radians(58); ARM=float(sys.argv[4]) if len(sys.argv)>4 else 0.215
bad=hi&~head&(ny>0.50); W=np.clip((ny-0.42)/0.16,0,1)*(hi&~head)
hs=head; hc=np.array([0,np.percentile(p[hs,1],99.5)-0.11,np.median(p[hs,2])]); rel=p-hc; crown=hs&(np.degrees(np.arctan2(np.hypot(rel[:,0],rel[:,2]),rel[:,1]))<42)&('shoulders' not in sys.argv)
W=np.where(crown,np.clip((42-np.degrees(np.arctan2(np.hypot(rel[:,0],rel[:,2]),rel[:,1])))/12,0,1),W); W=np.where(~head&(ax<ARM),W*np.clip((ax-0.068)/0.02,0,1),W); bad=W>0
Q=p.copy(); s=bad&~head; dy=p[s,1]-yc[bi[s]]; dz=p[s,2]-zc[bi[s]]; r=np.hypot(dy,dz); a=np.arctan2(dz,dy); vest=ax[s]<ARM; sg=np.where((a>=0)&~vest,1,-1); a=np.where(vest,a*0.5,a); a2=sg*(2*E0-np.minimum(np.abs(a),E0)); Q[s,1]=yc[bi[s]]+r*np.cos(a2); Q[s,2]=zc[bi[s]]+r*np.sin(a2)
s=crown; a=np.arctan2(rel[s,2],rel[s,1]); r=np.hypot(rel[s,1],rel[s,2]); a2=-2*np.radians(46)-a; Q[s,1]=hc[1]+r*np.cos(a2); Q[s,2]=hc[2]+r*np.sin(a2)
sc=np.array([2.2,1,1]); new=c.copy()
for grp,good in ((bad&~head&(ax>=ARM),hi&~head&(ny<0.40)),(bad&~head&(ax<ARM),hi&~head&(ny<0.40)&(ax<ARM-0.01)&(ax>0.07)&(p[:,2]<zc[bi]-0.03)),(crown,hs&~crown&(rel[:,2]<0))):
    if not grp.any(): continue
    tr=cKDTree(p[good]*sc); d,i=tr.query(Q[grp]*sc,k=1,workers=3); new[grp]=c[good][i]; print(int(grp.sum()),'texels, farthest',round(float(d.max()),3),'m')
out=c*(1-W[:,None])+new*W[:,None]; col[ok]=out
def jpg(a,s,ql=88):
    im=Image.fromarray(a.clip(0,255).astype('uint8')); im=im.resize((min(s,im.width),round(im.height*min(s,im.width)/im.width)),Image.LANCZOS); o=io.BytesIO(); im.save(o,'JPEG',quality=ql,subsampling=0); return o.getvalue()
rep={ci:jpg(col,size)}
nm=np.asarray(Image.open(io.BytesIO(view(g['images'][ni]['bufferView']))).convert('RGB')).astype('f4'); k=S/nm.shape[0]
M=np.zeros((S,S),'f4'); M[ok]=W; M=np.asarray(Image.fromarray(M).resize(nm.shape[1::-1],Image.BILINEAR))[...,None]*0.75; rep[ni]=jpg(nm*(1-M)+np.array([128,128,255])*M,min(size,nm.shape[1]))
# put it together again
img={im['bufferView']:i for i,im in enumerate(g['images'])}; B=bytearray()
for i,v in enumerate(g['bufferViews']):
    d=rep.get(img.get(i),None) if i in img else None
    if i in img and d is not None: g['images'][img[i]]['mimeType']='image/jpeg'
    d=view(i) if d is None else d
    while len(B)%4: B.append(0)
    v['byteOffset']=len(B); v['byteLength']=len(d); B+=d
while len(B)%4: B.append(0)
g['buffers'][0]['byteLength']=len(B); j=json.dumps(g,separators=(',',':')).encode(); j+=b' '*(-len(j)%4)
open(dst,'wb').write(struct.pack('<III',0x46546C67,2,28+len(j)+len(B))+struct.pack('<II',len(j),0x4E4F534A)+j+struct.pack('<II',len(B),0x4E4942)+bytes(B)); print(dst,round((28+len(j)+len(B))/1e6,2),'MB')
