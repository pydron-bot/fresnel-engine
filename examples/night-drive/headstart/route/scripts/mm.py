import sys,json,re,collections; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,numpy as np
J=json.load(open(ov.R+'/raw/junctions.json')); by=collections.defaultdict(list)
for j in J:
    if j['kind']=='off' and j['ref'] and j['wbs']<340000: by[int(re.match(r'\d+',j['ref'])[0])].append((j['dir'],j['wbs']/1609.344))
print('exit: middle of the two off-ramps (route mile), sum exit+mile')
X=[]
for e,v in sorted(by.items(),reverse=True):
    w=[m for d,m in v if d=='wb'];b=[m for d,m in v if d=='eb']
    if w and b: c=(np.mean(w)+np.mean(b))/2; X.append((e,c,e+c))
X=np.array(X); print([tuple(np.round(x,2)) for x in X])
for lo,hi in ((250,294),(200,250),(150,200),(100,150),(80,100)):
    q=X[(X[:,0]>=lo)&(X[:,0]<hi)]; print(lo,hi,len(q),'sum min %.2f max %.2f mean %.2f'%(q[:,2].min(),q[:,2].max(),q[:,2].mean()))
# if exit = floor(mile): M0-c in [e,e+1) ; if rounded: [e-.5,e+.5)
for nm,a,b in (('floor',0,1),('round',-.5,.5)):
    best=max(((np.sum((M-X[:,1]>=X[:,0]+a)&(M-X[:,1]<X[:,0]+b)),M) for M in np.arange(291,295,.01))); print(nm,best,len(X))
c=ov.con(); f=lambda x:f"'{ov.R}/raw/{x}.parquet'"
print(c.execute(f"select class,name,x0,y0,source_tags from {f('infrastructure')} where class='motorway_junction' limit 5").fetchall())
print(c.execute(f"select distinct name,class from {f('water')} where class in ('river','lake') or name like '%Creek%' or name like '%Branch%'").fetchall())
