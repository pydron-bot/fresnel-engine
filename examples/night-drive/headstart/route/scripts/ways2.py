import sys,json,pickle,time; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,pbf2
S=pickle.load(open(ov.R+'/raw/seg.pkl','rb')); ch=[pickle.load(open(ov.R+f'/raw/chain{k}.pkl','rb')) for k in (0,1)]
own=lambda s:[(int(r[0][1:].split('@')[0]),float(r[2] or 0),float(r[3] or 1)) for r in s['src'] if r[0] and r[0][0]=='w' and r[1]=='']
W=set(); cons=set()
for i in ch[0]+ch[1]:
    s=S[i]
    if s['p'][:,0].max()<-93.27: continue
    W|={x[0] for x in own(s)}; cons|=set(s['con'])
n=len(W); on=[s for s in S.values() if not s['i44'] and (s['con'][0] in cons or s['con'][-1] in cons)]
for s in on:
    if s['con'][0] in cons:
        o=sorted(own(s),key=lambda x:x[1]); W.add(o[0][0])
print('main',n,'all',len(W),'touching',len(on),flush=True)
P=pbf2.P2(); P.idx=pickle.load(open(ov.R+'/raw/idx.pkl','rb'))+[(-1,0,0,0),(3,0,P.size,P.size)]
t=time.time(); d=P.fetch(1,W); print(time.time()-t)
pickle.dump(d,open(ov.R+'/raw/ways.pkl','wb')); pickle.dump(P.idx,open(ov.R+'/raw/idx2.pkl','wb'))
