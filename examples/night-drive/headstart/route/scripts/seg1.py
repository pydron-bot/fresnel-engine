import sys,json,time; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov; c=ov.con(); F=json.load(open(ov.R+'/raw/files.json'))
fs=F['transportation/type=segment']
for r in c.execute(f"describe select * from read_parquet({fs!r})").fetchall(): print(r[0],r[1][:700])
t=time.time()
c.execute(f"""copy (select * exclude(geometry), geometry::blob as wkb from read_parquet({fs!r}) where subtype='road' and class in ('motorway','trunk') and bbox.xmin<=-90.15 and bbox.xmax>=-93.35 and bbox.ymin<=38.70 and bbox.ymax>=37.10) to '{ov.R}/raw/motorway.parquet' (format parquet,compression zstd)""")
print(time.time()-t)
print(c.execute(f"select class,subclass,count(*) from '{ov.R}/raw/motorway.parquet' group by all").fetchall())
print(c.execute(f"select r.ref,r.network,count(*) from (select unnest(routes) r from '{ov.R}/raw/motorway.parquet') group by all order by 3 desc limit 20").fetchall())
