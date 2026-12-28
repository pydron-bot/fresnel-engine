import sys,pickle,json; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,geo,numpy as np
G=pickle.load(open(ov.R+'/raw/grade.pkl','rb')); F=pickle.load(open(ov.R+'/raw/fit.pkl','rb')); c=ov.con(); L=geo.LCC(); f=lambda x:f"'{ov.R}/raw/{x}.parquet'"
def cross(A,B):
    """crossings of polyline A (stations) with polyline B; returns station of A"""
    out=[]
    a0,a1=A[:-1],A[1:]; 
    for b0,b1 in zip(B[:-1],B[1:]):
        lo=np.minimum(b0,b1)-12; hi=np.maximum(b0,b1)+12; i=np.nonzero(((a0>=lo)&(a0<=hi)).all(1))[0]
        if not len(i): continue
        r=a1[i]-a0[i]; s=b1-b0; q=b0-a0[i]; d=r[:,0]*s[1]-r[:,1]*s[0]; d=np.where(d==0,1e-12,d); t=(q[:,0]*s[1]-q[:,1]*s[0])/d; u=(q[:,0]*r[:,1]-q[:,1]*r[:,0])/d
        for k in np.nonzero((t>=0)&(t<1)&(u>=0)&(u<=1))[0]: out.append((i[k]+t[k])*10)
    return out
A={'wb':F['wb']['xy'][:34300],'eb':F['eb']['xy'][::-1][:34300]}; out={}
W=[(n,k,geo.wkb(bytes(w))[0]) for n,k,w in c.execute(f"select name,class,wkb from {f('water')}").fetchall()]
R=[(i,st,cl,n,rt,lv,fl,geo.wkb(bytes(w))[0][1]) for i,st,cl,n,rt,lv,fl,w in c.execute(f"select id,subtype,class,name,list_transform(routes,lambda r:coalesce(r.ref,r.name)),level_rules,road_flags,wkb from {f('segment')} where class not in ('footway','steps','path','track','bridleway')").fetchall()]
S=pickle.load(open(ov.R+'/raw/seg.pkl','rb')); main={i for k in (0,1) for i in pickle.load(open(ov.R+f'/raw/chain{k}.pkl','rb'))}
for nm in ('wb','eb'):
    g=G[nm]; X=[]
    for n,k,geom in W:
        if geom[0]=='L':
            for s in cross(A[nm],L.fwd(geom[1])): X.append((s,'water',k,n))
    for i,st,cl,n,rt,lv,fl,p in R:
        if i in main: continue
        for s in cross(A[nm],L.fwd(p)): X.append((s,st,cl,n or (rt[0] if rt else None)))
    X.sort(key=lambda x:x[0]); out[nm]=dict(cross=X)
    B=[]
    for u,v in g['bridges']:
        hit=[x for x in X if u-25<=x[0]<=v+25]; gr=np.nanmin(g['Z'][int(u//10):int(v//10)+1,30:51]) if u<342900 else None
        B.append(dict(s0=float(u),s1=float(v),over=[(x[1],x[2],x[3]) for x in hit],drop=float(g['h'][min(34299,int((u+v)/20))]-gr) if gr else None))
    # crossings over us: not on a bridge of ours
    O=[x for x in X if x[1]!='water' and not any(u-25<=x[0]<=v+25 for u,v in g['bridges'])]
    out[nm].update(bridges=B,over=O)
    print(nm,'bridges',len(B),'total m',sum(b['s1']-b['s0'] for b in B),'roads over us',len(O), 'rail over us',sum(o[1]=='rail' for o in O))
    if nm=='wb':
        for b in B: print('  %.2f mi  %4.0f m  drop %4.1f'%(b['s0']/1609.344,b['s1']-b['s0'],b['drop'] or 0),b['over'])
pickle.dump(out,open(ov.R+'/raw/crossings.pkl','wb'))
print([ (round(x[0]/1609.344,2),x[3]) for x in out['wb']['cross'] if x[1]=='water' and x[2]=='river'])
