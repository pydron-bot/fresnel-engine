import pymupdf,json
d=pymupdf.open('dl/mutcd-text/downloads/mutcd11theditionr1hl.pdf'); out=[]
for pn in range(85,620):
    p=d[pn-1]
    for x in p.get_drawings():
        f=x['fill']
        if not f or len(x['items'])>60: continue
        r=x['rect']; h=r.height; w=r.width
        if not(3.5<h<90 and w<90): continue
        k='w' if min(f)>.95 else 'b' if max(f)<.2 else None
        if not k: continue
        it=[]
        for i in x['items']:
            if i[0]=='re': q=i[1]; it.append(['re',q.x0,q.y0,q.x1,q.y1])
            elif i[0]=='qu': q=i[1]; it.append(['qu']+[c for a in (q.ul,q.ur,q.lr,q.ll) for c in (a.x,a.y)])
            else: it.append([i[0]]+[c for a in i[1:] for c in (a.x,a.y)])
        out.append([pn,k,round(r.x0,3),round(r.y0,3),round(r.x1,3),round(r.y1,3),[[i[0]]+[round(v,3) for v in i[1:]] for i in it]])
json.dump(out,open('data/pdfpaths.json','w')); print(len(out))
