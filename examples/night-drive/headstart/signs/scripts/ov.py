import duckdb,json,glob,sys
R='/tmp/claude-0/s/330879238384/scratchpad/night/route'; S='/tmp/claude-0/s/330879238384/scratchpad/night/signs'
c=duckdb.connect(config={'extension_directory':S+'/ext'})
c.execute("install '%s'"%glob.glob(R+'/venv/lib/python3*/site-packages/**/httpfs.duckdb_extension*',recursive=True)[0]); c.execute('load httpfs')
c.execute("set http_proxy='http://127.0.0.1:43947'; set ca_cert_file='/root/.ccr/ca-bundle.crt'; set enable_server_cert_verification=true; set threads=2; set memory_limit='900MB'; set s3_region='us-west-2'")
fs=json.load(open(R+'/raw/files.json'))['transportation/type=segment']
q=f"""select id, names.primary as name, subclass, class, to_json(routes) r, to_json(destinations) d, to_json(road_flags) fl, to_json(connectors) cn, to_json(speed_limits) sp, bbox.xmin x0,bbox.xmax x1,bbox.ymin y0,bbox.ymax y1, version, hex(st_aswkb(geometry)) g
from read_parquet({fs!r}) where bbox.xmin<-90.15 and bbox.xmax>-93.35 and bbox.ymin<38.70 and bbox.ymax>37.10 and class='motorway'"""
c.execute(f"copy ({q}) to '{S}/data/motorway2.json' (format json)")
print(c.execute(f"select count(*), count(*) filter(d is not null) from read_json('{S}/data/motorway2.json')").fetchall())
