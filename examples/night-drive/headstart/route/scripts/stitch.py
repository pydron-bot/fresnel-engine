import sys,json; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,geo,numpy as np,pickle,collections
c=ov.con()
rows=c.execute(f"""select id,wkb,list_transform(connectors,lambda k:k.connector_id),list_transform(connectors,lambda k:k.at),
 coalesce(list_contains(list_transform(routes,lambda r: coalesce(r.network,'')||coalesce(r.ref,'')),'US:I44'),false),subclass,
 list_transform(sources,lambda s:[s.record_id,s.property,s.between[1]::varchar,s.between[2]::varchar]),
 speed_limits,road_flags,level_rules,road_surface,names.primary,destinations,access_restrictions,class
 from '{ov.R}/raw/motorway.parquet'""").fetchall()
S={}
for r in rows:
    g=geo.wkb(bytes(r[1]))[0][1]; S[r[0]]=dict(id=r[0],p=g,con=r[2],at=r[3],i44=r[4],link=r[5]=='link',src=r[6],speed=r[7],flags=r[8],level=r[9],surf=r[10],name=r[11],dest=r[12],acc=r[13],cls=r[14],len=geo.cum(g)[-1])
pickle.dump(S,open(ov.R+'/raw/seg.pkl','wb'))
I=[s for s in S.values() if s['i44']]
def back(s):  # heading denied
    return [a for a in (s['acc'] or []) if a['access_type']=='denied' and a['when'] and a['when'].get('heading')]
print(collections.Counter(str([a['when']['heading'] for a in back(s)]) for s in I))
st=collections.defaultdict(list); en={}
for s in I: st[s['con'][0]].append(s)
ends=set(s['con'][-1] for s in I)
heads=[s for s in I if s['con'][0] not in ends]
for h in heads:
    L=0;ch=[];s=h;seen=set()
    while s and s['id'] not in seen:
        seen.add(s['id']); ch.append(s); L+=s['len']; n=st[s['con'][-1]]; 
        if len(n)>1: print('branch',[ (x['id'],x['len']) for x in n])
        s=n[0] if n else None
    print(len(ch),round(L),h['p'][0],ch[-1]['p'][-1])
    pickle.dump([x['id'] for x in ch],open(ov.R+f'/raw/chain{heads.index(h)}.pkl','wb'))
