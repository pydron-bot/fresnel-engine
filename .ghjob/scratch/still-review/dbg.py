f='src/webgpu/core/buildPieces.ts'
s=open(f).read()
a="    const a = ours.split('\\n'), b = three.split('\\n'), at"
assert a in s
s=s.replace(a,"""    { const o = (r as any).object, x = ours.split('\\n'), y = three.split('\\n'); let n = 0;
      console.log(`[RV] ${o?.type} ${o?.name} ctx ${(r as any).context?.id} mrt ${!!(r as any).context?.mrt} frag ${Object.keys(material as any).filter((k) => (material as any)[k]?.isNode).join()} lines ${x.length} ${y.length}`);
      x.forEach((l, i) => { if (l !== y[i] && n++ < 40) console.log(`[RV] ${i}: ${l.trim().slice(0, 200)} ||| ${y[i]?.trim().slice(0, 200)}`); }); console.log(`[RV] ${n} lines differ`);
      const w2 = whole(), z = w2.split('\\n'); console.log(`[RV] again: ${z.filter((l, i) => l !== y[i]).length} differ from three, ${z.filter((l, i) => l !== x[i]).length} from ours`);
      const Z = globalThis as any; if (!Z.__rvdump) { Z.__rvdump = 1; x.slice(0, 80).forEach((l, i) => console.log(`[RVo] ${i} ${l.slice(0, 180)}`)); } }
"""+a)
open(f,'w').write(s)
