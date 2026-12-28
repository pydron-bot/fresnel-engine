"""Own highway alphabet from the vector sign figures of the MUTCD 11th edition (US government work, public domain)."""
import json,collections,math,statistics as st
exec(open('scripts/label.py').read().split('chars=')[0].replace('W,H=20,28','W,H=20,28'))
words=json.load(open('data/words.json'))
R={'EM':dict(e=.87,a=.875,n=.88,t=.51,r=.66,s=.875,d=.66,h=.655,m=1.32,u=.9,c=.87,b=.66,g=.6,k=.65),
   'D':dict(e=.775,a=.75,n=.79,t=.39,r=.51,s=.79,d=.58,h=.58,m=1.12,u=.78,c=.77,b=.58,g=.54,k=.63),
   'C':dict(n=.73,t=.35,r=.44,s=.68,d=.54,h=.5,a=.67)}
CAP={'E':dict(E=.75,A=1.02,B=.81,C=.785,D=.81,F=.75,G=.785,H=.81,L=.75,M=.94,N=.81,P=.81,R=.81,S=.785,T=.75,U=.8,V=.93,X=.87,Y=1.02,W=1.06,K=.825),
 'D':dict(E=.62,A=.85,B=.68,C=.66,D=.68,F=.62,G=.66,H=.68,L=.62,M=.78,N=.68,P=.68,R=.68,S=.66,T=.62,U=.67,V=.76,X=.72,Y=.86,W=.89,K=.7),
 'C':dict(E=.51,A=.64,B=.56,C=.54,D=.56,F=.51,G=.54,H=.56,L=.51,M=.66,N=.56,P=.56,R=.56,S=.54,T=.51,U=.55,V=.62,X=.59,Y=.64,W=.76,K=.57)}
UP='ABCDEFGHJKLMNPQRSTUVWXYZ0123456789&'
flatb=set('ABDEFHIKLMNPRTXYZfhiklmnrxz1247AV')
def per(cs): return sum(math.dist(c[i],c[(i+1)%len(c)]) for c in cs for i in range(len(c)))
def area(cs): return abs(sum(sum(c[i][0]*c[(i+1)%len(c)][1]-c[(i+1)%len(c)][0]*c[i][1] for i in range(len(c)))/2 for c in cs))
G=collections.defaultdict(list); gaps=collections.defaultdict(list); stats=collections.Counter(); votes_dbg=collections.defaultdict(collections.Counter)
amb=dict(zip('0csvwxzCSVWXZ','OCSVWXZCSVWXZ'))
for pn,k,w,row in words:
    n=len(w)
    if n<2 or '?' in w: continue
    hs=[g[5]-g[3] for g in row]; asp=[(g[4]-g[2])/h for g,h in zip(row,hs)]
    low=[c for c in w if c in 'abdefghikmnpqrtuy'];  haslow=len(low)>=1 and any(c.islower() for c in w)
    caplike=[h for c,h in zip(w,hs) if c in 'ABDEFHIKLMNPRTXYZbdhkl' or c in '1247']
    if not caplike: continue
    cap=st.median(caplike)
    if max(caplike)/min(caplike)>1.06 and not haslow: continue
    base=[g[5] for c,g in zip(w,row) if c in flatb]
    if not base: continue
    if max(base)-min(base)>.06*cap: continue
    b=st.median(base)
    tab=R if haslow else CAP
    v=collections.Counter()
    for c,a in zip(w,asp):
        cc=[(abs(math.log(a/t[c])),s) for s,t in tab.items() if c in t]
        if len(cc)>1 and min(cc)[0]<.05: v[min(cc)[1]]+=1
    if not v or v.most_common(1)[0][1]<max(1,.6*sum(v.values())): continue
    s=v.most_common(1)[0][0]
    lab=[]
    for i,(c,g,h) in enumerate(zip(w,row,hs)):
        if c in amb:
            big=h/cap>.88
            u=amb[c]; c=u if big else u.lower()
            if c=='O' and not haslow:   # O or zero: by neighbours
                nb=[w[j] for j in (i-1,i+1) if 0<=j<n]
                c='0' if all(x in '0123456789' for x in nb) else 'O'
        lab.append(c)
    if s=='E' or (s=='EM' ):
        pass
    stats[s,haslow]+=1
    for i,(c,g,h) in enumerate(zip(lab,row,hs)):
        cs=flat(g[6]); sw=2*area(cs)/per(cs)/cap if cs else 0
        G[s,c].append((sw,h/cap,(g[4]-g[2])/cap,(b-g[5])/cap,g,b,cap,haslow))
        if i: gaps[s,haslow].append((lab[i-1],c,(g[2]-row[i-1][4])/cap))
print(stats)
json.dump({f'{a}|{b}':[x[:4] for x in v] for (a,b),v in G.items()},open('data/gstats.json','w'))
for s in ('EM','E','D','C'):
    print(s,' '.join(f"{c}{len(G[s,c])}" for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&' if G.get((s,c))), 'MISSING',''.join(c for c in 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789' if not G.get((s,c))))
for c in 'EHNT': print(c,'E',collections.Counter(round(x[0],3) for x in G['E',c]).most_common(6),'EM',collections.Counter(round(x[0],3) for x in G['EM',c]).most_common(4))
import pickle; pickle.dump((dict(G),dict(gaps)),open('data/g.pkl','wb'))
