import sys,json,re,urllib.request,time; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov; c=ov.con()
W,S,E,N=-93.35,37.10,-90.15,38.70
out={}
for t in ['transportation/type=segment','transportation/type=connector','base/type=water','base/type=land','base/type=land_use','base/type=land_cover','base/type=infrastructure','places/type=place','divisions/type=division','buildings/type=building']:
    t0=time.time()
    x=urllib.request.urlopen(ov.B+'?list-type=2&prefix=release/2026-12-16.0/theme='+t+'/').read().decode()
    keys=[k for k in re.findall('<Key>([^<]*parquet)</Key>',x)]
    q=f"""with m as (select file_name f,row_group_id g,path_in_schema p,
      try_cast(stats_min_value as double) lo,try_cast(stats_max_value as double) hi,row_group_num_rows n, row_group_compressed_bytes b
      from parquet_metadata({[ov.B+k for k in keys]!r}) where path_in_schema like 'bbox, %min')
     select f,g,max(n),max(b),max(lo) filter(p='bbox, xmin'),max(hi) filter(p='bbox, xmin'),max(lo) filter(p='bbox, ymin'),max(hi) filter(p='bbox, ymin') from m group by f,g"""
    r=c.execute(q).fetchall()
    ok=[z for z in r if z[4] is not None and z[4]<=E and z[5]>=W and z[6]<=N and z[7]>=S]
    fs=sorted({z[0] for z in ok})
    out[t]=fs
    print(t,len(keys),'rowgroups',len(r),'hit',len(ok),'rows',sum(z[2] for z in ok),'files',len(fs),round(time.time()-t0,1),flush=True)
    json.dump(out,open(ov.R+'/raw/files.json','w'))
