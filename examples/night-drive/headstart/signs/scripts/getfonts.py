import json,urllib.request,tarfile,io
u=lambda x:urllib.request.urlopen(x,timeout=40).read()
for p in ['alfa-slab-one','lobster','bangers','oswald','rye','bungee','fredoka','yellowtail','ultra','caveat-brush','titan-one','playfair-display','monoton']:
    d=json.loads(u('https://registry.npmjs.org/@fontsource/'+p)); v=d['dist-tags']['latest']; t=tarfile.open(fileobj=io.BytesIO(u(d['versions'][v]['dist']['tarball'])))
    ns=t.getnames(); w='700' if any('latin-700-normal.woff2' in n for n in ns) else '400'
    n=[n for n in ns if n.endswith(f'/{p}-latin-{w}-normal.woff2')][0]; b=t.extractfile(n).read(); open(f'fonts/ads/{p}.woff2','wb').write(b)
    lic=[n for n in ns if n.lower().endswith('license')][0]; L=t.extractfile(lic).read().decode(); open(f'fonts/ads/{p}.LICENSE.txt','w').write(L)
    print(p,v,d['versions'][v].get('license'),len(b),L.strip().split('\n')[0][:110])
