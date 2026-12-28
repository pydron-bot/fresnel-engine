import sys,pickle,collections; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov
d=pickle.load(open(ov.R+'/raw/ways.pkl','rb')); print(sum(v is None for v in d.values()))
K=collections.Counter(); 
for v in d.values():
    if v: K.update(v['tags'].keys())
print(K.most_common(70))
M=[v['tags'] for v in d.values() if v and v['tags'].get('highway')=='motorway']; L=[v['tags'] for v in d.values() if v and v['tags'].get('highway')=='motorway_link']
print(len(M),len(L))
for k in ['lanes','surface','maxspeed','lit','shoulder','bridge','turn:lanes','width','hgv','maxspeed:hgv','bridge:structure']: print(k,collections.Counter(t.get(k) for t in M).most_common(9))
for k in ['lanes','junction:ref','destination','destination:ref']: print('L',k,collections.Counter(t.get(k) for t in L).most_common(9))
for t in M[:2]+L[:4]: print(t)
