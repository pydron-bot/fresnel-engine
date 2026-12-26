p='src/webgpu/game/gamePipeline.ts'; s=open(p).read()
a="if (!opts.pace || this.alone) {\n"; assert a in s
s=s.replace(a,"{\n          if (opts.pace) await yieldNow();\n",1); open(p,'w').write(s)
p='src/webgpu/core/holdCanvas.ts'; s=open(p).read()
s=s.replace("  let spare: Texture | null = null;\n  context.getCurrentTexture = () => (spare ??= device.createTexture({","  const kept = spares.get(device), of = `${canvas.width}x${canvas.height} ${config.format}`;\n  if (kept && kept.of !== of) kept.t.destroy();\n  let spare: Texture | null = kept?.of === of ? kept.t : null;\n  context.getCurrentTexture = () => (spare ??= device.createTexture({",1)
b="    // After the work that uses it, which has been submitted by now.\n    spare?.destroy();\n"; assert b in s
s=s.replace(b,"    if (spare) spares.set(device, { of, t: spare });\n")
s=s.replace("const RENDER_ATTACHMENT","const spares = new WeakMap<object, { of: string; t: Texture }>();\nconst RENDER_ATTACHMENT",1); open(p,'w').write(s)
