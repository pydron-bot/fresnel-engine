import struct,math,numpy as np
def wkb(b,o=0):
    e='<' if b[o] else '>'; t=struct.unpack_from(e+'I',b,o+1)[0]&0xff; o+=5
    if t==1: return ('P',np.frombuffer(b,e+'f8',2,o)),o+16
    if t==2:
        n=struct.unpack_from(e+'I',b,o)[0]; return ('L',np.frombuffer(b,e+'f8',2*n,o+4).reshape(-1,2)),o+4+16*n
    if t==3:
        n=struct.unpack_from(e+'I',b,o)[0]; o+=4; R=[]
        for _ in range(n):
            k=struct.unpack_from(e+'I',b,o)[0]; R.append(np.frombuffer(b,e+'f8',2*k,o+4).reshape(-1,2)); o+=4+16*k
        return ('A',R),o
    n=struct.unpack_from(e+'I',b,o)[0]; o+=4; G=[]
    for _ in range(n): g,o=wkb(b,o); G.append(g)
    return ('M',G),o
A=6378137.0; E2=0.00669437999014
def radii(lat):
    s=np.sin(np.radians(lat)); w=1-E2*s*s
    return A*(1-E2)/w**1.5, A/np.sqrt(w)
def seglen(p):
    """ellipsoidal length of each piece (m), good to under 1e-6 for pieces of a few km"""
    d=np.diff(p,axis=0); m=(p[1:,1]+p[:-1,1])/2; M,N=radii(m)
    return np.hypot(np.radians(d[:,1])*M,np.radians(d[:,0])*N*np.cos(np.radians(m)))
def cum(p): return np.concatenate([[0],np.cumsum(seglen(p))])
class LCC:
    """Local equal-scale plane: transverse to nothing fancy, an oblique frame is not needed: Lambert conformal conic, NAD83-like ellipsoid"""
    def __init__(s,lat1=37.45,lat2=38.45,lat0=37.95,lon0=-91.7):
        f=np.radians; s.e=math.sqrt(E2)
        m=lambda a: math.cos(a)/math.sqrt(1-E2*math.sin(a)**2)
        s.t=lambda a: np.tan(np.pi/4-a/2)/((1-s.e*np.sin(a))/(1+s.e*np.sin(a)))**(s.e/2)
        a1,a2,a0=f(lat1),f(lat2),f(lat0); s.lon0=f(lon0)
        s.n=(math.log(m(a1))-math.log(m(a2)))/(math.log(s.t(a1))-math.log(s.t(a2)))
        s.F=m(a1)/(s.n*s.t(a1)**s.n); s.r0=A*s.F*s.t(a0)**s.n
    def fwd(s,ll):
        ll=np.asarray(ll); r=A*s.F*s.t(np.radians(ll[...,1]))**s.n; th=s.n*(np.radians(ll[...,0])-s.lon0)
        return np.stack([r*np.sin(th),s.r0-r*np.cos(th)],-1)   # x east, y north
    def inv(s,xy):
        xy=np.asarray(xy); x,y=xy[...,0],s.r0-xy[...,1]; r=np.hypot(x,y); th=np.arctan2(x,y); t=(r/(A*s.F))**(1/s.n)
        a=np.pi/2-2*np.arctan(t)
        for _ in range(6): a=np.pi/2-2*np.arctan(t*((1-s.e*np.sin(a))/(1+s.e*np.sin(a)))**(s.e/2))
        return np.stack([np.degrees(th/s.n+s.lon0),np.degrees(a)],-1)
def utm15(ll):
    """WGS84/NAD83 -> UTM zone 15 (Kruger series, mm accuracy)"""
    ll=np.asarray(ll,float); f=1/298.257222101; n=f/(2-f); A0=A/(1+n)*(1+n*n/4+n**4/64)
    al=[n/2-2*n*n/3+5*n**3/16, 13*n*n/48-3*n**3/5, 61*n**3/240]
    ph=np.radians(ll[...,1]); lm=np.radians(ll[...,0]+93); e=2*math.sqrt(n)/(1+n)
    t=np.sinh(np.arctanh(np.sin(ph))-e*np.arctanh(e*np.sin(ph))); xi=np.arctan2(t,np.cos(lm)); et=np.arctanh(np.sin(lm)/np.sqrt(1+t*t))
    E=et.copy();N=xi.copy()
    for j,a in enumerate(al,1): E+=a*np.cos(2*j*xi)*np.sinh(2*j*et); N+=a*np.sin(2*j*xi)*np.cosh(2*j*et)
    return np.stack([500000+0.9996*A0*E,0.9996*A0*N],-1)
class Albers:
    """EPSG:6350 CONUS Albers, used by the USGS seamless 1 m set"""
    def __init__(s):
        f=np.radians; e=s.e=math.sqrt(0.00669438002290); s.a=6378137.0
        m=lambda p: math.cos(p)/math.sqrt(1-e*e*math.sin(p)**2)
        s.q=lambda p:(1-e*e)*(np.sin(p)/(1-e*e*np.sin(p)**2)-np.log((1-e*np.sin(p))/(1+e*np.sin(p)))/(2*e))
        a,b,c=f(29.5),f(45.5),f(23.0); s.n=(m(a)**2-m(b)**2)/(s.q(b)-s.q(a)); s.C=m(a)**2+s.n*s.q(a); s.r0=s.a*math.sqrt(s.C-s.n*s.q(c))/s.n
    def fwd(s,ll):
        ll=np.asarray(ll,float); r=s.a*np.sqrt(s.C-s.n*s.q(np.radians(ll[...,1])))/s.n; t=s.n*np.radians(ll[...,0]+96)
        return np.stack([r*np.sin(t),s.r0-r*np.cos(t)],-1)
