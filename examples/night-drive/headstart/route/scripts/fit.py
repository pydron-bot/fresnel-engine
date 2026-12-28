"""Turns the map's broken lines into smooth driving lines: smallest change of curvature within the map's own accuracy.
One point every 10 m on the Lambert plane. No scipy: banded solve in numpy, blocks of 3 (block tridiagonal)."""
import sys,pickle; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,geo,numpy as np
def solve_band(D,B):
    """D[k]=k-th upper diagonal of an SPD matrix with bandwidth 3; B right sides"""
    n=len(D[0]); m=3; N=(n+m-1)//m; pad=N*m
    A=np.zeros((N,3,3));U=np.zeros((N,3,3)); b=np.zeros((pad,B.shape[1])); b[:n]=B; d=[np.zeros(pad) for _ in range(4)]
    for k in range(4): d[k][:len(D[k])]=D[k]
    d[0][n:]=1
    for i in range(3):
        for j in range(3):
            k=j-i
            A[:,i,j]=d[abs(k)][min(i,j)::3][:N]
            k=3+j-i
            if 0<=k<=3: U[:,i,j]=d[k][i::3][:N]
    b=b.reshape(N,3,-1); inv=np.zeros_like(A); G=np.zeros_like(A)
    for i in range(N):
        if i: A[i]-=U[i-1].T@G[i-1]; b[i]-=U[i-1].T@b[i-1]
        inv[i]=np.linalg.inv(A[i]); G[i]=inv[i]@U[i]; b[i]=inv[i]@b[i]
    for i in range(N-2,-1,-1): b[i]-=G[i]@b[i+1]
    return b.reshape(pad,-1)[:n]
def smooth(n,ti,V,w,lam,order=3):
    """grid values x[0..n-1]; data V at fractional grid positions ti with weights w; penalty lam*|Delta^order x|^2"""
    i=np.minimum(ti.astype(int),n-2); f=ti-i; D=[np.zeros(n) for _ in range(4)]; B=np.zeros((n,V.shape[1]))
    np.add.at(D[0],i,w*(1-f)**2); np.add.at(D[0],i+1,w*f*f); np.add.at(D[1],i,w*f*(1-f))
    np.add.at(B,i,(w*(1-f))[:,None]*V); np.add.at(B,i+1,(w*f)[:,None]*V)
    c={2:[1,-2,1],3:[-1,3,-3,1]}[order]; m=n-order; lam=np.broadcast_to(lam,(m,))
    for a in range(order+1):
        for b_ in range(a,order+1): D[b_-a][a:a+m]+=lam*c[a]*c[b_]
    D[0]+=1e-9
    return solve_band(D,B)
if __name__=='__main__':
    C=pickle.load(open(ov.R+'/raw/line0.pkl','rb')); L=geo.LCC(); R={}
    for nm in ('wb','eb'):
        p=L.fwd(C[nm]['ll']); s=C[nm]['s']; n=int(s[-1]//10)+1
        # chord points between far vertices carry a small weight so that long gaps stay near the map
        X=[p];Tt=[s];Wt=[np.ones(len(s))]
        for i in np.nonzero(np.diff(s)>60)[0]:
            k=int((s[i+1]-s[i])//40); f=np.arange(1,k+1)/(k+1); X.append(p[i]+(p[i+1]-p[i])*f[:,None]); Tt.append(s[i]+(s[i+1]-s[i])*f); Wt.append(np.full(k,0.02))
        X=np.concatenate(X);Tt=np.concatenate(Tt);Wt=np.concatenate(Wt); o=X.mean(0)
        w=Wt.copy(); lam=3000.
        for it in range(3):
            q=smooth(n,np.minimum(Tt/10,n-1.0001),X-o,w,lam)+o
            e=np.stack([np.interp(Tt/10,np.arange(n),q[:,k]) for k in (0,1)],1)-X; r=np.hypot(*e.T); print(nm,it,'vertex miss rms %.2f max %.2f p99 %.2f'%(np.sqrt((r[:len(s)]**2).mean()),r[:len(s)].max(),np.quantile(r[:len(s)],.99)))
            w=Wt*np.where((r>1.5)&(Wt==1),(r/1.5)**2,1)*1.0
        d=np.gradient(q,axis=0); dd=np.gradient(d,axis=0); k=(d[:,0]*dd[:,1]-d[:,1]*dd[:,0])/np.hypot(*d.T)**3
        S=np.concatenate([[0],np.cumsum(np.hypot(*np.diff(q,axis=0).T))]); print('length',S[-1],s[-1],'min radius',1/np.abs(k).max(),'at mi',S[np.abs(k).argmax()]/1609.344,'R<300 share',(np.abs(k)>1/300).mean(),'max dk/ds',np.abs(np.diff(k)/10).max())
        # equal steps by true arc length
        g=np.arange(0,S[-1],10.); q=np.stack([np.interp(g,S,q[:,a]) for a in (0,1)],1) if False else q
        R[nm]=dict(xy=q,s=S,k=k)
    pickle.dump(R,open(ov.R+'/raw/fit.pkl','wb'))
