import sys; sys.path.insert(0, __file__.rsplit('/', 1)[0])
import body; from geo import *
M=Mesh(); body.exterior(M); body.greenhouse(M)
print({k:len(v) for k,v in body.LL['reg'].items()}); print({k:len(v) for k,v in body.GG['reg'].items()})
