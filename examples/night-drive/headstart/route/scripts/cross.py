import sys,pickle,time; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,geo,cog,numpy as np
nm=sys.argv[1]; F=pickle.load(open(ov.R+'/raw/fit.pkl','rb'))[nm]; L=geo.LCC(); q=F['xy']
if nm=='eb': q=q[::-1]           # both carriageways are listed from St. Louis to Springfield
q=q[:34300]                      # to mile 80 or so
d=np.gradient(q,axis=0); d/=np.hypot(*d.T)[:,None]; r=np.stack([d[:,1],-d[:,0]],1)   # right hand side when driving west
off=np.arange(-80,81,2.); D=cog.Dem(ov.R); Z=np.zeros((len(q),len(off)),'f4'); t=time.time()
for a in range(0,len(q),2000):
    p=q[a:a+2000,None]+r[a:a+2000,None]*off[None,:,None]; Z[a:a+2000]=D.h(L.inv(p),1); D.t={}
    print(a,round(time.time()-t),cog.ST,D.use,int(np.isnan(Z[a:a+2000]).sum()),flush=True)
np.savez_compressed(ov.R+f'/raw/cross_{nm}.npz',z=np.round(Z*100).astype('f4'),off=off)
