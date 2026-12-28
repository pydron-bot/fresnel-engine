import json,sys
from PIL import Image,ImageDraw,ImageChops
sys.argv; import importlib.util
C=json.load(open('data/clusters.json'))
src=open('scripts/label.py').read().split('chars=')[0]; exec(src)
by=collections.defaultdict(list)
for ch,s,k,n,g in C:
    if ch and s<.17: by[ch].append((k[1],n,s,g))
rows=sorted(by); cw,chh=46,60; N=26
im=Image.new('RGB',(cw*(N+1)*2,chh*((len(rows)+1)//2)),'white'); d=ImageDraw.Draw(im)
def draw(cs,box):
    xs=[p[0] for c in cs for p in c];ys=[p[1] for c in cs for p in c]; s=40/(max(ys)-min(ys)); t0=Image.new('1',(cw,46))
    for c in cs:
        t=Image.new('1',t0.size); ImageDraw.Draw(t).polygon([((p[0]-min(xs))*s+2,(p[1]-min(ys))*s+2) for p in c],fill=1); t0=ImageChops.logical_xor(t0,t)
    im.paste((0,60,40),(box[0],box[1]),t0)
for r,ch in enumerate(rows):
    X=(r%2)*cw*(N+1); Y=(r//2)*chh; d.text((X+4,Y+15),ch,fill='red')
    L=sorted(by[ch],key=lambda t:-t[1])[:N]; L.sort(key=lambda t:t[0])
    for j,(a,n,s,g) in enumerate(L):
        draw(flat(g[6]),(X+cw*(j+1),Y)); d.text((X+cw*(j+1),Y+46),f"{a} {n}",fill='black')
im.save('fig/clusters.png'); print(im.size)
