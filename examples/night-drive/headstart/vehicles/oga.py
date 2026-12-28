import re,subprocess,sys,html
from PIL import Image,ImageDraw
import io
def get(u): return subprocess.run(['curl','-sS','-m','25','-A','Mozilla/5.0',u],capture_output=True).stdout
ims=[]
for s in sys.argv[2:]:
    t=get('https://opengameart.org/content/'+s).decode('utf8','ignore')
    lic=re.findall(r"class='license-name'>([^<]+)<",t) or re.findall(r'license-name[^>]*>([^<]+)<',t)
    aut=re.findall(r'/users/([^"]+)"',t)[:1]
    files=re.findall(r'href="(https://opengameart.org/sites/default/files/[^"]+)"[^>]*>([^<]*)<',t)
    print(s,lic,aut,[f[1] for f in files if not f[1].lower().endswith(('jpg','png'))][:6])
    p=[u for u in re.findall(r'(https://opengameart.org/sites/default/files/[^"\s]+\.(?:png|jpg|jpeg|PNG|JPG)(?:\?[^"\s]*)?)',t) if 'license' not in u.lower() and 'archives' not in u and 'logo' not in u.lower() and 'favicon' not in u][:1]
    if p:
        try: im=Image.open(io.BytesIO(get(html.unescape(p[0])))).convert('RGB');im.thumbnail((330,250));ims.append((s,im))
        except Exception as e: print('  ',e)
W=4;H=(len(ims)+W-1)//W
S=Image.new('RGB',(W*340,H*275),(30,30,30));d=ImageDraw.Draw(S)
for i,(s,im) in enumerate(ims): S.paste(im,(i%W*340+5,i//W*275+18));d.text((i%W*340+5,i//W*275+3),s,fill=(255,255,0))
S.save(sys.argv[1])
