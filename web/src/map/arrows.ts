import { defaultContent, knowledgeOf } from '@nationbox/sim';
import type { Stance, WorldMap } from '@nationbox/sim';
import type { Snapshot } from '../protocol';
import { controllersOf, ownersOf } from './palette';

/** An offensive arrow: from the province an advance starts in to its objective (cell coordinates). */
export interface FrontArrow {
  warId: string;
  /** Index of the nation whose orders it shows. */
  nation: number;
  own: boolean;
  from: number;
  to: number;
  stance: Stance;
}

/** Enemy arrows are drawn only for nations the player knows at least this well. */
export const ENEMY_ARROW_KNOWLEDGE = 0.5;

/** Provinces held by `holder` next to `target` (land border or strait), longest border first. */
function adjacentHeld(
  map: WorldMap,
  control: readonly number[],
  holder: number,
  target: number,
): number[] {
  const p = map.provinces[target];
  if (!p) return [];
  const land = p.neighbours
    .filter((n) => control[n.id] === holder)
    .sort((a, b) => b.border - a.border)
    .map((n) => n.id);
  const sea = p.seaLinks.filter((s) => control[s] === holder);
  return [...land, ...sea];
}

/** The arrows to draw: the player's own orders, and enemy orders when the intel on them is good. */
export function frontArrows(map: WorldMap, snap: Snapshot): FrontArrow[] {
  const owner = ownersOf(snap, map.provinces.length);
  const control = controllersOf(snap, owner);
  const you = snap.view ? snap.nations.find((n) => n.id === snap.view?.nationId) : undefined;
  const out: FrontArrow[] = [];
  for (const war of snap.wars) {
    for (const side of ['attacker', 'defender'] as const) {
      const orders = war.orders[side];
      if (orders.objective === null) continue;
      const id = side === 'attacker' ? war.attacker : war.defender;
      const index = snap.nations.findIndex((n) => n.id === id);
      const nation = snap.nations[index];
      if (!nation) continue;
      const own = you?.id === id;
      if (you && !own && knowledgeOf(snap, you, nation, defaultContent) < ENEMY_ARROW_KNOWLEDGE)
        continue;
      const from = adjacentHeld(map, control, index, orders.objective)[0];
      if (from === undefined) continue;
      out.push({
        warId: war.id,
        nation: index,
        own,
        from,
        to: orders.objective,
        stance: orders.stance,
      });
    }
  }
  return out;
}

/** Provinces the player can start dragging an arrow from, and the war each aims into. */
export function dragSources(
  map: WorldMap,
  snap: Snapshot,
): { province: number; warId: string; targets: number[] }[] {
  const view = snap.view;
  if (!view) return [];
  const owner = ownersOf(snap, map.provinces.length);
  const control = controllersOf(snap, owner);
  const you = snap.nations.findIndex((n) => n.id === view.nationId);
  const byProvince = new Map<string, { province: number; warId: string; targets: number[] }>();
  for (const war of view.wars) {
    for (const target of war.objectives) {
      for (const from of adjacentHeld(map, control, you, target)) {
        const key = `${from}|${war.id}`;
        const entry = byProvince.get(key) ?? { province: from, warId: war.id, targets: [] };
        entry.targets.push(target);
        byProvince.set(key, entry);
      }
    }
  }
  return [...byProvince.values()];
}
