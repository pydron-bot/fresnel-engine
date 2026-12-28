import sys,pickle; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,geo,fit,numpy as np
S=pickle.load(open(ov.R+'/raw/seg.pkl','rb')); C=pickle.load(open(ov.R+'/raw/line0.pkl','rb')); F=pickle.load(open(ov.R+'/raw/fit.pkl','rb')); W=pickle.load(open(ov.R+'/raw/ways.pkl','rb'))
def marks(nm,n):
    """per station: bridge / covered / lanes / speed / surface, from the map, in St. Louis -> Springfield order"""
    N=len(F[nm]['xy']); T=C[nm]['s'][-1]; br=np.zeros(N,bool); cov=br.copy(); lan=np.zeros(N,int); sp=lan.copy(); su=np.zeros(N,int); B=[]
    way=np.zeros(N,'i8')
    for i,a,b in C[nm]['seg']:
        s=S[i]
        for f in s['flags'] or []:
            u,v=f['between'] or (0,1); u=a+u*(b-a); v=a+v*(b-a)
            if 'is_bridge' in f['values']: br[int(u//10):int(np.ceil(v/10))+1]=True; B.append((u,v))
            if set(f['values'])&{'is_tunnel','is_covered'}: cov[int(u//10):int(np.ceil(v/10))+1]=True
        for f in s['speed'] or []:
            u,v=f['between'] or (0,1); sp[int((a+u*(b-a))//10):int((a+v*(b-a))//10)+2]=f['max_speed']['value']
        for r in s['src']:
            if r[0] and r[0][0]=='w' and r[1]=='':
                w=int(r[0][1:].split('@')[0]); t=(W.get(w) or {}).get('tags',{}); u=a+float(r[2] or 0)*(b-a); v=a+float(r[3] or 1)*(b-a); k=slice(int(u//10),int(v//10)+2)
                lan[k]=int(t.get('lanes',0)); su[k]={'concrete':1,'asphalt':2}.get(t.get('surface'),0); way[k]=w
    if nm=='eb': br,cov,lan,sp,su,way=[x[::-1] for x in (br,cov,lan,sp,su,way)]; B=[(T-v,T-u) for u,v in B][::-1]
    return dict(br=br[:n],cov=cov[:n],lanes=lan[:n],speed=sp[:n],surf=su[:n],way=way[:n],bridges=sorted(B))
def dil(m,k): return np.convolve(m,np.ones(2*k+1),'same')>0
if __name__=='__main__':
    out={}
    for nm in ('wb','eb'):
        X=np.load(ov.R+f'/raw/cross_{nm}.npz'); Z=X['z']/100; off=X['off']; n=len(Z); M=marks(nm,n); lan=np.maximum(M['lanes'],2)
        # level and cross slope of the pavement: straight line through the points on the lanes, two rounds to throw out outliers
        w=(np.abs(off)[None]<=(lan*1.83)[:,None]).astype(float)
        for it in range(3):
            sw=w.sum(1); sx=(w*off).sum(1); sxx=(w*off*off).sum(1); sz=(w*Z).sum(1); sxz=(w*Z*off).sum(1); b=(sw*sxz-sx*sz)/np.maximum(sw*sxx-sx*sx,1e-9); a=(sz-b*sx)/sw
            e=Z-a[:,None]-b[:,None]*off; w=(np.abs(off)[None]<=(lan*1.83)[:,None])*(1/(1+(e/.08)**2))
        bad=dil(M['br'],2)|dil(M['cov'],3)
        t=np.arange(n,dtype=float); ww=np.where(bad,0,1.); z=a.copy()
        for it in range(6):
            h=fit.smooth(n,np.minimum(t,n-1.0001),z[:,None],np.where(ww>0,ww,1e-7),200.)[:,0]; r=z-h; ww=np.where(bad,0,1/(1+(r/.25)**2))
        g=np.gradient(h,10.)*100; good=~bad
        B=fit.smooth(n,np.minimum(t,n-1.0001),b[:,None],np.where(bad|(np.abs(b)>.12),1e-7,1.),30.)[:,0]
        print(nm,'stations',n,'bad',bad.mean().round(3),'raw-smooth rms %.3f p99 %.2f max %.2f'%(np.sqrt((r[good]**2).mean()),np.quantile(np.abs(r[good]),.99),np.abs(r[good]).max()))
        print('  height %.1f..%.1f grade min %.2f max %.2f share>4%% %.3f; raw 10 m grade max %.1f  climb %.0f m drop %.0f m'%(h.min(),h.max(),g.min(),g.max(),(np.abs(g)>4).mean(),np.abs(np.diff(z)[good[1:]&good[:-1]]).max()*10,np.clip(np.diff(h),0,None).sum(),-np.clip(np.diff(h),None,0).sum()))
        print('  bank: p5 %.3f p50 %.3f p95 %.3f max %.3f'%(*np.quantile(B,[.05,.5,.95]),np.abs(B).max()),'grade over 5% at mi',[round(x/160.9344,1) for x in np.nonzero(np.abs(g)>5)[0]][::15])
        big=np.nonzero(good&(np.abs(r)>1))[0]; print('  misses over 1 m at mi',sorted(set(np.round(big/160.9344,1)))[:40])
        side=np.where(np.abs(off)>=50,1,0); nat=np.nanmedian(np.where(side[None]>0,Z,np.nan),axis=1); 
        out[nm]=dict(h=h,bank=B,raw=a,bad=bad,Z=Z,off=off,**M); 
        k=F[nm]['k'] if nm=='wb' else -F[nm]['k'][::-1]; k=k[:n]; i=np.abs(k)>1/1500; print('  corr curvature/bank',np.corrcoef(k[i],B[i])[0,1])
    pickle.dump(out,open(ov.R+'/raw/grade.pkl','wb'))
