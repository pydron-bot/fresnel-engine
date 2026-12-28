import json,struct,math
def lines(h):
    b=bytes.fromhex(h); out=[]
    def rd(o):
        e='<' if b[o]==1 else '>'; t=struct.unpack_from(e+'I',b,o+1)[0]%1000; o+=5
        def pts(o):
            n=struct.unpack_from(e+'I',b,o)[0]; o+=4
            return [struct.unpack_from(e+'dd',b,o+16*i) for i in range(n)],o+16*n
        if t==2: p,o=pts(o); out.append(p); return o
        n=struct.unpack_from(e+'I',b,o)[0]; o+=4
        for _ in range(n):
            if t==3: p,o=pts(o); out.append(p)
            else: o=rd(o)
        return o
    rd(0); return out
ch=json.load(open('data/chains.json')); W=[v for k,v in ch.items() if k[0]=='W' and v['len']>3e5][0]
R={}
for l in open('data/motorway2.json'):
    r=json.loads(l); R[r['id']]=lines(r['g'])[0]
P=[]
for i in W['ids']:
    P+=R[i] if not P else R[i][1:]
def dist(a,b):
    k=math.pi/180*6371008.8; return math.hypot((a[0]-b[0])*k*math.cos((a[1]+b[1])*math.pi/360),(a[1]-b[1])*k)
S=[0]
for a,b in zip(P,P[1:]): S.append(S[-1]+dist(a,b))
T=S[-1]; print(T/1609.344)
grid={}
for i,(a,b) in enumerate(zip(P,P[1:])):
    for x in range(int(min(a[0],b[0])*100)-1,int(max(a[0],b[0])*100)+2):
        for y in range(int(min(a[1],b[1])*100)-1,int(max(a[1],b[1])*100)+2): grid.setdefault((x,y),set()).add(i)
def hit(seg):
    a,b=seg; o=[]; c=set()
    if abs(a[0]-b[0])>.3 or abs(a[1]-b[1])>.3: rng=[(k) for k in grid]
    else: rng=[(x,y) for x in range(int(min(a[0],b[0])*100)-1,int(max(a[0],b[0])*100)+2) for y in range(int(min(a[1],b[1])*100)-1,int(max(a[1],b[1])*100)+2)]
    for k in rng: c|=grid.get(k,set())
    for i in c:
        p,q=P[i],P[i+1]; d=(q[0]-p[0])*(b[1]-a[1])-(q[1]-p[1])*(b[0]-a[0])
        if d==0: continue
        t=((a[0]-p[0])*(b[1]-a[1])-(a[1]-p[1])*(b[0]-a[0]))/d; u=((a[0]-p[0])*(q[1]-p[1])-(a[1]-p[1])*(q[0]-p[0]))/d
        if 0<=t<1 and 0<=u<1: o.append((T-(S[i]+t*(S[i+1]-S[i])))/1609.344+74.7)
    return o
res={}
for f in ['water','div']:
    H=[]
    for l in open(f'data/{f}.json'):
        r=json.loads(l)
        for ln in lines(r['g']):
            for s in zip(ln,ln[1:]):
                for m in hit(s): H.append((round(m,1),r['name'],r['subtype'],r['class']))
    H=sorted(set(H),reverse=True); res[f]=H
    print('##',f); print(' | '.join(f"{m} {n}{'' if f=='water' else '/'+s}" for m,n,s,c in H))
json.dump(res,open('data/cross.json','w'))
