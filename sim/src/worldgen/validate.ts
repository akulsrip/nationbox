import { labelComponents } from './grid';
import type { WorldgenParams } from './params';
import type { WorldMap } from './types';

/** Automated checks that reject broken worlds (brief: validation). Returns problems found. */
export function validateWorld(map: WorldMap, landRatio: number, p: WorldgenParams): string[] {
  const problems: string[] = [];
  const { width, height, cellProvince, provinces } = map;
  const land = cellProvince.filter((c) => c >= 0).length;
  const ratio = land / cellProvince.length;
  if (Math.abs(ratio - landRatio) > p.validation.landRatioTolerance) {
    problems.push(`land ratio ${ratio.toFixed(2)} too far from ${landRatio}`);
  }
  if (provinces.length < map.meta.requestedProvinces * p.validation.minProvinceShare) {
    problems.push(
      `only ${provinces.length} provinces for ${map.meta.requestedProvinces} requested`,
    );
  }
  // Every province is a real region, reachable, populated, and one connected piece.
  for (const pr of provinces) {
    if (pr.cells < p.provinces.minCells)
      problems.push(`province ${pr.id} has only ${pr.cells} cells`);
    if (pr.neighbours.length === 0 && pr.seaLinks.length === 0) {
      problems.push(`province ${pr.id} is isolated (no land or sea neighbours)`);
    }
    if (!(pr.population > 0)) problems.push(`province ${pr.id} has no population`);
  }
  // Connectivity of each province's own cells.
  const byProvince = new Map<number, boolean[]>();
  for (const pr of provinces)
    byProvince.set(pr.id, new Array<boolean>(cellProvince.length).fill(false));
  cellProvince.forEach((id, i) => {
    if (id >= 0) (byProvince.get(id) as boolean[])[i] = true;
  });
  for (const pr of provinces) {
    const c = labelComponents(byProvince.get(pr.id) as boolean[], { width, height });
    if (c.count !== 1) problems.push(`province ${pr.id} is split into ${c.count} pieces`);
  }
  // The land/sea graph must not leave most provinces cut off from each other.
  const seen = new Set<number>([0]);
  const queue = [0];
  while (queue.length > 0 && provinces.length > 0) {
    const cur = provinces[queue.pop() as number];
    if (!cur) break;
    for (const next of [...cur.neighbours.map((n) => n.id), ...cur.seaLinks]) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  if (provinces.length > 0 && seen.size < provinces.length * 0.5) {
    problems.push(
      `province graph is fragmented: ${seen.size} of ${provinces.length} reachable from province 0`,
    );
  }
  return problems;
}
