import { EntityEditor, MemoryProjectBackend, projectRef } from 'fresnel-engine/experimental';
import { studioTypes, fleetWorkshop } from '../../examples/studio/project/components';
import { workspaceStore } from '../../examples/studio/project/kinds';
import { sampleMission, packMission, readMission } from '../../examples/studio/mission/document';
import { ridge } from '../../examples/studio/mission/sample';
import { rallyHud } from '../../examples/studio/shell/hudSample';

export const teamStore = () => workspaceStore(new MemoryProjectBackend());
export async function revisions() {
  const base = await teamStore().create('Radio patrol');
  const fleet = new EntityEditor(base, studioTypes);
  let ids!: Awaited<ReturnType<typeof fleetWorkshop>>;
  await fleet.edit('Police fleet', async (edit) => {
    ids = await fleetWorkshop(edit, 'Street');
  });
  let mission = '',
    stage = '';
  await base.commit('Relay', async (d) => {
    const scene = ridge();
    stage = await d.add('scene', 'Ridge', scene);
    await d.add('hud', 'Dashboard', rallyHud());
    mission = await d.add('studio-mission', 'Relay', await packMission(d, sampleMission(stage, scene)));
    d.set({ entry: projectRef('studio-mission', mission) });
  });
  const ours = await teamStore().add(base.contents()),
    theirs = await teamStore().add(base.contents());
  for (const p of [ours, theirs]) {
    await new EntityEditor(p, studioTypes).edit('Refit', (edit) => {
      const patrol = edit.open(ids.police);
      if (p === ours) patrol.set(ids.patrol, 'paint.color', '#00cbaa');
      else patrol.set(ids.patrol, 'equipment.bar', 'amber');
    });
    const data = await readMission(p, mission);
    data.mission.reward = p === ours ? 400 : 550;
    if (p === ours) data.mission.goals[0].label = 'Check the radio';
    else data.mission.story![0].line = 'The tower needs a new signal.';
    await p.commit('Route', async (d) => d.write(mission, await packMission(d, data)));
  }
  return { base, ours, theirs, mission, stage, police: ids.police, street: ids.street, car: ids.base };
}
