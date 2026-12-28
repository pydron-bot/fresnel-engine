import sys,json; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov; c=ov.con()
P=f"'{ov.R}/raw/motorway.parquet'"
I="(list_contains(list_transform(routes,lambda r: coalesce(r.network,'')||coalesce(r.ref,'')),'US:I44'))"
q=lambda s:[print(r) for r in c.execute(s).fetchall()]
print('counts'); q(f"select class,subclass,count(*),count(speed_limits),count(road_surface),count(road_flags),count(level_rules),count(width_rules),count(destinations),count(names.primary) from {P} where {I} group by all")
q(f"select list_transform(routes,lambda r: r.network||':'||coalesce(r.ref,'')||'/'||coalesce(r.name,'')||'/'||coalesce(r.between::varchar,'')) from {P} where {I} limit 3")
q(f"select names.primary,count(*) from {P} where {I} group by all")
q(f"select speed_limits[1].max_speed,count(*) from {P} where {I} group by all")
q(f"select road_surface,count(*) from {P} where {I} group by all")
q(f"select f.values,count(*) from (select unnest(road_flags) f from {P} where {I}) group by all")
q(f"select s.dataset,s.license,s.property,count(*) from (select unnest(sources) s from {P}) group by all")
q(f"select id,destinations from {P} where {I} and destinations is not null limit 6")
q(f"select id,sources,access_restrictions from {P} where {I} limit 1")
