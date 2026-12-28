"""Reads parts of USGS GeoTIFFs over HTTP ranges. Own small reader: no GDAL needed."""
import struct,zlib,urllib.request,numpy as np,math,threading
B='https://prd-tnm.s3.amazonaws.com/'; ST={'bytes':0,'req':0}
def get(k,a,n):
    for t in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(B+k,headers={'Range':f'bytes={a}-{a+n-1}'}),timeout=40) as r: d=r.read()
            ST['bytes']+=len(d);ST['req']+=1; return d
        except Exception:
            if t==3: raise
TY={1:1,2:1,3:2,4:4,5:8,6:1,7:1,8:2,9:4,10:8,11:4,12:8,13:4,16:8,17:8,18:8}; FM={1:'B',3:'H',4:'I',11:'f',12:'d',16:'Q',13:'I'}
def lzw(d):
    out=bytearray(); tab=[bytes([i]) for i in range(256)]+[b'',b'']; bits=9;buf=n=0;prev=None
    for x in d:
        buf=(buf<<8|x)&0xffffffff;n+=8
        if n<bits: continue
        n-=bits; c=(buf>>n)&((1<<bits)-1)
        if c==257: break
        if c==256: tab=tab[:258];bits=9;prev=None;continue
        if prev is None: e=tab[c]
        else:
            e=tab[c] if c<len(tab) else prev+prev[:1]
            tab.append(prev+e[:1])
            m=len(tab)+1
            if m>=2048: bits=12
            elif m>=1024: bits=11
            elif m>=512: bits=10
        out+=e;prev=e
    return bytes(out)
class Tif:
    def __init__(s,key):
        s.key=key; s.hd=get(key,0,65536); e=s.e='<' if s.hd[:2]==b'II' else '>'
        s.big=struct.unpack_from(e+'H',s.hd,2)[0]==43; o=struct.unpack_from(e+('Q' if s.big else 'I'),s.hd,8 if s.big else 4)[0]
        s.ifd=[]; 
        while o:
            T,o=s.dir(o); s.ifd.append(T)
        T=s.ifd[0]; s.w,s.h=T[256][0],T[257][0]
        if 33922 in T: s.sx,s.sy=T[33550][:2]; s.x0,s.y0=T[33922][3]-T[33922][0]*s.sx,T[33922][4]+T[33922][1]*s.sy
        s.nodata=float(T[42113].split(b'\0')[0]) if 42113 in T else None; s.cache={}; s.lock=threading.Lock()
    def rd(s,a,n):
        if a+n<=len(s.hd): return s.hd[a:a+n]
        return get(s.key,a,n)
    def dir(s,o):
        e=s.e; c,oo=('Q',8) if s.big else ('H',2); n=struct.unpack(e+c,s.rd(o,oo))[0]; z=20 if s.big else 12; b=s.rd(o+oo,n*z+8); T={}
        for i in range(n):
            t,y=struct.unpack_from(e+'HH',b,i*z); k=struct.unpack_from(e+('Q' if s.big else 'I'),b,i*z+4)[0]; v=b[i*z+(12 if s.big else 8):i*z+z]; l=k*TY.get(y,1)
            if l>len(v): v=s.rd(struct.unpack(e+('Q' if s.big else 'I'),v)[0],l)
            T[t]=v[:l] if y not in FM else struct.unpack(e+str(k)+FM[y],v[:l])
        return T,struct.unpack_from(e+('Q' if s.big else 'I'),b,n*z)[0]
    def tile(s,i,lv=0):
        T=s.ifd[lv]
        if 322 in T: tw,th,of,ct=T[322][0],T[323][0],T[324],T[325]
        else: tw,th,of,ct=T[256][0],T[278][0],T[273],T[279]
        if ct[i]==0: return np.full((th,tw),np.nan,'f4')
        d=get(s.key,of[i],ct[i]); c=T[259][0]
        d=zlib.decompress(d) if c in (8,32946) else lzw(d) if c==5 else d
        p=T.get(317,(1,))[0]; h=len(d)//(tw*4)
        if p==3:
            a=np.frombuffer(d,'u1').reshape(h,tw*4); a=np.cumsum(a,axis=1,dtype='u1').reshape(h,4,tw); a=a[:,::-1].transpose(0,2,1) ; a=np.ascontiguousarray(a).view('<f4')[...,0]
        else:
            a=np.frombuffer(d,s.e+'f4').reshape(h,tw)
            if p==2: a=np.cumsum(np.frombuffer(d,s.e+'u4').reshape(h,tw),axis=1,dtype='u4').view('f4')
        a=a.astype('f4').copy()
        if s.nodata is not None: a[(a==np.float32(s.nodata))|(a<-1e4)|(a>1e5)]=np.nan
        return a
from PIL import Image
import io,re
def lzw(d,n=None,w=2048):
    """TIFF LZW through Pillow's libtiff: wrap the bytes as a one-strip grey picture"""
    h=n//w; e=[(256,4,1,w),(257,4,1,h),(258,3,1,8),(259,3,1,5),(262,3,1,1),(273,4,1,8+2+9*12+4),(277,3,1,1),(278,4,1,h),(279,4,1,len(d))]
    b=b'II*\0'+struct.pack('<IH',8,9)+b''.join(struct.pack('<HHI',a,t,c)+(struct.pack('<HH',v,0) if t==3 else struct.pack('<I',v)) for a,t,c,v in e)+b'\0\0\0\0'+d
    return np.asarray(Image.open(io.BytesIO(b))).tobytes()
_z=Tif.tile
def tile(s,i,lv=0):
    T=s.ifd[lv]
    if T[259][0]!=5 or 322 not in T: return _z(s,i,lv)
    tw,th=T[322][0],T[323][0]
    if T[325][i]==0: return np.full((th,tw),np.nan,'f4')
    d=lzw(get(s.key,T[324][i],T[325][i]),tw*th*4,tw*4); p=T.get(317,(1,))[0]
    if p==3: a=np.cumsum(np.frombuffer(d,'u1').reshape(th,tw*4),axis=1,dtype='u1').reshape(th,4,tw)[:,::-1].transpose(0,2,1); a=np.ascontiguousarray(a).view('<f4')[...,0]
    elif p==2: a=np.cumsum(np.frombuffer(d,s.e+'u4').reshape(th,tw),axis=1,dtype='u4').view('f4')
    else: a=np.frombuffer(d,s.e+'f4').reshape(th,tw)
    a=a.astype('f4').copy()
    if s.nodata is not None: a[(a==np.float32(s.nodata))|(a<-1e4)|(a>1e5)]=np.nan
    return a
Tif.tile=tile
def sample_tif(t,E,N,lv,out,todo):
    """bilinear at projected E,N; writes out[todo]"""
    from concurrent.futures import ThreadPoolExecutor
    T=t.ifd[lv]; W,H=T[256][0],T[257][0]; r=t.w/W*t.sx; tw=T[322][0]; across=(W+tw-1)//tw
    x=(E[todo]-t.x0)/r-.5; y=(t.y0-N[todo])/r-.5; x=np.clip(x,0,W-1.001); y=np.clip(y,0,H-1.001)
    xi=x.astype(int);yi=y.astype(int);fx=x-xi;fy=y-yi
    need=set()
    for a in (0,1):
        for b in (0,1): need|=set(np.unique((yi+a)//tw*across+(xi+b)//tw).tolist())
    with ThreadPoolExecutor(6) as P: G=dict(zip(need,P.map(lambda i:t.tile(i,lv),need)))
    lut=np.full(max(need)+1,-1); st=np.stack(list(G.values())); lut[list(G)]=np.arange(len(G))
    v=lambda a,b: st[lut[(yi+a)//tw*across+(xi+b)//tw],(yi+a)%tw,(xi+b)%tw]
    out[todo]=(v(0,0)*(1-fx)+v(0,1)*fx)*(1-fy)+(v(1,0)*(1-fx)+v(1,1)*fx)*fy
class Dem:
    def __init__(s,R):
        import pickle,geo,glob; s.s1=pickle.load(open(R+'/raw/s1m.pkl','rb')); s.geo=geo; s.al=geo.Albers(); s.R=R; s.t={}
        s.pj={}
        for p in ('MO_FEMANRCS_2020_D20','MO_FEMA_R7_South_B2_2017','MO_SaintLouis_2017','MO_WestCentral_2018_D19'):
            for l in open(R+'/raw/'+p+'.lst'):
                m=re.search(r'_x(\d+)y(\d+)_',l); s.pj.setdefault((int(m[1]),int(m[2])),[]).append(l.strip())
        s.use={}
    def tif(s,k):
        if k not in s.t: s.t[k]=Tif(k)
        return s.t[k]
    def h(s,ll,lv=1):
        sh=ll.shape[:-1]; ll=ll.reshape(-1,2); z=np.full(len(ll),np.nan,'f4'); p=s.al.fwd(ll)
        key=(np.floor(p[:,1]/1e4).astype(int)+1)*100000+np.floor(p[:,0]/1e4).astype(int)
        for k in np.unique(key):
            q=s.s1.get((k//100000*10,k%100000*10))
            if q: i=np.nonzero(key==k)[0]; sample_tif(s.tif(q),p[:,0],p[:,1],lv,z,i); s.use['S1M']=s.use.get('S1M',0)+int(np.isfinite(z[i]).sum())
        i=np.nonzero(np.isnan(z))[0]
        if len(i):
            u=s.geo.utm15(ll); key=np.ceil(u[:,1]/1e4).astype(int)*1000+np.floor(u[:,0]/1e4).astype(int)
            for k in np.unique(key[i]):
                for q in s.pj.get((k%1000,k//1000),[]):
                    j=i[(key[i]==k)&np.isnan(z[i])]
                    if len(j): sample_tif(s.tif(q),u[:,0],u[:,1],lv,z,j); n=q.split('/')[4]; s.use[n]=s.use.get(n,0)+int(np.isfinite(z[j]).sum())
        return z.reshape(sh)
