import sys,json,pickle,time; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,pbf,numpy as np
S=pickle.load(open(ov.R+'/raw/seg.pkl','rb')); ch=[pickle.load(open(ov.R+f'/raw/chain{k}.pkl','rb')) for k in (0,1)]
main=set(ch[0]+ch[1]); cons=set(k for i in main for k in S[i]['con'])
w=set(); own=lambda s:{int(r[0][1:].split('@')[0]) for r in s['src'] if r[0] and r[0][0]=='w' and r[1]==''}
for i in main: w|=own(S[i])
m=len(w)
# ramps: connected links, two steps
fr=set(cons); L=set()
for step in range(3):
    n=[s for s in S.values() if s['link'] and s['id'] not in L and set(s['con'])&fr]
    L|={s['id'] for s in n}; fr=set(k for s in n for k in s['con'])
for i in L: w|=own(S[i])
print('main ways',m,'with ramps',len(w),'links',len(L)); json.dump(sorted(L),open(ov.R+'/raw/links.json','w')); json.dump(sorted(w),open(ov.R+'/raw/wayids.json','w'))
if len(sys.argv)>1:
    P=pbf.Planet(); t=time.time(); ids=sorted(w)
    from concurrent.futures import ThreadPoolExecutor
    # seed an index with evenly spread probes
    r=list(ThreadPoolExecutor(8).map(lambda k:P.block(int(P.size*k/160))[:4],range(1,160)))
    P.idx=sorted((k,f,a,e) for a,e,k,f in r); print('seed',P.reqs,P.bytes/1e6,time.time()-t); 
    print([x[:2] for x in P.idx if x[0]>0][:3])
    pickle.dump(P.idx,open(ov.R+'/raw/idx.pkl','wb'))
