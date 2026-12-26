# three alone: nothing is cut, each build of three's own is held against its next one; and which builds read the shadow's place before it is set.
s=open('src/webgpu/core/buildPieces.ts').read()
a="      const { more } = pieces;\n"
assert s.count(a)==1
s=s.replace(a,"""      {
        const fresh = !useAsync && this.get(r).nodeBuilderState === undefined && !this.nodeBuilderCache.has(this.getForRenderCacheKey(r));
        const state = original.call(this, r, useAsync);
        if (fresh) {
          const code = (state as { fragmentShader: string }).fragmentShader;
          const set = code.indexOf('shadowPositionWorld = '), read = code.indexOf('( shadowPositionWorld +');
          if (read >= 0 && !(r.material as { lights?: boolean }).lights) console.log(`[USED] ${r.material.name || r.material.type} ${set >= 0 && set < read ? 'set first' : 'READ BEFORE IT IS SET'} ${code.length}`);
          check?.(r, state, false);
        }
        if (fresh || !useAsync) return state;
      }
""".replace('\\\\\\\\','\\\\')+a)
open('src/webgpu/core/buildPieces.ts','w').write(s)
