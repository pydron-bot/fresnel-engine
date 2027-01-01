"""How deep the soles stand in the ground, or how high above it, in each move: python3 soles.py GAME.glb Idle,Walk,Run"""
import sys
import numpy as np
from glb import Glb
from ours import mat
for f,clips in ((sys.argv[1],sys.argv[2].split(',')),):
    m=Glb(f); g=m.g; N=g['nodes']; up={c:i for i,n in enumerate(N) for c in n.get('children',[])}; J=g['skins'][0]['joints']; I=m.acc(g['skins'][0]['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
    V=[(m.acc(p['attributes']['POSITION']),m.acc(p['attributes']['JOINTS_0']).astype(int),m.acc(p['attributes']['WEIGHTS_0'])) for M in g['meshes'] for p in M['primitives']]; v=np.concatenate([np.c_[a,np.ones(len(a))] for a,_,_ in V]); j=np.concatenate([b for _,b,_ in V]); w=np.concatenate([c for _,_,c in V]); w/=w.sum(1,keepdims=True)
    for c in clips:
        a=next(a for a in g['animations'] if a['name']==c); K={(x['target']['node'],x['target']['path']):(m.acc(a['samplers'][x['sampler']]['input'])[:,0],m.acc(a['samplers'][x['sampler']]['output'])) for x in a['channels']}; end=max(t[-1] for t,_ in K.values()); out=[]
        for t in np.linspace(0,end,13):
            def world(i):
                n=N[i]; L=np.eye(4)
                def at(p,d):
                    if (i,p) not in K: return np.array(d)
                    x,y=K[i,p]; q=np.array([np.interp(t,x,y[:,k]) for k in range(y.shape[1])]); return q/np.linalg.norm(q) if p=='rotation' else q
                L[:3,:3]=mat(at('rotation',n.get('rotation',[0,0,0,1]))); L[:3,3]=at('translation',n.get('translation',[0,0,0])); return world(up[i])@L if i in up else L
            S=np.array([world(i) for i in J])@I; y=np.einsum('ni,nij,nj->n',w,S[j][:,:,1],v); out.append(round(float(y.min())*100,1))
        print(c,'lowest skin in cm:',out)
