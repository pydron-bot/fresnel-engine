import json,collections,math
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from PIL import Image,ImageDraw,ImageChops
W,H=20,28
def flat(items):
    cs=[];cur=[]
    for i in items:
        o=i[0]; v=i[1:]
        if o=='re': 
            if cur: cs.append(cur);cur=[]
            cs.append([(v[0],v[1]),(v[2],v[1]),(v[2],v[3]),(v[0],v[3])]); continue
        if o=='qu':
            if cur: cs.append(cur);cur=[]
            cs.append([(v[k],v[k+1]) for k in (0,2,4,6)]); continue
        s=(v[0],v[1])
        if not cur or abs(cur[-1][0]-s[0])+abs(cur[-1][1]-s[1])>.02:
            if len(cur)>2: cs.append(cur)
            cur=[s]
        if o=='l': cur.append((v[2],v[3]))
        else:
            for t in range(1,9):
                t/=8;a=(1-t)**3;b=3*t*(1-t)**2;c=3*t*t*(1-t);d=t**3
                cur.append((a*v[0]+b*v[2]+c*v[4]+d*v[6],a*v[1]+b*v[3]+c*v[5]+d*v[7]))
    if len(cur)>2: cs.append(cur)
    return cs
def feat(cs):
    xs=[p[0] for c in cs for p in c];ys=[p[1] for c in cs for p in c]
    if not xs: return None
    x0,x1,y0,y1=min(xs),max(xs),min(ys),max(ys)
    if x1-x0<1e-6 or y1-y0<1e-6: return None
    S=4; im=Image.new('1',(W*S,H*S))
    for c in cs:
        t=Image.new('1',im.size); ImageDraw.Draw(t).polygon([((p[0]-x0)/(x1-x0)*(W*S-1),(p[1]-y0)/(y1-y0)*(H*S-1)) for p in c],fill=1); im=ImageChops.logical_xor(im,t)
    return list(im.convert('L').resize((W,H),Image.BOX).get_flattened_data())
chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz0123456789&'
T=[]
for w in (600,700,800):
    f=TTFont(f'dl/f2/overpass-latin-{w}-normal.woff2'); gs=f.getGlyphSet(); cm=f.getBestCmap()
    for ch in chars:
        p=DecomposingRecordingPen(gs); gs[cm[ord(ch)]].draw(p); it=[];cur=None
        from fontTools.pens.basePen import decomposeQuadraticSegment
        for op,a in p.value:
            if op=='moveTo': cur=st=a[0]
            elif op=='lineTo': it.append(['l',cur[0],-cur[1],a[0][0],-a[0][1]]);cur=a[0]
            elif op=='qCurveTo':
                for c,e in decomposeQuadraticSegment(a):
                    it.append(['c',cur[0],-cur[1],cur[0]+2/3*(c[0]-cur[0]),-(cur[1]+2/3*(c[1]-cur[1])),e[0]+2/3*(c[0]-e[0]),-(e[1]+2/3*(c[1]-e[1])),e[0],-e[1]]);cur=e
            elif op in('closePath','endPath'):
                if cur!=st: it.append(['l',cur[0],-cur[1],st[0],-st[1]])
        cs=flat(it); xs=[q[0] for c in cs for q in c];ys=[q[1] for c in cs for q in c]
        T.append((ch,feat(cs),(max(xs)-min(xs))/(max(ys)-min(ys))))
P=json.load(open('data/pdfpaths.json'))
# cluster identical shapes
cl={}
for g in P:
    pn,k,x0,y0,x1,y1,it=g
    h=y1-y0;w=x1-x0
    key=(len(it),round(w/h,2),tuple(sorted(collections.Counter(i[0] for i in it).items())))
    cl.setdefault(key,[]).append(g)
print(len(P),len(cl))

out=[]
for key,L in cl.items():
    if len(L)<2: continue
    g=max(L,key=lambda g:g[5]-g[3]); F=feat(flat(g[6]))
    if not F: continue
    a=key[1]
    if a<.3 or a>1.4: 
        out.append((None,9,key,len(L),g)); continue
    best=sorted((sum(abs(p-q) for p,q in zip(F,t[1]))/255/W/H+ .15*abs(math.log(a/t[2])),t[0]) for t in T)[:1][0]
    out.append((best[1],best[0],key,len(L),g))
json.dump(out,open('data/clusters.json','w'))
print(len(out)); c=collections.Counter()
for ch,s,k,n,g in out:
    if ch and s<.16: c[ch]+=n
print(sorted(c.items()))
