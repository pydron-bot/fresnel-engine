import sys,pickle; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,cog,re,urllib.request
have=pickle.load(open(ov.R+'/raw/s1m.pkl','rb'))
for f in ('n15e02','n15e03','n17e05'):
    tok=''
    while 1:
        x=urllib.request.urlopen(cog.B+f'?list-type=2&prefix=StagedProducts/Elevation/S1M/{f}/'+tok).read().decode()
        for k in re.findall(r'<Key>([^<]*\.tif)</Key>',x): m=re.search(r'n(\d+)e(\d+)_',k); have[int(m[1]),int(m[2])]=k
        t=re.search('<NextContinuationToken>([^<]*)',x)
        if not t: break
        tok='&continuation-token='+urllib.request.quote(t[1],safe='')
print(len(have),[(a,b) in have for a,b in [(1590,260),(1590,250),(1590,240),(1590,230),(1600,260),(1750,490),(1750,500)]]); pickle.dump(have,open(ov.R+'/raw/s1m.pkl','wb'))
