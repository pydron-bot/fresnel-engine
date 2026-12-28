import json,struct,sys
b=open(sys.argv[1],'rb').read()
n=struct.unpack('<I',b[12:16])[0];j=json.loads(b[20:20+n]);acc=j['accessors']
def tris(m): return sum((acc[p['indices']] if 'indices' in p else acc[p['attributes']['POSITION']])['count']//3 for p in j['meshes'][m]['primitives'])
def sub(i): 
    nd=j['nodes'][i];return (tris(nd['mesh']) if 'mesh' in nd else 0)+sum(sub(c) for c in nd.get('children',[]))
print(len(b),'bytes',j.get('extensionsUsed'),'nodes',len(j['nodes']),'mats',len(j.get('materials',[])),'img',len(j.get('images',[])),'total tris',sum(sub(r) for r in j['scenes'][0]['nodes']))
def show(i,d):
    nd=j['nodes'][i];
    if d<int(sys.argv[2]) : print('  '*d,nd.get('name'),sub(i))
    for c in nd.get('children',[]): show(c,d+1)
for r in j['scenes'][0]['nodes']: show(r,0)
print([m.get('name') for m in j.get('materials',[])])
