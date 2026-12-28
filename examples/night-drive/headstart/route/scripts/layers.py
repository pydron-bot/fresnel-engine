import sys,json,pickle,time,numpy as np; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov
c=ov.con(); F=json.load(open(ov.R+'/raw/files.json')); S=pickle.load(open(ov.R+'/raw/seg.pkl','rb'))
D=0.002; cells=set()
for k in (0,1):
    for i in pickle.load(open(ov.R+f'/raw/chain{k}.pkl','rb')):
        p=S[i]['p']
        for a,b in zip(p[:-1],p[1:]):
            n=int(np.abs(b-a).max()/0.001)+1
            for t in np.linspace(0,1,n+1):
                q=a+(b-a)*t
                if q[0]<-93.25: continue
                X,Y=int(np.floor(q[0]/D)),int(np.floor(q[1]/D))
                for dx in range(-3,4):
                    for dy in range(-3,4): cells.add((X+dx,Y+dy))
print('cells',len(cells))
c.execute("create table cell(x int,y int)"); c.executemany("insert into cell values(?,?)",list(cells)) if 0 else None
xs=np.array(sorted(cells)); c.execute("create or replace table cell as select unnest(?) x, unnest(?) y",[xs[:,0].tolist(),xs[:,1].tolist()])
SEL={
 'transportation/type=segment':"id,subtype,class,subclass,names.primary as name,list_transform(connectors,lambda k:k.connector_id) con,routes,speed_limits,road_surface,road_flags,rail_flags,level_rules,destinations,list_transform(sources,lambda s:[s.record_id,s.property,s.between[1]::varchar,s.between[2]::varchar]) src",
 'base/type=water':"id,subtype,class,names.primary as name,is_intermittent,sources[1].dataset ds,sources[1].license lic",
 'base/type=land':"id,subtype,class,names.primary as name,elevation,sources[1].dataset ds,sources[1].license lic",
 'base/type=land_use':"id,subtype,class,names.primary as name,sources[1].dataset ds,sources[1].license lic",
 'base/type=land_cover':"id,subtype,sources[1].dataset ds,sources[1].license lic,cartography.min_zoom zmin,cartography.max_zoom zmax",
 'base/type=infrastructure':"id,subtype,class,height,names.primary as name,source_tags,sources[1].dataset ds,sources[1].license lic,sources[1].record_id rec",
 'places/type=place':"*exclude(geometry,bbox)",
 'buildings/type=building':"id,subtype,class,height,num_floors,roof_shape,names.primary as name,sources[1].dataset ds,sources[1].license lic",
}
for t,sel in SEL.items():
    if len(sys.argv)>1 and sys.argv[1] not in t: continue
    t0=time.time(); o=f"{ov.R}/raw/{t.split('=')[1]}.parquet"
    big='land_cover' in t or t.endswith('land_use') or t.endswith('=land') or t.endswith('=water')
    # small things: any corner cell of their box; big things: box overlaps a cell
    w=("exists(select 1 from cell where x between floor(bbox.xmin/%g) and floor(bbox.xmax/%g) and y between floor(bbox.ymin/%g) and floor(bbox.ymax/%g))"%(D,D,D,D))
    q=f"""copy (with t as (select {sel}, geometry::blob wkb, bbox.xmin x0,bbox.ymin y0,bbox.xmax x1,bbox.ymax y1 from read_parquet({F[t]!r}) where bbox.xmin<=-90.15 and bbox.xmax>=-93.26 and bbox.ymin<=38.70 and bbox.ymax>=37.15)
     select t.* from t where exists(select 1 from cell where x between floor(x0/{D}) and floor(x1/{D}) and y between floor(y0/{D}) and floor(y1/{D}))) to '{o}' (format parquet,compression zstd)"""
    try:
        c.execute(q); print(t,c.execute(f"select count(*) from '{o}'").fetchone(),round(time.time()-t0,1),flush=True)
    except Exception as e: print(t,'ERR',str(e)[:600],flush=True)
