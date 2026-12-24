import json,sys
p=json.load(open(sys.argv[1])); N={n['id']:n for n in p['nodes']}; par={}
for n in p['nodes']:
    for c in n.get('children',[]): par[c]=n['id']
def nm(i):
    f=N[i]['callFrame']; return (f['functionName'] or '(anon)')+':'+f['url'].split('/')[-1][:18]+':'+str(f['lineNumber'])
t=p['startTime']; tasks=[]; cur=None
for s,d in zip(p['samples'],p['timeDeltas']):
    t+=d
    f=N[s]['callFrame']['functionName']
    if f in('(idle)','(program)') and d<0: pass
    if f=='(idle)' or f=='(root)':
        cur=None; continue
    if cur is None: cur=[t,t,[]]; tasks.append(cur)
    cur[1]=t; cur[2].append((s,d))
tasks.sort(key=lambda x:x[0]-x[1])
for a,b,sm in tasks[:int(sys.argv[2]) if len(sys.argv)>2 else 10]:
    print('\n== task %.0f ms at %.1f s'%((b-a)/1000,(a-p['startTime'])/1e6))
    inc={}
    for s,d in sm:
        i=s; seen=set(); 
        while i is not None:
            k=nm(i)
            if k not in seen: seen.add(k); inc[k]=inc.get(k,0)+d
            i=par.get(i)
    for k,v in sorted(inc.items(),key=lambda x:-x[1])[:int(sys.argv[3]) if len(sys.argv)>3 else 34]: print('  %7.0f %s'%(v/1000,k))
