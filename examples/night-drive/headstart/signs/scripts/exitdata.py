import json,re
ch=json.load(open('data/chains.json')); OFF=74.7
# exit numbers. s = number read in a search result (exit site / route wiki / road guide snippet); k = from general knowledge and agrees with the computed milepost
S={72,80,84,88,96,100,107,113,118,130,135,156,159,161,163,179,251,253,256,257,261,269,'274A','290A','290C'}
W={ # computed-position order westbound: approx mile -> number,name
}
nums=[75,77,'80A-B','82A','82B',84,88,96,100,107,113,118,123,127,129,130,135,140,145,150,153,156,159,161,163,169,172,176,179,184,185,186,189,195,203,208,210,214,218,225,226,230,239,240,242,247,251,253,257,261,264,265,266,269,272,'274A',275,276,'277B',278,279,280,283,'284B',285,286,287,288,289,'290A']
TOWNS_BRAND={'Six Flags':'amusement park brand','SSM Health Saint Clare Hospital':'company','Enterprise Center':'company','Lumiere Place Boulevard':'casino name in a street','Webster University':'institution','Magic House':'attraction','MetroLink':'transit brand','Sculpture Park':'attraction','Nature Center':'attraction','Missouri Botanical Garden':'institution','Botanical Garden':'institution','Union Station':'attraction','Laclede\'s Landing Boulevard':None}
out=[]
def n2(n): return float(re.match(r'\d+',str(n))[0])
for k,v in ch.items():
    if v['len']<3e5: continue
    d=k[0]
    for m,at,q,lab,nm in v['ex']:
        mp=((v['len']-m) if d=='W' else m)/1609.344+OFF
        dest=[a for a,t in lab if t in('unknown',)]; ref=[a for a,t in lab if t=='route_ref' and not a.startswith('I 44 East') and not a.startswith('I 44 West')]; st=[a for a,t in lab if t=='street']
        toward=[a for a,t in lab if t=='toward_route_ref']
        thru='Rolla Springfield Tulsa'.split() if d=='W' else ['Rolla','Saint Louis']
        has=any(a.startswith('I 44 E') or a.startswith('I 44 W') for a,t in lab)
        dd=[a for a in dest if not(has and a in thru and len(dest)>1)] if has else dest
        kind='rest' if 'Rest Area' in dest else 'trucks' if 'Truck Parking' in dest else 'exit'
        num=None;ok=None
        if kind=='exit' and mp<290.5:
            c=sorted(nums,key=lambda n:abs(n2(n)+.15-mp)); num=c[0]
            if abs(n2(num)-mp)>1.35: num=None
        if num: ok='number confirmed by search' if (num in S or (isinstance(num,str) and int(re.match(r'\d+',num)[0]) in S)) else 'number from general knowledge, fits milepost %.1f'%mp
        out.append(dict(dir=d,mile=round(mp,2),exit=num,kind=kind,routes=ref,to=toward,places=[p.replace('Saint ','St. ') if p!='Saint Louis' else 'St. Louis' for p in dd],streets=st,number=ok,text='sign text as mapped in OpenStreetMap',avoid=[p for p in dest if TOWNS_BRAND.get(p)]))
json.dump(out,open('data/exits.json','w'),indent=0)
for e in out:
    if e['dir']=='W': print(e['mile'],e['exit'],e['kind'],'/'.join(e['routes']),'|',', '.join(e['places']),'|',', '.join(e['streets']),'|',(e['number'] or '')[:22],e['avoid'])
