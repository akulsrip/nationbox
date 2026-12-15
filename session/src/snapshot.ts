import {
  BRANCH_IDS,
  cannotDeclare,
  casusBelliAgainst,
  dealMaxTension,
  declarationCost,
  defaultContent,
  nextTech,
  objectiveCandidates,
  outlines,
  annexCost,
  cannotAnnexByWar,
  enemyOf,
  peaceAcceptable,
  smoothChain,
  techCost,
  traceChains,
  warScore,
  warsOf,
} from '@nationbox/sim';
import type { Content, GameState, Nation } from '@nationbox/sim';
import type { MapGeometry, PlayerView, Snapshot } from './protocol';

export function snapshotOf(s: GameState, view: PlayerView | null = null): Snapshot {
  const { map, ...rest } = s;
  void map;
  return { ...rest, view };
}

/** What the player's nation can do right now (costs, refusals, valid targets). */
export function playerView(
  s: GameState,
  nationId: string,
  content: Content = defaultContent,
): PlayerView | null {
  const nation = s.nations.find((n) => n.id === nationId);
  if (!nation) return null;
  const neighbours: PlayerView['neighbours'] = [];
  for (const rel of s.relations) {
    if (rel.a !== nationId && rel.b !== nationId) continue;
    const other = s.nations.find((n) => n.id === (rel.a === nationId ? rel.b : rel.a));
    if (!other) continue;
    neighbours.push({
      id: other.id,
      cannotDeclare: cannotDeclare(s, nation, other, content),
      declareCost: declarationCost(s, nation, other, content),
      casusBelli: casusBelliAgainst(s, nation, other, content),
      dealMaxTension: dealMaxTension(nation, other, content, rel.grudge),
    });
  }
  return {
    nationId,
    neighbours,
    wars: warsOf(s, nationId).map((w) => ({
      id: w.id,
      score: warScore(s, w, nationId),
      peaceAcceptable: peaceAcceptable(s, w, nationId, content),
      objectives: objectiveCandidates(s, w, nationId, content),
      annex: {
        cost: annexCost(
          nation,
          s.nations.find((n) => n.id === enemyOf(w, nationId)) as Nation,
          content,
        ),
        why: cannotAnnexByWar(s, w, nationId, content),
      },
    })),
    puppets: s.nations
      .filter((n) => n.overlord === nationId && !n.defunct)
      .map((n) => ({ id: n.id, cost: annexCost(nation, n, content) })),
    research: BRANCH_IDS.map((branch) => {
      const tech = nextTech(nation, branch, content);
      return {
        branch,
        next: tech?.label ?? null,
        cost: tech ? techCost(s, nation, tech, content) : 0,
        progress: nation.research.progress[branch],
      };
    }),
  };
}

export function geometryOf(s: GameState): MapGeometry {
  const chains = traceChains(s.map);
  return {
    provinceLoops: s.map.provinces.map((p) => outlines(p.id, chains).map((l) => l.pts)),
    borders: chains.map((c) => ({
      pts: smoothChain(c.pts, c.closed),
      closed: c.closed,
      coast: c.coast,
      inside: c.inside,
      outside: c.outside,
    })),
  };
}
