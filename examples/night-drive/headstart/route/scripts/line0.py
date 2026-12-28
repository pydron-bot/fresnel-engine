import sys,pickle; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,geo,numpy as np,re,collections
S=pickle.load(open(ov.R+'/raw/seg.pkl','rb')); W=pickle.load(open(ov.R+'/raw/ways.pkl','rb'))
C={}
for nm,k in (('wb',1),('eb',0)):
    ch=pickle.load(open(ov.R+f'/raw/chain{k}.pkl','rb')); P=[];at=0;seg=[]
    for i in ch:
        p=S[i]['p']; L=S[i]['len']; P.append(p if not P else p[1:]); seg.append((i,at,at+L)); at+=L
    P=np.concatenate(P); C[nm]=dict(ll=P,s=geo.cum(P),seg=seg); print(nm,len(P),at,at/1609.344)
pickle.dump(C,open(ov.R+'/raw/line0.pkl','wb'))
u=geo.utm15(C['wb']['ll']); print(u[0],u[-1])
L=geo.LCC(); x=L.fwd(C['wb']['ll']); d=np.hypot(*np.diff(x,axis=0).T).sum(); print('plane length',d,'ratio',d/C['wb']['s'][-1], 'roundtrip',np.abs(L.inv(x)-C['wb']['ll']).max())
ds=np.hypot(*np.diff(x,axis=0).T)/np.diff(C['wb']['s']); print('scale min max',ds.min(),ds.max())
T=collections.OrderedDict()
import glob,os
keys=[l.strip() for f in glob.glob(ov.R+'/raw/*.lst') for l in open(f)]
by=collections.defaultdict(list)
for q in keys:
    m=re.search(r'_x(\d+)y(\d+)_(.*)\.tif',q); by[int(m[1]),int(m[2])].append(m[3]) if ('one_meter' in q or '1M_15' in q) else None
for nm in ('wb',):
    for p,ss in zip(u,C[nm]['s']):
        T.setdefault((int(p[0]//10000),int(-(-p[1]//10000))),[ss,ss])[1]=ss
for k,v in T.items(): print(k,round(v[0]/1609.344,1),round(v[1]/1609.344,1),by.get(k))
