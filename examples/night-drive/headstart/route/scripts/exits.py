import sys,pickle,json,collections; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,geo,numpy as np
S=pickle.load(open(ov.R+'/raw/seg.pkl','rb')); W=pickle.load(open(ov.R+'/raw/ways.pkl','rb')); C=pickle.load(open(ov.R+'/raw/line0.pkl','rb'))
own=lambda s:sorted([(float(r[2] or 0),float(r[3] or 1),int(r[0][1:].split('@')[0])) for r in s['src'] if r[0] and r[0][0]=='w' and r[1]==''])
L=C['wb']; 
def proj(l,q):
    p=l['ll']; k=np.cos(np.radians(q[1])); a=(p[:-1]-q)*[k,1]; d=(p[1:]-p[:-1])*[k,1]; t=np.clip(-(a*d).sum(1)/np.maximum((d*d).sum(1),1e-20),0,1); e=np.hypot(*(a+d*t[:,None]).T); i=e.argmin(); return l['s'][i]+t[i]*(l['s'][i+1]-l['s'][i]),e[i]*111195
out=[]
for nm in ('wb','eb'):
    at={}
    for i,a,b in C[nm]['seg']:
        s=S[i]
        for k,t in zip(s['con'],s['at']): at[k]=a+t*(b-a)
    main={i for i,_,_ in C[nm]['seg']}
    for s in S.values():
        if s['id'] in main: continue
        for kind,k in (('off',s['con'][0]),('on',s['con'][-1])):
            if k in at:
                w=W.get(own(s)[0][2] if kind=='off' else own(s)[-1][2]); t=(w or {}).get('tags',{}); p=s['p'][0 if kind=='off' else -1]
                ws,_=proj(L,p)
                out.append(dict(dir=nm,kind=kind,s=at[k],wbs=ws,lon=float(p[0]),lat=float(p[1]),cls=s['cls'],link=s['link'],ref=t.get('junction:ref'),dest=t.get('destination'),dref=t.get('destination:ref'),dstreet=t.get('destination:street'),lanes=t.get('lanes'),name=s['name'],adv=t.get('maxspeed:advisory'),
                  ov=[x['value'] for d in (S[s['id']]['dest'] or []) for x in d['labels']] or None,way=own(s)[0][2],seg=s['id']))
out.sort(key=lambda x:x['wbs'])
json.dump(out,open(ov.R+'/raw/junctions.json','w'),indent=0)
for o in out:
    if o['kind']=='off': print(o['dir'],round(o['wbs']/1609.344,2),o['ref'],'|',o['dest'],'|',o['dref'],'|',o['dstreet'],'|',o['lanes'],round(o['lon'],4),round(o['lat'],4), '' if o['ref'] else (o['cls'],o['name']))
