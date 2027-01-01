import json, subprocess, sys, numpy as np
from PIL import Image, ImageDraw, ImageFont
T,V=sys.argv[1:3]; R=json.load(open(T+'/pose.json')); n=len(R)
W=np.array([r[0]['w'] for r in R])[:,:,:3]*[1,-1,-1]; P=np.array([r[0]['p'] for r in R])[:,:,:2]
def smooth(a,s):
    k=np.arange(-4*s,4*s+1); g=np.exp(-k**2/(2*s*s)); g/=g.sum(); p=np.pad(a,((4*s,4*s),)+((0,0),)*(a.ndim-1),'edge'); return np.apply_along_axis(lambda v:np.convolve(v,g,'valid'),0,p)
w=smooth(W,3)
# the picture plane (x,y) is measured, the depth (z) is guessed: standing still, hips are above ankles, so take the lean out
st=np.r_[0:20,n-20:n]; up=((w[:,[11,12]].mean(1)-w[:,[27,28]].mean(1))[st]).mean(0); a=np.arctan2(up[2],up[1]); print('sideways lean taken out: %.1f degrees'%np.degrees(a))
c,s=np.cos(a),np.sin(a); y,z=w[...,1].copy(),w[...,2].copy(); w[...,1]=y*c+z*s; w[...,2]=z*c-y*s
# one length per pair of limbs, left as long as right
par=[(23,25,24,26),(25,27,26,28),(11,13,12,14),(13,15,14,16)]
D=lambda q,a,b:q[:,b]-q[:,a]; u=lambda v:v/np.linalg.norm(v,axis=1,keepdims=True)
dirs={}; 
for a,b,e,f in par:
    l=np.median(np.r_[np.linalg.norm(D(w,a,b),axis=1),np.linalg.norm(D(w,e,f),axis=1)])
    dirs[(a,b)]=u(D(w,a,b))*l; dirs[(e,f)]=u(D(w,e,f))*l
q=w.copy(); hip=w[:,[23,24]].mean(1); sh=w[:,[11,12]].mean(1); hw=np.array([0,0,.10]); sw=np.array([0,0,.18]); tl=np.median(np.linalg.norm(sh-hip,axis=1)); t=u(sh-hip)*tl
side=np.sign((w[:,23,2]-w[:,24,2]).mean())
q[:,23]=hip+side*hw; q[:,24]=hip-side*hw; q[:,11]=hip+t+side*sw; q[:,12]=hip+t-side*sw
for a,b in dirs:
    q[:,b]=q[:,a]+dirs[(a,b)]
for a in (27,28):
    for b in (a+2,a+4): q[:,b]=q[:,a]+np.median(w[:,b]-w[:,a],axis=0)
off=q[:,28].copy(); q-= (off-off.mean(0))[:,None,:]          # the near foot stays where it stands
q[...,1]-=np.median(q[:,[29,30,31,32],1])
b=np.abs(np.diff(q,2,axis=0)); print('jitter mm/frame: shoulders %.1f wrists %.1f knees %.1f'%tuple(1000*np.median(np.linalg.norm(np.diff(q[:,k],2,axis=0),axis=2)) for k in ([11,12],[15,16],[25,26])))
print('hip height cm: standing %.0f, sitting %.0f'%(100*q[st][:,[23,24],1].mean(),100*q[:,[23,24],1].mean(1).min()), '| far foot slides cm', (100*np.ptp(q[:,27],axis=0)).round(1))
raw=subprocess.run(['ffmpeg','-v','error','-i',V,'-f','rawvideo','-pix_fmt','rgb24','-'],capture_output=True).stdout; F=np.frombuffer(raw,np.uint8).reshape(-1,720,1280,3)
f=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',22); L=[(11,13),(13,15),(12,14),(14,16),(23,25),(25,27),(24,26),(26,28),(11,12),(23,24),(11,23),(12,24),(27,31),(28,32),(27,29),(28,30),(29,31),(30,32)]
col=lambda a,b:(230,230,230) if a%2!=b%2 else ((90,200,255) if a%2 else (255,150,60))
def fig(i,yaw,label):
    im=Image.new('RGB',(420,720),(24,28,36)); g=ImageDraw.Draw(im); c,s=np.cos(yaw),np.sin(yaw); m=q[:,[23,24]].mean((0,1)); x=(q[i,:,0]-m[0])*c+(q[i,:,2]-m[2])*s; h=q[i,:,1]
    p=np.stack([210+x*360,665-h*360],1); g.line([(20,667),(400,667)],fill=(90,95,105),width=2)
    for a,b in L: g.line([tuple(p[a]),tuple(p[b])],fill=col(a,b),width=10)
    n0=(p[11]+p[12])/2; d=n0-(p[23]+p[24])/2; d=d/np.linalg.norm(d); hd=n0+d*62; g.line([tuple(n0),tuple(n0+d*24)],fill=(230,230,230),width=8); g.ellipse([hd[0]-32,hd[1]-40,hd[0]+32,hd[1]+40],outline=(230,230,230),width=6); g.text((12,10),label,font=f,fill='white'); return im
p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1440x720','-r','24','-i','-','-an','-c:v','libx264','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',T+'/sit-check.mp4'],stdin=subprocess.PIPE); keep={}
for i in range(n):
    s=Image.new('RGB',(1440,720)); im=Image.fromarray(F[i]).crop((250,0,850,720)); g=ImageDraw.Draw(im); g.text((12,10),'Your clip',font=f,fill='white'); s.paste(im,(0,0)); s.paste(fig(i,0,'Cleaned, from the side'),(600,0)); s.paste(fig(i,-.9,'Cleaned, from the corner'),(1020,0)); p.stdin.write(s.tobytes())
    if i in range(6,192,21): keep[i]=s
p.stdin.close(); p.wait(); sh=Image.new('RGB',(720*3,360*3))
for j,i in enumerate(sorted(keep)[:9]): sh.paste(keep[i].resize((720,360)),(720*(j%3),360*(j//3)))
sh.save(T+'/clean.jpg',quality=90)
