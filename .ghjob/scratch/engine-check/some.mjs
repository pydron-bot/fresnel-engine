// node some.mjs name=path ... : builds only these pages of the demo site into dist-demo.
import { build, loadConfigFromFile } from 'vite';
const { config } = await loadConfigFromFile({ command: 'build', mode: 'production' }, process.cwd() + '/vite.config.ts');
config.build.rollupOptions.input = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')).map(([n, p]) => [n, process.cwd() + '/' + p]));
config.logLevel = 'warn';
await build({ ...config, configFile: false });
