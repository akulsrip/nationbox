import { buildQuote, buildReturn, buildSpeed, cannotBuild, defaultContent } from '@nationbox/sim';
import type { Action, BuildingKind, GameState, Nation, WorldMap } from '@nationbox/sim';
import type { Snapshot } from '../../protocol';
import type { MapTool } from '../../map/tools';
import { money, pct } from '../format';

export const KIND_LABEL: Record<BuildingKind, string> = {
  farm: 'Farm',
  mine: 'Mine',
  factory: 'Factory',
};

/** Reasons that depend on the nation's cash or queue, not on the province: they do not grey it out. */
const GLOBAL_REASONS = new Set(['not enough money', 'all construction slots are busy']);

const NOT_YOURS = 0x2b323c;
const BLOCKED = 0x55524b;
const BUILDING = 0x4f7fae;
const LOW = 0x8a7a52;
const HIGH = 0x5fbf55;

function mix(a: number, b: number, t: number): number {
  const ch = (s: number): number =>
    Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) & 255;
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** The construction tool for one building kind: provinces shaded by expected return, rings for work under way. */
export function constructionTool(
  snap: Snapshot,
  map: WorldMap,
  nation: Nation,
  kind: BuildingKind,
  act: (...a: Action[]) => void,
): MapTool {
  const gs: GameState = { ...snap, map };
  const content = defaultContent;
  const own = new Set(nation.provinces);
  const speed = buildSpeed(nation, content);
  const underWay = new Map(nation.construction.map((p) => [p.province, p]));
  const returns = new Map<number, number>();
  let top = 1e-9;
  for (const id of nation.provinces) {
    const r = buildReturn(gs, nation, id, kind, content);
    if (r) {
      returns.set(id, r.roi + r.need * 0.5);
      top = Math.max(top, r.roi + r.need * 0.5);
    }
  }
  const why = (id: number): string | null => cannotBuild(gs, nation, id, kind, content);
  const tint = map.provinces.map((_, id) => {
    if (!own.has(id)) return NOT_YOURS;
    if (underWay.has(id)) return BUILDING;
    const w = why(id);
    if (w && !GLOBAL_REASONS.has(w)) return BLOCKED;
    return mix(LOW, HIGH, Math.min(1, (returns.get(id) ?? 0) / top));
  });
  return {
    id: `construction-${kind}`,
    tint,
    exclusive: true,
    hoverTitle: (id) => map.provinces[id]?.name ?? '',
    marks: nation.provinces.map((id) => ({
      province: id,
      kind,
      level: snap.provinceState[id]?.build[kind] ?? 0,
      max: content.balance.resources.construction.maxLevel,
    })),
    rings: nation.construction.map((p) => {
      const ps = snap.provinceState[p.province];
      const paused =
        !!ps &&
        ((ps.occupier !== null && ps.occupier !== nation.id) ||
          ps.rebels >= content.balance.rebels.holdAt);
      return { province: p.province, fraction: p.progress / p.total, paused };
    }),
    hoverRows: (id) => {
      if (!own.has(id)) return null;
      const ps = snap.provinceState[id];
      const project = underWay.get(id);
      const rows: [string, string][] = [
        ['Building', `${KIND_LABEL[kind]}, level ${ps?.build[kind] ?? 0}`],
      ];
      if (project) {
        const left = Math.max(0, project.total - project.progress) / speed;
        rows.push([
          `${KIND_LABEL[project.kind]} under way`,
          `${pct(project.progress / project.total)}, about ${Math.ceil(left)} days left`,
        ]);
        return rows;
      }
      const q = buildQuote(gs, nation, id, kind, content);
      if (q) {
        rows.push(['Cost', money(q.cost)]);
        rows.push(['Build time', `${Math.ceil(q.days)} days`]);
        rows.push(['Upkeep', `${money(q.upkeep)} a year`]);
        rows.push(['Estimated return', `${money(q.gain)} a year (net ${money(q.net)})`]);
        rows.push([
          'Pays back in',
          q.payback === null ? 'never at current prices' : `${q.payback.toFixed(1)} years`,
        ]);
      }
      const w = why(id);
      rows.push(w ? ['Cannot build', w] : ['', 'Click to build']);
      return rows;
    },
    onClick: (id) => {
      if (own.has(id) && !why(id)) act({ type: 'build', nationId: nation.id, province: id, kind });
    },
  };
}
