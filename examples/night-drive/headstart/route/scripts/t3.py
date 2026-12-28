import sys; sys.path.insert(0,'/tmp/claude-0/s/330879238384/scratchpad/night/route/scripts')
import ov,cog,glob,re,time
for k in ['StagedProducts/Elevation/1m/Projects/MO_SaintLouis_2017/TIFF/USGS_one_meter_x70y428_MO_SaintLouis_2017.tif']+[open(ov.R+'/raw/'+p+'.lst').readline().strip() for p in ('MO_SaintLouis_2017','MO_FEMANRCS_2020_D20','MO_FEMA_R7_South_B2_2017','MO_SE11County_B24','MO_Southwest_2021_D21')]+['StagedProducts/Elevation/13/TIFF/current/n39w091/USGS_13_n39w091.tif']:
    try:
        t=cog.Tif(k); T=t.ifd[0]; print(k.split('/')[-1],t.w,t.h,'tile',T.get(322),'comp',T[259],'pred',T.get(317),'x0',t.x0,t.y0,t.sx,len(t.ifd),t.nodata)
        a=time.time(); i=len(T.get(324) or T[273])//2; z=t.tile(i); print(z.shape,z.min(),z.max(),time.time()-a)
    except Exception as e: print(k,repr(e)[:200])
print(cog.ST)
