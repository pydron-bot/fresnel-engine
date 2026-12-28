import pickle,collections,statistics as st,json,math
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.ttLib import TTFont
G,gaps=pickle.load(open('data/g.pkl','rb'))
CAPH=700; UPM=1000
LET='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&'
THICK=.0
def modes(L):
    c=collections.Counter(round(x[0],2) for x in L); return c
def pick(L,which):
    # which: 'hi' stroke mode (EM) or 'main'
    if not L: return None
    big=collections.Counter(round(x[0]*100) for x in L)
    m=big.most_common(1)[0][0]
    if which=='hi':
        cand=[k for k,n in big.items() if n>=2 and k>=m and k<=m*1.22] or [m]; m=max(cand)
    LL=[x for x in L if abs(x[0]*100-m)<.8] or L
    hh=st.median(x[1] for x in LL); ww=st.median(x[2] for x in LL)
    return min(LL,key=lambda x:(abs(x[1]-hh)+abs(x[2]-ww)+abs(x[3]-st.median(y[3] for y in LL)),-x[6]))
def series(name):
    out={}
    for c in LET:
        if name=='EM':
            a=G.get(('EM',c),[]); b=G.get(('E',c),[])
            if c.isupper() or c.isdigit() or c=='&':
                x=pick(b,'hi'); y=pick(a,'main') if len(a)>5 else None
                x=y if y and (not x or y[0]>=x[0]*.99) else x
            else: x=pick(a,'main')
        elif name=='E': x=pick(G.get(('E',c),[]),'main')
        else: x=pick(G.get((name,c),[]),'main')
        if x: out[c]=x
    return out
def outline(x):
    g,b,cap=x[4],x[5],x[6]; s=CAPH/cap; x0=g[2]
    f=lambda px,py:(round((px-x0)*s,1),round((b-py)*s,1))
    ops=[];cur=None
    for i in g[6]:
        v=i[1:]
        if i[0]=='re':
            if cur: ops.append(('z',)); cur=None
            p=[f(v[0],v[1]),f(v[0],v[3]),f(v[2],v[3]),f(v[2],v[1])]; ops+=[('m',p[0])]+[('l',q) for q in p[1:]]+[('z',)]; continue
        if i[0]=='qu':
            if cur: ops.append(('z',)); cur=None
            p=[f(v[k],v[k+1]) for k in (0,2,4,6)]; ops+=[('m',p[0])]+[('l',q) for q in p[1:]]+[('z',)]; continue
        a=f(v[0],v[1])
        if cur is None or math.dist(cur,a)>1.5:
            if cur: ops.append(('z',))
            ops.append(('m',a))
        if i[0]=='l': cur=f(v[2],v[3]); ops.append(('l',cur))
        else: cur=f(v[6],v[7]); ops.append(('c',f(v[2],v[3]),f(v[4],v[5]),cur))
    if cur: ops.append(('z',))
    return ops
def bearings(name,chars):
    pairs=collections.defaultdict(list)
    src=[('EM',True)] if name=='EM' else [(name,False),(name,True)]
    if name=='EM': src.append(('E',False))
    for q in src:
        for a,b,d in gaps.get(q,[]):
            if -.05<d<.5: pairs[a,b].append(d)
    P={k:st.median(v) for k,v in pairs.items()}
    r={c:.11 for c in chars}; l={c:.11 for c in chars}
    for _ in range(60):
        for c in chars:
            v=[d-l[b] for (a,b),d in P.items() if a==c and b in l]; r[c]=(st.median(v)*len(v)+.11*.5)/(len(v)+.5) if v else r[c]
        for c in chars:
            v=[d-r[a] for (a,b),d in P.items() if b==c and a in r]; l[c]=(st.median(v)*len(v)+.11*.5)/(len(v)+.5) if v else l[c]
        k=(st.mean(r.values())-st.mean(l.values()))/2
        r={c:v-k for c,v in r.items()}; l={c:v+k for c,v in l.items()}
    err=st.median(abs(d-r[a]-l[b]) for (a,b),d in P.items() if a in r and b in l)
    return l,r,err,len(P)
rect=lambda x0,y0,x1,y1:[('m',(x0,y0)),('l',(x0,y1)),('l',(x1,y1)),('l',(x1,y0)),('z',)]
def ellipse(cx,cy,rx,ry,rev=False):
    k=.5523; p=[('m',(cx+rx,cy)),('c',(cx+rx,cy+k*ry),(cx+k*rx,cy+ry),(cx,cy+ry)),('c',(cx-k*rx,cy+ry),(cx-rx,cy+k*ry),(cx-rx,cy)),('c',(cx-rx,cy-k*ry),(cx-k*rx,cy-ry),(cx,cy-ry)),('c',(cx+k*rx,cy-ry),(cx+rx,cy-k*ry),(cx+rx,cy)),('z',)]
    return p
rep={}
for name,full in (('EM','E Modified'),('E','E'),('D','D'),('C','C')):
    S=series(name); L,Rb,err,np=bearings(name,S)
    glyphs={};adv={}
    for c,x in S.items():
        o=outline(x); xs=[p[0] for q in o for p in q[1:]]; w=max(xs)-min(xs); lb=max(.02,L[c])*CAPH; rb=max(.02,Rb[c])*CAPH
        glyphs[c]=[(q[0],)+tuple((p[0]-min(xs)+lb,p[1]) for p in q[1:]) for q in o]; adv[c]=round(w+lb+rb)
    sw=(S['I'][4][4]-S['I'][4][2])/S['I'][6]*CAPH
    if 'Q' not in glyphs and 'O' in glyphs:
        w=adv['O']; glyphs['Q']=glyphs['O']+[('m',(w*.52,190)),('l',(w*.52+sw*.75,240)),('l',(w*.93,20)),('l',(w*.93-sw*.75,-40)),('z',)]; adv['Q']=w
    m=.09*CAPH
    def add(c,o,w): glyphs[c]=o; adv[c]=round(w)
    add('.',rect(m,0,m+sw,sw),2*m+sw); add(',',[('m',(m,sw)),('l',(m+sw,sw)),('l',(m+sw*.6,-sw*.7)),('l',(m+sw*.1,-sw*.7)),('z',)],2*m+sw)
    add('-',rect(m,280,m+230,280+sw),2*m+230); add("'",[('m',(m,CAPH)),('l',(m+sw,CAPH)),('l',(m+sw*.75,CAPH-190)),('l',(m+sw*.25,CAPH-190)),('z',)],2*m+sw)
    add('/',[('m',(10,-60)),('l',(10+sw,-60)),('l',(330+sw,CAPH+60)),('l',(330,CAPH+60)),('z',)],340+sw)
    add('!',rect(m,0,m+sw,sw)+rect(m,sw*1.6,m+sw,CAPH),2*m+sw); add(':',rect(m,60,m+sw,60+sw)+rect(m,360,m+sw,360+sw),2*m+sw)
    fb=FontBuilder(UPM,isTTF=False)
    order=['.notdef','space']+[f'u{ord(c):04X}' for c in glyphs]
    fb.setupGlyphOrder(order); fb.setupCharacterMap({32:'space',**{ord(c):f'u{ord(c):04X}' for c in glyphs}})
    cs={}
    for c,o in glyphs.items():
        pen=T2CharStringPen(adv[c],None)
        for q in o:
            {'m':lambda:pen.moveTo(q[1]),'l':lambda:pen.lineTo(q[1]),'c':lambda:pen.curveTo(*q[1:]),'z':pen.closePath}[q[0]]()
        cs[f'u{ord(c):04X}']=pen.getCharString()
    for n,w in (('.notdef',300),('space',round(.42*CAPH if name!='C' else .3*CAPH))):
        cs[n]=T2CharStringPen(w,None).getCharString()
    fam=f'Road Plain {name}'
    fb.setupCFF(fam.replace(' ',''),{'FullName':fam},cs,{})
    met={f'u{ord(c):04X}':(adv[c],round(min(p[0] for q in o for p in q[1:]))) for c,o in glyphs.items()}; met['.notdef']=(300,0); met['space']=(round(.42*CAPH if name!='C' else .3*CAPH),0)
    fb.setupHorizontalMetrics(met); fb.setupHorizontalHeader(ascent=900,descent=-250)
    fb.setupNameTable(dict(familyName=fam,styleName='Regular',copyright='Letter shapes from the sign figures of the FHWA MUTCD 11th edition, a public domain work of the US government. Font file: no rights reserved (CC0).'))
    fb.setupOS2(sTypoAscender=900,sTypoDescender=-250,sCapHeight=CAPH,sxHeight=525,usWinAscent=900,usWinDescent=250); fb.setupPost()
    fb.font.flavor='woff2'; fb.save(f'fonts/road-plain-{name}.woff2'); fb.font.flavor=None; fb.save(f'fonts/road-plain-{name}.otf')
    print(name,len(glyphs),'glyphs; pairs',np,'median spacing error of cap height',round(err,4),'missing',''.join(c for c in LET if c not in glyphs),'stroke I',round(sw/CAPH,3))
