import json,collections,math
src=open('scripts/label.py').read(); exec(src.split("P=json.load")[0])
P=json.load(open('data/pdfpaths.json'))
memo={}
def shape_key(it,h,y1):
    x0=min(v for i in it for v in i[1::2])
    return tuple((i[0],)+tuple(round((v-(x0 if k%2==0 else y1))/h,2) for k,v in enumerate(i[1:])) for i in it)
def label(g):
    it=g[6];h=g[5]-g[3];w=g[4]-g[2];a=w/h
    k=shape_key(it,h,g[5])
    if k in memo: return memo[k]
    r=('?',9)
    cs=flat(it)
    if cs:
        if a<.33:
            if len(cs)==2: r=('i',0)
            elif all(i[0]=='re' for i in it): r=('I',0)
            elif len(it)<=4: r=('l' if a<.3 else '?',0)
            elif len(it)>4 and a>.2:
                F=feat(cs);  r=min(((sum(abs(p-q) for p,q in zip(F,t[1]))/255/W/H,t[0]) for t in T if t[0] in '1jft'))[::-1]
        elif a<1.5:
            F=feat(cs)
            if F: r=min((sum(abs(p-q) for p,q in zip(F,t[1]))/255/W/H+.15*abs(math.log(a/t[2])),t[0]) for t in T)[::-1]
    memo[k]=r; return r
by=collections.defaultdict(list)
for g in P: by[g[0],g[1]].append(g)
words=[]
for (pn,k),L in by.items():
    L=[g for g in L if g[5]-g[3]<60]; L.sort(key=lambda g:g[2]); used=set()
    for i,g in enumerate(L):
        if i in used: continue
        row=[g];used.add(i)
        while True:
            a=row[-1]; cap=max(x[5]-x[3] for x in row); c=None
            for j in range(len(L)):
                if j in used: continue
                b=L[j]; gap=b[2]-a[4]
                if -.12*cap<gap<.75*cap and b[2]>a[2] and b[3]<max(x[5] for x in row) and abs(b[5]-a[5])<.42*cap and .45*cap<b[5]-b[3]<1.5*cap:
                    if c is None or b[2]<L[c][2]: c=j
            if c is None: break
            row.append(L[c]);used.add(c)
        if len(row)>1: words.append((pn,k,row))
out=[]
for pn,k,row in words:
    lab=[label(g) for g in row]
    if max(s for _,s in lab)>.3: continue
    out.append((pn,k,''.join(c for c,_ in lab),row))
json.dump(out,open('data/words.json','w'))
c=collections.Counter(w for p,k,w,_ in out if any(x.islower() for x in w)); print(len(out),len(c)); print(c.most_common(260))
