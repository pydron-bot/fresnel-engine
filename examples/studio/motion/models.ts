import { projectRef } from '../../../src/experimental/projectManifest';
import type { ProjectContents, GameProject } from '../../../src/experimental/projectStore';
import {
  buildModel,
  checkModelSetup,
  firstImport,
  MemoryBuildCache,
  modelSetupKind,
  planReimport,
  type ModelSetup,
} from '../../../src/experimental/imports';
import { hashText } from '../../../src/experimental/canonicalJson';
import { sha256Hex } from '../../../src/experimental/worldAssets';

export interface SetupFile {
  id: string;
  hash: string;
  setup: ModelSetup;
}

/** `problem` hears what is wrong with one and the others are still used. Without it the first problem ends the call. */
export async function setups(source: ProjectContents, problem?: (message: string) => void) {
  const bySource = new Map<string, SetupFile>();
  for (const [id, doc] of Object.entries(source.manifest.documents)) {
    if (doc.kind !== modelSetupKind.kind) continue;
    try {
      const text = await source.text(id);
      if ((await hashText(text)) !== doc.hash) throw Error('The setup changed. Open it again.');
      const setup: ModelSetup = JSON.parse(text);
      checkModelSetup(setup);
      if (bySource.has(setup.source)) throw Error('Two setups use “' + setup.file + '”. Keep one setup per model.');
      bySource.set(setup.source, { id, hash: doc.hash, setup });
    } catch (e) {
      if (!problem) throw e;
      problem(doc.name + ' · ' + (e as Error).message);
    }
  }
  return bySource;
}

export async function prepareModel(bytes: ArrayBuffer, file?: SetupFile) {
  if (!file) return bytes;
  return (await buildModel(bytes, file.setup, { cache: new MemoryBuildCache() })).glb;
}

/** A review pins its source and its settings. Never apply choices to different input. */
export async function reviewModel(project: GameProject, id: string, file: string, bytes: ArrayBuffer) {
  await project.refresh();
  const source = project.contents(),
    asset = source.manifest.assets[id];
  const ref = projectRef('model', id);
  const existing = (await setups(source)).get(ref);
  const old = asset ? await source.asset(id) : undefined;
  if (old && (await sha256Hex(old)) !== asset.hash)
    throw Error('Check the original model. The saved bytes have changed.');
  const before = existing?.setup ?? (old ? firstImport(old, ref, asset.name) : undefined);
  const same = (await sha256Hex(bytes)) === asset?.hash;
  const review = (answers: Record<string, string | null>) => {
    const plan = before ? planReimport(before, bytes, { file, answers }) : undefined;
    const setup = plan?.setup ?? firstImport(bytes, ref, file);
    return { plan, setup };
  };
  return {
    old,
    before,
    same,
    review,
    async apply(answers: Record<string, string | null>) {
      const { plan, setup } = review(answers);
      if (plan?.questions.length) throw Error('Choose a destination for each remaining part.');
      if (same && plan?.same) return;
      await project.refresh();
      const now = (await setups(project.contents())).get(ref);
      const stale = () => Error('This model changed during review. Open it again before replacing it.');
      if (now?.id !== existing?.id || now?.hash !== existing?.hash) throw stale();
      await project.commit('Replace ' + (asset?.name ?? file), async (d) => {
        if (
          d.manifest.assets[id]?.hash !== asset?.hash ||
          (existing && d.manifest.documents[existing.id]?.hash !== existing.hash)
        )
          throw stale();
        if (!same) await d.replaceAsset(id, bytes, 'glb');
        if (existing) await d.write(existing.id, setup);
        else
          await d.add(
            modelSetupKind.kind,
            ((asset?.name ?? file).replace(/\.glb$/i, '').slice(0, 90) || 'Model') + ' setup',
            setup,
          );
      });
    },
  };
}
