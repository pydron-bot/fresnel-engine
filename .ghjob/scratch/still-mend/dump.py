s=open('src/webgpu/core/buildPieces.ts').read()
a="    const a = ours.split('\\n'), b = three.split('\\n'), at"
assert s.count(a)==1
s=s.replace(a,"    for (const [w, c] of [['OURS', written], ['THREE', again]] as const) c.forEach((stage, i) => stage.split('\\n').forEach((line, n) => console.log(`[DUMP] ${w} ${i} ${n} |${line}`)));\n"+a)
open('src/webgpu/core/buildPieces.ts','w').write(s)
