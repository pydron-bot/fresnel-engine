// Run each printed .mts snippet against the package's actual export map, with no TS path aliases.
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readApi } from '../api/surface.mjs';

const cwd = mkdtempSync(resolve('.learning-'));
const read = (name) => JSON.parse(readFileSync(join('dist-demo/learn', name + '.json'), 'utf8'));
try {
  const { entries } = readApi();
  const index = read('index');
  const snippets = [];
  let checked = 0;
  for (const [entry, { supported }] of Object.entries(entries)) {
    const page = read(index.pages[entry]);
    const exports = await import(entry);
    for (const [name, kind] of Object.entries(supported)) {
      const item = page[name];
      if (!item?.example || !item.limit || item.standing !== 'supported')
        throw Error('Missing reference for ' + entry + '#' + name);
      if (kind !== 'type' && !(name in exports)) throw Error('Missing export ' + name + ' from ' + entry);
      checked++;
      if (item.example.mode !== 'snippet') continue;
      const id = checked + '-' + index.pages[entry] + '-' + name;
      writeFileSync(join(cwd, id + '.mts'), item.example.code);
      snippets.push(id);
    }
  }
  const config = {
    compilerOptions: { module: 'NodeNext', target: 'ES2022', skipLibCheck: true, strict: true, types: [] },
    include: ['*.mts'],
  };
  writeFileSync(join(cwd, 'tsconfig.json'), JSON.stringify(config));
  const run = (...args) => execFileSync(process.execPath, args, { cwd, stdio: 'inherit' });
  run(resolve('node_modules/typescript/bin/tsc'), '-p', '.');
  writeFileSync(
    join(cwd, 'check.mjs'),
    `
 const print=console.log;
 let output;
 console.log=value=>{output=value};
 for(const id of ${JSON.stringify(snippets)}){
    output=undefined;
    await import('./'+id+'.mjs');
    if(output===undefined||output===''||output==='NaN')throw Error('Empty example '+id);
 }
 print('Executed',${snippets.length},'typed examples.');
 `,
  );
  run('check.mjs');
  console.log('Checked', checked, 'supported entries.');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
