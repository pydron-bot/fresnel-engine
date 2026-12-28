"""Look up OSM ways and nodes by id in the public planet file (s3 osm-pds) with small range reads.
The planet file is sorted nodes, ways, relations, each by id, so a guided search finds the block that holds an id."""
import urllib.request,zlib,struct,bisect,threading,http.client,os,ssl
import http.client
HOST='osm-pds.s3.amazonaws.com'; KEY='/planet-latest.osm.pbf'
def uv(b,o):
    r=s=0
    while True:
        x=b[o]; o+=1; r|=(x&127)<<s
        if x<128: return r,o
        s+=7
def fields(b):
    o=0;n=len(b)
    while o<n:
        t,o=uv(b,o); w=t&7
        if w==0: v,o=uv(b,o)
        elif w==2: l,o=uv(b,o); v=b[o:o+l]; o+=l
        elif w==1: v=b[o:o+8]; o+=8
        elif w==5: v=b[o:o+4]; o+=4
        else: raise ValueError('wire')
        yield t>>3,v
def packed(b):
    o=0;R=[]
    while o<len(b): v,o=uv(b,o); R.append(v)
    return R
zz=lambda v:(v>>1)^-(v&1)
class Planet:
    def __init__(s):
        s.con=threading.local(); s.bytes=0; s.reqs=0
        r=urllib.request.urlopen(urllib.request.Request('https://'+HOST+KEY,method='HEAD')); s.size=int(r.headers['Content-Length'])
        s.idx=[]  # sorted (kind,id,offset,end) of block first ids
        s.lock=threading.Lock()
    def get(s,a,n):
        for k in range(4):
            try:
                c=getattr(s.con,'c',None)
                if c is None:
                    c=http.client.HTTPSConnection('127.0.0.1',int(os.environ['HTTPS_PROXY'].rsplit(':',1)[1].strip('/')),timeout=40,context=ssl.create_default_context(cafile='/root/.ccr/ca-bundle.crt')) if False else None
                req=urllib.request.Request('https://'+HOST+KEY,headers={'Range':f'bytes={a}-{min(s.size,a+n)-1}'})
                with urllib.request.urlopen(req,timeout=40) as r: d=r.read()
                with s.lock: s.bytes+=len(d); s.reqs+=1
                return d
            except Exception as e:
                if k==3: raise
    def block(s,off):
        """first whole block at or after off -> (start,end,kind,firstid,data)"""
        need=160000; b=s.get(off,need); j=0
        while True:
            i=b.find(b'\x0a\x07OSMData',j)
            if i<0: b+=s.get(off+len(b),need); continue
            if i<4: j=i+1; continue
            h=struct.unpack('>I',b[i-4:i])[0]
            if not 9<h<70000: j=i+1; continue
            while len(b)<i+h+10: b+=s.get(off+len(b),need)
            try: ds=[v for f,v in fields(b[i:i+h]) if f==3][0]
            except Exception: j=i+1; continue
            st=i+h
            while len(b)<st+ds: b+=s.get(off+len(b),max(need,st+ds-len(b)))
            raw=None
            for f,v in fields(b[st:st+ds]):
                if f==3: raw=zlib.decompress(v)
                elif f==1: raw=v
            if raw is None: raise ValueError('compression')
            k,i0=s.first(raw); return off+i-4,off+st+ds,k,i0,raw
    def first(s,raw):
        for f,v in fields(raw):
            if f==2:
                for g,w in fields(v):
                    if g==1: return 0,[zz(x) for q,x in fields(w) if q==1][0]
                    if g==2:
                        for q,x in fields(w):
                            if q==1: return 0,zz(uv(x,0)[0])
                    if g==3: return 1,[x for q,x in fields(w) if q==1][0]
                    if g==4: return 2,0
    def decode(s,raw,kind,want):
        st=[];gr=[];gran=100;lo=la=0
        for f,v in fields(raw):
            if f==1: st=[x.decode('utf8','replace') for q,x in fields(v)]
            elif f==2: gr.append(v)
            elif f==17: gran=v
            elif f==19: la=v
            elif f==20: lo=v
        out={}
        for g in gr:
            for f,w in fields(g):
                if kind==1 and f==3:
                    it=fields(w); q,i=next(it)
                    if i not in want: continue
                    k=v=r=()
                    for q,x in it:
                        if q==2:k=packed(x)
                        elif q==3:v=packed(x)
                        elif q==8:r=packed(x)
                    a=0;R=[]
                    for x in r: a+=zz(x);R.append(a)
                    out[i]=dict(tags={st[p]:st[z] for p,z in zip(k,v)},refs=R)
                if kind==0 and f==2:
                    D={q:x for q,x in fields(w)}; ids=packed(D[1]); a=0; pos={}
                    for n,x in enumerate(ids):
                        a+=zz(x)
                        if a in want: pos[n]=a
                    if not pos: continue
                    y=x_=0; LA=packed(D[8]);LO=packed(D[9]); kv=packed(D[10]) if 10 in D else []; o=0
                    for n in range(len(ids)):
                        y+=zz(LA[n]);x_+=zz(LO[n]);t={}
                        while o<len(kv) and kv[o]: t[st[kv[o]]]=st[kv[o+1]];o+=2
                        o+=1
                        if n in pos: out[pos[n]]=dict(tags=t,lat=(la+gran*y)*1e-9,lon=(lo+gran*x_)*1e-9)
        return out
    def find(s,kind,ids,log=None):
        """all blocks holding ids"""
        want=set(ids); out={}; todo=sorted(want)
        lo0,hi0=0,s.size
        while todo:
            i=todo[0]; key=(kind,i)
            lo,hi=(0,(-1,0)),(s.size,(3,0))
            for (k,f,a,e) in s.idx:
                if (k,f)<=key and a>=lo[0]: lo=(a,(k,f),e)
                if (k,f)>key and a<hi[0]: hi=(a,(k,f))
            n=0
            while True:
                n+=1
                if n<14 and lo[1][0]==kind==hi[1][0]:
                    t=(i-lo[1][1])/(hi[1][1]-lo[1][1]); w=hi[0]-lo[0]; m=int(lo[0]+t*w)-120000
                    if n%3==0: m=(lo[0]+hi[0])//2
                    m=max(m,lo[2] if len(lo)>2 else 0)
                else: m=(lo[0]+hi[0])//2
                if len(lo)>2 and hi[0]-lo[0]<400000: m=lo[2]
                if m>=hi[0]: m=lo[0]
                a,e,k,f,raw=s.block(m)
                s.idx.append((k,f,a,e))
                if (k,f)<=key:
                    d=s.decode(raw,kind,want) if k==kind else {}
                    if i in d: out.update(d); break
                    # is the next block already beyond?
                    if a==lo[0] or e>=hi[0]: out.update(d); out.setdefault(i,None); break
                    lo=(a,(k,f),e)
                else:
                    if a>=hi[0]:
                        # nothing new between m and hi: step back
                        if len(lo)>2 and m<=lo[2]: out.setdefault(i,None);break
                        hi=(m,hi[1]) if m>lo[0] else hi
                    else: hi=(a,(k,f))
                if n>60: out.setdefault(i,None); break
            s.idx=sorted(set(s.idx))
            todo=[x for x in todo if x not in out]
            if log: print(len(todo),'left',s.reqs,round(s.bytes/1e6),'MB',flush=True)
        return out
