import sys,pickle; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,pbf,zlib,collections
X=pickle.load(open(ov.R+'/raw/idx.pkl','rb')); 
for k in (0,1): print(k,[ (f,round((e-a)/1e6,2)) for kk,f,a,e in X if kk==k][::12])
P=pbf.Planet(); w=[x for x in X if x[0]==1][60]; a,e,k,f,raw=P.block(w[2]); print(e-a,len(raw),[(q,len(v) if isinstance(v,(bytes,)) else v) for q,v in pbf.fields(raw)][:6])
import json; ids=json.load(open(ov.R+'/raw/wayids.json')); print(len(ids),ids[::100])
