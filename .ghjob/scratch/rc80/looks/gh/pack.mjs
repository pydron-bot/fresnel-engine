import { readdirSync, readFileSync } from 'node:fs'; const [dir] = process.argv.slice(2);
for (const f of readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort()) { const b = readFileSync(`${dir}/${f}`).toString('base64'); console.log(`@@PIC ${f}`); for (let i = 0; i < b.length; i += 4000) console.log('@@B ' + b.slice(i, i + 4000)); }
