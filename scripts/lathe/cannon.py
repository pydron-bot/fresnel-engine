# An old harbor cannon in 126 measured pieces, and its four materials: writes prop.json and source/surface.png for Bloodlathe (give its folder and our metal picture).
import json, math, sys, numpy as np
from PIL import Image, ImageFilter
D=sys.argv[1].rstrip('/')+'/'; rng=np.random.default_rng(7); S=1024
def noise(sx,sy):
    a=rng.random((sy,sx)).astype('f4'); return np.asarray(Image.fromarray(a).resize((S,S),Image.BICUBIC))
def wood(base,dark,planks):
    g=0.5*noise(160,6)+0.3*noise(400,14)+0.2*noise(40,3); v=np.linspace(0,1,S)[:,None]; x=np.linspace(0,planks,S)[None]; pl=np.floor(x).astype(int).clip(0,planks-1); tone=rng.random(planks)[pl]*0.28-0.14
    gap=np.clip(1-np.minimum(x%1,1-x%1)*planks*9,0,1); a=np.array(dark)+(np.array(base)-np.array(dark))*(g+tone).clip(0,1)[...,None]; a*= (1-0.75*gap)[...,None]; w=(noise(9,7)>0.68)*0.12; return a*(1-w[...,None])+np.array([150,148,140])*w[...,None]
metal=np.asarray(Image.open(sys.argv[2]).convert('L').resize((S,S))).astype('f4')/255
def iron():
    a=np.stack([54+46*metal,56+46*metal,60+46*metal],-1); r=np.clip((noise(14,14)*0.6+noise(60,60)*0.4-0.56)*6,0,1)[...,None]; rust=np.stack([118+60*noise(90,90),66+36*noise(90,90),40+20*noise(90,90)],-1); return a*(1-r*0.6)+rust*r*0.6
def brass():
    a=np.stack([168+50*metal,128+44*metal,62+30*metal],-1); r=np.clip((noise(12,12)*0.6+noise(50,50)*0.4-0.55)*5,0,1)[...,None]; return a*(1-r*0.5)+np.array([74,104,88])*r*0.5
im=np.zeros((2*S,2*S,3)); im[:S,:S]=wood((156,112,70),(74,48,28),4); im[:S,S:]=wood((112,66,48),(44,26,20),5); im[S:,:S]=iron(); im[S:,S:]=brass()
Image.fromarray(im.clip(0,255).astype('uint8')).save(D+'source/surface.png')
P=[]; W=[1,1,1]
def rnd(n,sw,rows,turn=None,c=W):
    p=dict(name=n,swatch=sw,colour=c,depth=[],rows=rows)
    if turn: p['turn']=turn
    P.append(p)
def flat(n,sw,depth,rows,turn=None,c=W):
    p=dict(name=n,swatch=sw,colour=c,depth=depth,rows=rows)
    if turn: p['turn']=turn
    P.append(p)
H=0.92                                                    # the bore above the ground
def lie(n,sw,pts,c=W): rnd(n,sw,[[0,z,-H,r,r] for z,r in sorted(pts,key=lambda q:-q[0])],[90,0,0],c)   # z forward, radius
lie('barrel',2,[(1.58,.150),(1.55,.172),(1.49,.176),(1.43,.150),(1.38,.132),(0.9,.146),(0.36,.166),(0.34,.176),(-0.1,.190),(-0.14,.203),(-0.62,.216),(-0.72,.214),(-0.80,.17),(-0.85,.10)])
for i,(z,r) in enumerate([(1.34,.146),(0.80,.160),(0.35,.186),(-0.12,.212),(-0.70,.228)]): lie(f'ring-{i}',2,[(z+.03,r-.018),(z+.018,r),(z-.018,r),(z-.03,r-.018)])
lie('muzzle-dark',2,[(1.584,.088),(1.50,.088)],[.05,.05,.05]); lie('neck',2,[(-.84,.06),(-.93,.045)]); lie('knob',2,[(-.90,.035),(-.93,.072),(-.975,.088),(-1.02,.072),(-1.05,.02)])
rnd('touch-hole',3,[[0,H+.235,-.52,.03,.03],[0,H+.19,-.52,.038,.038]])
def across(n,sw,x0,x1,y,z,r,c=W,pts=None): rnd(n,sw,[[-y,x,z,q,q] for x,q in (pts or [(x1,r),(x0,r)])],[0,0,-90],c)
across('trunnion',2,-.41,.41,H-.03,.22,.07)
for s,n in ((1,'left'),(-1,'right')):
    a,b=sorted((s*.245,s*.345)); d=[a,b]
    def cheek(k,pts): flat(f'cheek-{n}-{k}',0,d,[[-z,y] for z,y in pts],[0,90,0])
    cheek('low',[(-.95,.27),(-.95,.44),(.62,.44),(.62,.27)]); cheek('mid',[(-.55,.43),(-.55,.60),(.60,.60),(.60,.43)]); cheek('top',[(-.20,.59),(-.16,.78),(.10,.86),(.55,.86),(.60,.59)])
    e=s*.35; f=[min(e-.012,e+.012),max(e-.012,e+.012)]
    for k,(z0,z1,y0,y1) in enumerate([(.02,.42,.80,.84),(-.90,.58,.33,.36),(-.50,.56,.50,.53)]): flat(f'strap-{n}-{k}',2,f,[[-z1,y0],[-z0,y0],[-z0,y1],[-z1,y1]],[0,90,0])
    for k,(z,y) in enumerate([(-.85,.345),(-.45,.345),(0,.345),(.45,.345),(-.42,.515),(.05,.515),(.48,.515),(.06,.82),(.38,.82)]): across(f'bolt-{n}-{k}',2,0,0,y,z,0,W,sorted([(e+s*.03,.008),(e+s*.022,.018),(e,.024)],reverse=True))
    flat(f'cap-{n}',2,[a-.005,b+.005],[[-.36,.86],[-.08,.86],[-.10,.955],[-.16,.985],[-.28,.985],[-.34,.955]],[0,90,0])
    for k,(z,r) in enumerate([(.42,.20),(-.72,.20)]):
        x0,x1=sorted((s*.37,s*.49)); across(f'wheel-{n}-{k}',1,x0,x1,r,z,r-.012); across(f'tire-{n}-{k}',2,0,0,r,z,0,W,[(x1-.02,r-.006),(x1-.03,r),(x0+.03,r),(x0+.02,r-.006)])
        across(f'hub-{n}-{k}',2,0,0,r,z,0,W,sorted([(s*.53,.035),(s*.515,.055),(s*.48,.065)],reverse=True)); rnd(f'pin-{n}-{k}',2,[[s*.522,r+.085,z,.01,.01],[s*.522,r-.085,z,.01,.01]])
    for k,z in enumerate((-.93,.1)):                      # rings for the ropes
        for q in range(10):
            t0,t1=2*math.pi*q/10,2*math.pi*(q+1)/10; cy,R=.40,.045; x=s*.372; zc=z
            y0,z0,y1,z1=cy-.03+R*math.cos(t0),zc+R*math.sin(t0),cy-.03+R*math.cos(t1),zc+R*math.sin(t1)
            if y0<y1: y0,z0,y1,z1=y1,z1,y0,z0
            if y0-y1<.004: y0+=.004
            rnd(f'eye-{n}-{k}-{q}',2,[[x,y0+.004,z0,.009,.009],[x,y1-.004,z1,.009,.009]])
for z,k in ((.42,0),(-.72,1)):
    flat(f'axle-{k}',0,[z-.075,z+.075],[[-.36,.12],[.36,.12],[.36,.29],[-.36,.29]]); across(f'arm-{k}',2,-.50,.50,.20,z,.04)
flat('bed',0,[-.93,.40],[[-.25,.36],[.25,.36],[.25,.42],[-.25,.42]])
flat('front-board',1,[.50,.58],[[-.25,.30],[.25,.30],[.25,.66],[-.25,.66]])
flat('block',1,[-.14,.14],[[.30,.42],[.86,.42],[.86,.66],[.30,.60]],[0,90,0]); rnd('wedge-grip',1,[[0,.60,-.95,.02,.02],[0,.50,-.90,.03,.03]])
# balls in a wooden frame beside it
bx,bz,R=.98,.15,.085
for k,(x0,x1,z0,z1) in enumerate([(-.30,.30,-.30,-.25),(-.30,.30,.25,.30),(-.30,-.25,-.26,.26),(.25,.30,-.26,.26)]): flat(f'frame-{k}',0,[bz+z0,bz+z1],[[bx+x0,0],[bx+x1,0],[bx+x1,.07],[bx+x0,.07]])
flat('frame-floor',1,[bz-.27,bz+.27],[[bx-.27,0.004],[bx+.27,0.004],[bx+.27,.022],[bx-.27,.022]])
def ball(n,x,y,z): rnd(n,2,[[x,y+R*math.cos(t),z,max(.004,R*math.sin(t)),max(.004,R*math.sin(t))] for t in np.linspace(0.03,math.pi-.03,9)])
n=0
for lay,cnt in enumerate((3,2,1)):
    for i in range(cnt):
        for j in range(cnt): ball(f'ball-{n}',bx+(i-(cnt-1)/2)*.168,.022+R+lay*.119,bz+(j-(cnt-1)/2)*.168); n+=1
json.dump(P,open(D+'prop.json','w')); print(len(P),'pieces')
