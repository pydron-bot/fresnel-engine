import duckdb,json,glob,re,urllib.request
R='/tmp/claude-0/s/330879238384/scratchpad/night/route'; S='/tmp/claude-0/s/330879238384/scratchpad/night/signs'
c=duckdb.connect(config={'extension_directory':S+'/ext'}); c.execute('load httpfs')
c.execute("set http_proxy='http://127.0.0.1:43947'; set ca_cert_file='/root/.ccr/ca-bundle.crt'; set enable_server_cert_verification=true; set threads=2; set memory_limit='900MB'; set s3_region='us-west-2'")
F=json.load(open(R+'/raw/files.json')); bb="bbox.xmin<-90.15 and bbox.xmax>-93.36 and bbox.ymin<38.70 and bbox.ymax>37.10"
c.execute(f"copy (select names.primary as name, subtype, class, hex(st_aswkb(geometry)) g from read_parquet({F['base/type=water']!r}) where {bb} and names.primary is not null and subtype in ('river','stream')) to '{S}/data/water.json' (format json)")
B='https://overturemaps-us-west-2.s3.amazonaws.com/'
x=urllib.request.urlopen(B+'?list-type=2&prefix=release/2026-12-16.0/theme=divisions/type=division_area/').read().decode()
k=[B+a for a in re.findall('<Key>([^<]*parquet)</Key>',x)]
c.execute(f"copy (select names.primary as name, subtype, class, hex(st_aswkb(geometry)) g from read_parquet({k!r}) where {bb} and country='US' and region='US-MO' and subtype in ('county','locality')) to '{S}/data/div.json' (format json)")
