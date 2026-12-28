import sys,pickle,json; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,geo,numpy as np
G=pickle.load(open(ov.R+'/raw/grade.pkl','rb')); F=pickle.load(open(ov.R+'/raw/fit.pkl','rb')); J=json.load(open(ov.R+'/raw/junctions.json')); c=ov.con(); L=geo.LCC()
w,e=G['wb'],G['eb']; n=len(w['h']); xy=F['wb']['xy'][:n]; k=F['wb']['k'][:n]; d=np.gradient(xy,axis=0); d/=np.hypot(*d.T)[:,None]; right=np.stack([d[:,1],-d[:,0]],1)
off=w['off']
def cut(g,side):
    m=(off*side>=8)&(off*side<=46); o=np.argsort(np.abs(off[m])); Z=g['Z'][:,m][:,o]-g['h'][:,None]; return np.nanmax(Z,1),np.nanmin(Z,1),np.nanmax(np.abs(np.diff(Z,axis=1)),1)/2
Cr,Fr,Sr=cut(w,1)   # north / right side of westbound
Cl,Fl,Sl=cut(e,-1)  # left side of the pair
# places and buildings: nearest station (coarse)
def near(P):
    P=np.asarray(P); s=np.empty(len(P)); o=np.empty(len(P)); g=xy[::5]
    for a in range(0,len(P),2000):
        D=np.hypot(P[a:a+2000,None,0]-g[None,:,0],P[a:a+2000,None,1]-g[None,:,1]); i=D.argmin(1)*5; s[a:a+2000]=i; o[a:a+2000]=((P[a:a+2000]-xy[i])*right[i]).sum(1)
    return s.astype(int),o
f=lambda x:f"'{ov.R}/raw/{x}.parquet'"
pl=c.execute(f"select (x0+x1)/2,(y0+y1)/2,basic_category from {f('place')}").fetchall(); ps,po=near(L.fwd(np.array([[a,b] for a,b,_ in pl]))); cat=np.array([str(x[2]) for x in pl])
bl=np.array(c.execute(f"select (x0+x1)/2,(y0+y1)/2 from {f('building')}").fetchall()); bs,bo=near(L.fwd(bl))
import collections
print(collections.Counter(cat.tolist()).most_common(25))
gas=np.array([('gas' in x or 'fuel' in x or 'truck_stop' in x) for x in cat]); food=np.array([('restaurant' in x or 'food' in x) for x in cat]); hot=np.array([('hotel' in x or 'motel' in x or 'lodging' in x) for x in cat])
eb=L.fwd(np.array(0)) if 0 else None
q=F['eb']['xy'][::-1][:n]; med=np.array([np.hypot(*(q[max(0,i-200):i+200]-xy[i]).T).min() for i in range(0,n,50)])
print('mile  h   gr%min gr%max  turn° minR  cutR95 cutL95 rock% fill  br gas food hotel bld<150 median lanes')
rows=[]
for m in range(0,213):
    a,b=int(m*160.9344),min(n,int((m+1)*160.9344)); 
    if b-a<100: break
    gr=np.gradient(w['h'][a:b],10)*100; r=np.r_[ (Cr[a:b]>5)&(Sr[a:b]>.7), (Cl[a:b]>5)&(Sl[a:b]>.7)]
    I=(ps>=a)&(ps<b)&(np.abs(po)<700)
    ex=[j['ref'] for j in J if j['kind']=='off' and j['dir']=='wb' and a<=j['wbs']/10<b]
    rows.append((m,r.mean())); print('%3d %4.0f %5.1f %5.1f %5.0f %6.0f %5.1f %5.1f %4.0f %5.1f %2d %3d %3d %3d %4d %4.0f %s %s'%(m,w['h'][a],gr.min(),gr.max(),np.degrees(np.abs(k[a:b]).sum()*10),1/np.abs(k[a:b]).max(),np.quantile(Cr[a:b],.95),np.quantile(Cl[a:b],.95),100*r.mean(),min(Fr[a:b].min(),Fl[a:b].min()),sum(a*10<=u<b*10 for u,v in w['bridges']),(gas&I).sum(),(food&I).sum(),(hot&I).sum(),((bs>=a)&(bs<b)&(np.abs(bo)<150)).sum(),np.median(med[a//50:b//50+1]),sorted(set(w['lanes'][a:b].tolist())),ex))
