import { build } from 'esbuild';
import { playerBuild } from './studio-player.mjs';

// Both the dedicated editor and the Studio site publish the same standalone engine.
export function townPlayer() {
  const id = 'virtual:studio-town';
  return {
    name: 'studio-town-player',
    resolveId(name) {
      if (name === id) return '\0' + id;
    },
    async load(name) {
      if (name !== '\0' + id) return;
      const result = await build({
        ...playerBuild(),
        entryPoints: ['tools/editor/townPlayer.ts'],
        metafile: true,
      });
      for (const file of Object.keys(result.metafile.inputs)) this.addWatchFile(file);
      return 'export default ' + JSON.stringify(result.outputFiles[0].text);
    },
  };
}
