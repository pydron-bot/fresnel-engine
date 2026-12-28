import sys; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov; c=ov.con(); print(c.execute("select extension_name,extension_version from duckdb_extensions() where loaded").fetchall())
