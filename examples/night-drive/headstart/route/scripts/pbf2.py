import pbf,zlib,struct
class P2(pbf.Planet):
    def head(s,off):
        """like block() but reads and unpacks only as much as is needed for the first id"""
        b=s.get(off,60000) if s.exact.get(off) else s.get(off,2600000); j=0
        while True:
            i=b.find(b'\x0a\x07OSMData',j)
            if i<0: b+=s.get(off+len(b),1000000); continue
            if i<4: j=i+1; continue
            h=struct.unpack('>I',b[i-4:i])[0]
            if 9<h<70000: break
            j=i+1
        while len(b)<i+h+400000: b+=s.get(off+len(b),500000)
        ds=[v for f,v in pbf.fields(b[i:i+h]) if f==3][0]; st=i+h; end=off+st+ds
        o=st
        while True:
            t,o=pbf.uv(b,o); 
            if t&7==0: _,o=pbf.uv(b,o)
            else:
                l,o=pbf.uv(b,o)
                if t>>3==3: break
                o+=l
        d=zlib.decompressobj(); raw=d.decompress(b[o:st+ds])
        while True:
            try:
                q=0
                while True:
                    t,q=pbf.uv(raw,q)
                    if t&7==0: _,q=pbf.uv(raw,q); continue
                    l,q=pbf.uv(raw,q)
                    if t>>3==2:
                        t,q=pbf.uv(raw,q); g=t>>3; l,q=pbf.uv(raw,q)
                        if g==2:
                            t,q=pbf.uv(raw,q); l,q=pbf.uv(raw,q); k=(0,pbf.zz(pbf.uv(raw,q)[0]))
                        elif g==3: t,q=pbf.uv(raw,q); k=(1,pbf.uv(raw,q)[0])
                        else: k=(2,0)
                        raise StopIteration
                    q+=l
            except IndexError:
                n=len(b); b+=s.get(off+n,400000); raw+=d.decompress(b[n:st+ds])
            except StopIteration: break
        return off+i-4,end,k[0],k[1]
    def __init__(s): super().__init__(); s.exact={}
    def locate(s,key):
        """offset of the block that holds key, given s.idx (sorted by offset)"""
        for n in range(40):
            lo=max((x for x in s.idx if (x[0],x[1])<=key),key=lambda x:x[2]); hi=min((x for x in s.idx if (x[0],x[1])>key),key=lambda x:x[2])
            if lo[3]>=hi[2]: return lo[2],lo[3]
            w=hi[2]-lo[3]
            if w<3.2e6: m=lo[3]; s.exact[m]=1
            elif n%4==3: m=lo[3]+w//2-1000000
            else:
                t=(key[1]-lo[1])/max(1,hi[1]-lo[1]) if lo[0]==hi[0] else .5
                m=int(lo[3]+min(max(t,.02),.98)*w)-1500000
                m=max(m,lo[3])
            if m==lo[3]: s.exact[m]=1
            a,e,k,f=s.head(m)
            if any(x[2]==a for x in s.idx): # landed on hi: look from lo's end
                s.exact[lo[3]]=1; a,e,k,f=s.head(lo[3])
            with s.lock: s.idx=s.idx+[(k,f,a,e)]
        raise RuntimeError('no block')
    def fetch(s,kind,ids,threads=6,log=True):
        from concurrent.futures import ThreadPoolExecutor
        import collections
        want=set(ids); by=collections.defaultdict(list)
        ids=sorted(want); parts=[ids[k::1][:0] for k in range(1)]
        def loc(i): return i,s.locate((kind,i))
        with ThreadPoolExecutor(threads) as T:
            for i,a in T.map(loc,ids): by[a].append(i)
            if log: print('blocks',len(by),s.reqs,round(s.bytes/1e6),'MB',flush=True)
            out={}
            for d in T.map(lambda a:s.decode(s.block(a[0])[4],kind,want),list(by)): out.update(d)
        if log: print('done',len(out),'of',len(want),s.reqs,round(s.bytes/1e6),'MB',flush=True)
        return out
