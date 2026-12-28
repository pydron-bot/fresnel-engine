import sys,pickle; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,geo,cog,numpy as np,urllib.request,re
C=pickle.load(open(ov.R+'/raw/line0.pkl','rb'))
have={}
for f in ('n16e02','n16e03','n17e03','n17e04','n16e04','n17e05'):
    tok=''
    while 1:
        x=urllib.request.urlopen(cog.B+f'?list-type=2&prefix=StagedProducts/Elevation/S1M/{f}/'+tok).read().decode()
        for k in re.findall('<Key>([^<]*\.tif)</Key>',x): m=re.search(r'n(\d+)e(\d+)_',k); have[int(m[1]),int(m[2])]=k
        t=re.search('<NextContinuationToken>([^<]*)',x)
        if not t: break
        tok='&continuation-token='+urllib.request.quote(t[1],safe='')
print(len(have),list(have.items())[:2])
al=geo.Albers(); T={}
p=al.fwd(C['wb']['ll'])
k=have.get((1700,400)) or list(have.values())[5]; t=cog.Tif(k); print(k,t.w,t.h,t.ifd[0].get(322),t.ifd[0][259],t.ifd[0].get(317),t.x0,t.y0,t.sx,len(t.ifd)); print({q:(v if len(v)<80 else len(v)) for q,v in t.ifd[0].items() if q not in(324,325)})
pickle.dump(have,open(ov.R+'/raw/s1m.pkl','wb'))
for up in (0,1):
    miss={}
    for q,ss in zip(p,C['wb']['s']):
        key=(int(q[1]//10000+up)*10,int(q[0]//10000)*10); (miss.setdefault(key,[ss,ss]).__setitem__(1,ss)) if key not in have else None
    print('label is','top' if up else 'bottom','missing',{k:(round(v[0]/1609.3,1),round(v[1]/1609.3,1)) for k,v in miss.items()})
