import json,collections
rows=[json.loads(l) for l in open('data/motorway.json')]
print(rows[0].keys()); 
f=lambda x: json.loads(x) if isinstance(x,str) else x
cs=collections.Counter(r['subclass'] for r in rows); print(cs)
n=0
for r in rows:
    d=f(r['d'])
    if d:
        n+=1
        if n<6: print(r['name'],r['subclass'],json.dumps(d)[:600]); 
print(json.dumps(f(rows[5]['fl'])), json.dumps(f(rows[5]['r']))[:500], json.dumps(f(rows[5]['sp']))[:300], json.dumps(f(rows[5]['cn']))[:300])
k=collections.Counter()
for r in rows:
    for d in f(r['d']) or []:
        for q,v in d.items():
            k[q,type(v).__name__]+=1
        for l in d.get('labels') or []: k['L',l.get('type')]+=1
print(k)
sp=collections.Counter()
for r in rows:
    rt=f(r['r']) or []
    if any(x.get('ref')=='44' for x in rt):
        for s in f(r['sp']) or []: sp[json.dumps(s.get('max_speed')),json.dumps(s.get('min_speed')),json.dumps(s.get('when'))[:90]]+=1
print(sp)
