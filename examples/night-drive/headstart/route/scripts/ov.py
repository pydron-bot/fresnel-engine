import duckdb,glob,sys
R='/tmp/claude-0/s/330879238384/scratchpad/night/route'
def con():
    c=duckdb.connect(config={'extension_directory':R+'/ext'})
    f=glob.glob(R+'/venv/lib/python3*/site-packages/**/httpfs.duckdb_extension*',recursive=True)
    for x in f:
        c.execute(f"install '{x}'"); break
    c.execute("load httpfs")
    c.execute("set http_proxy='http://127.0.0.1:43947'; set ca_cert_file='/root/.ccr/ca-bundle.crt'; set enable_server_cert_verification=true; set threads=4; set memory_limit='1500MB'; set s3_region='us-west-2'; set enable_object_cache=true; set preserve_insertion_order=false")
    return c
B='https://overturemaps-us-west-2.s3.amazonaws.com/'
