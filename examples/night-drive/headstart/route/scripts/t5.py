import sys,json; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov; c=ov.con(); q=lambda s:[print(r) for r in c.execute(s).fetchall()]
f=lambda n:f"'{ov.R}/raw/{n}.parquet'"
print('INFRA',c.execute(f"select class,count(*) n from {f('infrastructure')} group by all order by n desc").fetchall())
q(f"select id,source_tags,x0,y0 from {f('infrastructure')} where class ilike '%mile%' or class ilike '%guide%' limit 8")
for n in ('water','land','land_use','land_cover','building','segment'):
    print(n.upper(),c.execute(f"select subtype,class,count(*) n from {f(n)} group by all order by n desc limit 45".replace(',class','' if n=='land_cover' else ',class')).fetchall())
for n in ('water','land','land_use','land_cover','building','infrastructure'): print(n,c.execute(f"select ds,lic,count(*) from {f(n)} group by all").fetchall())
print('heights',c.execute(f"select count(*),count(height),count(num_floors),count(roof_shape),count(name) from {f('building')}").fetchall())
q(f"describe select * from {f('place')}")
q(f"select sources[1].dataset,sources[1].license,count(*) from {f('place')} group by all")
