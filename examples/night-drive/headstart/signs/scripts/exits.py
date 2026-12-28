import json,struct,math,collections,sys
f=lambda x: json.loads(x) if isinstance(x,str) else x
R={}
for l in open('data/motorway2.json'):
    r=json.loads(l); b=bytes.fromhex(r['g']); e='<' if b[0]==1 else '>'
    n=struct.unpack(e+'I',b[5:9])[0]; pts=[struct.unpack_from(e+'dd',b,9+16*i) for i in range(n)]
    r['p']=pts; r['cn']=sorted(f(r['cn']),key=lambda c:c['at']); r['d']=f(r['d']) or []; r['r']=f(r['r']) or []; r['fl']=f(r['fl']) or []
    R[r['id']]=r
def dist(a,b):
    k=math.pi/180*6371008.8; return math.hypot((a[0]-b[0])*k*math.cos((a[1]+b[1])*math.pi/360),(a[1]-b[1])*k)
def ln(p): return sum(dist(p[i],p[i+1]) for i in range(len(p)-1))
is44=lambda r: any(x.get('ref')=='44' and 'US:I' in (x.get('network') or '') for x in r['r'])
main={i:r for i,r in R.items() if r['subclass']!='link' and is44(r)}
start=collections.defaultdict(list); ends=collections.defaultdict(list)
for i,r in main.items(): start[r['cn'][0]['connector_id']].append(i); ends[r['cn'][-1]['connector_id']].append(i)
conn_links=collections.defaultdict(list)
for i,r in R.items():
    if r['subclass']=='link' : conn_links[r['cn'][0]['connector_id']].append(i)
heads=[i for i,r in main.items() if not ends[r['cn'][0]['connector_id']]]
chains=[]
for h in heads:
    c=[h]
    while True:
        nx=start.get(main[c[-1]]['cn'][-1]['connector_id'])
        if not nx or nx[0] in c: break
        c.append(nx[0])
    chains.append(c)
chains.sort(key=lambda c:-sum(ln(main[i]['p']) for i in c))
def labels(link):
    # labels that lead onto this link
    out=[]
    for d in link: 
        for l in d.get('labels') or []:
            t=(l['value'],l['type'])
            if t not in out: out.append(t)
    return out
res={}
for c in chains[:6]:
    L=sum(ln(main[i]['p']) for i in c); a=main[c[0]]['p'][0]; z=main[c[-1]]['p'][-1]
    print('chain',len(c),round(L/1609.344,2),'mi',[round(v,4) for v in a],[round(v,4) for v in z],file=sys.stderr)
    s=0; ex=[]
    for i in c:
        r=main[i]; l=ln(r['p'])
        for k in r['cn'][:-1] if i!=c[-1] else r['cn']:
            for q in conn_links.get(k['connector_id'],[]):
                lk=R[q]; lab=labels([d for d in r['d'] if d['to_segment_id']==q])
                if not lab: lab=labels(lk['d'])
                ex.append((s+l*k['at'],k['at'],q,lab,lk['name']))
        s+=l
    res[('W' if a[0]>z[0] else 'E')+str(round(L/1609.344))]=dict(len=L,ex=ex,a=a,z=z,ids=c)
json.dump(res,open('data/chains.json','w'))
for k,v in res.items():
    if v['len']<50000: continue
    print('##',k)
    for m,at,q,lab,nm in v['ex']:
        print(f"{(m if k[0]=='E' else v['len']-m)/1609.344:7.2f} | "+' ; '.join(f"{a}<{b[0]}>" for a,b in lab)+(f' ({nm})' if nm else ''))
