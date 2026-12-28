import pymupdf,sys,collections
d=pymupdf.open('dl/mutcd-text/downloads/mutcd11theditionr1hl.pdf')
for pn in (354,360,508):
    p=d[pn-1]; dr=p.get_drawings(); print(pn,len(dr),collections.Counter((x['type'],str([round(c,2) for c in (x['fill'] or [])])) for x in dr).most_common(8))
    for x in [q for q in dr if q['fill'] and min(q['fill'])>.95][:12]: print(len(x['items']),[round(v,1) for v in x['rect']],x['items'][0][0], collections.Counter(i[0] for i in x['items']))
