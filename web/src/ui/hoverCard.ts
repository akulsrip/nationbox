import { affinity, defaultContent, ideologyDef, yearOf } from '@nationbox/sim';
import type { Nation, WorldMap } from '@nationbox/sim';
import type { Snapshot } from '../protocol';
import type { MapMode } from '../map/palette';
import { ownersOf } from '../map/palette';
import { fogNumber, knowledge, knowledgeLabel } from './fog';
import { num, pct } from './format';

export type Row = [label: string, value: string];

/** What the hover card shows for one province: the nation's header, a block per map layer, and a province line. */
export interface HoverCard {
  nationId: string | null;
  title: string;
  /** Government and leader, or a plain description for unowned land. */
  subtitle: string;
  rows: Row[];
  footer: Row[];
}

const TRADED_LABEL: Record<string, string> = {
  food: 'food',
  timber: 'timber',
  ore: 'ore',
  fuel: 'fuel',
  goods: 'goods',
  uranium: 'uranium',
  rareMetals: 'rare metals',
};

function relationBetween(snap: Snapshot, a: string, b: string) {
  return snap.relations.find((r) => (r.a === a && r.b === b) || (r.a === b && r.b === a));
}

function warsOf(snap: Snapshot, id: string): string[] {
  return snap.wars
    .filter((w) => w.attacker === id || w.defender === id)
    .map((w) => {
      const other = w.attacker === id ? w.defender : w.attacker;
      return snap.nations.find((n) => n.id === other)?.name ?? other;
    });
}

function totalForces(n: Nation): number {
  return Object.values(n.forces).reduce((a, b) => a + b, 0);
}

function provinceFooter(map: WorldMap, snap: Snapshot, mode: MapMode, province: number): Row[] {
  const p = map.provinces[province];
  const ps = snap.provinceState[province];
  if (!p || !ps) return [];
  const culture = map.cultures[p.culture]?.name ?? String(p.culture);
  const occupier = ps.occupier ? snap.nations.find((n) => n.id === ps.occupier) : undefined;
  const head: Row = ['Province', p.name];
  switch (mode) {
    case 'terrain':
      return [
        head,
        ['Biome', `${p.biome}${p.coastal ? ', coastal' : ''}`],
        ['Elevation', p.elevation > 0.65 ? 'high' : p.elevation > 0.35 ? 'hills' : 'low'],
      ];
    case 'resources':
      return [
        head,
        ['Food / timber yield', `${num(p.resources.food)} / ${num(p.resources.timber)}`],
        ['Ore / fuel left', `${num(ps.reserves.ore, 0)} / ${num(ps.reserves.fuel, 0)}`],
      ];
    case 'culture':
      return [head, ['Culture', culture], ['Separatist unrest', pct(ps.unrest)]];
    case 'unrest':
      return [head, ['Separatist unrest', pct(ps.unrest)], ['Rebels', pct(ps.rebels)]];
    case 'war':
      return [
        head,
        ['Held by', occupier ? occupier.name : 'owner'],
        ['Entrenchment', pct(ps.entrench)],
      ];
    case 'ideology':
    case 'intel':
      return [];
    default:
      return [head, ['Population', `${num(p.population)} M`], ['Culture', culture]];
  }
}

/**
 * The hover card for a province in the given map layer. The viewer's own nation is shown exactly;
 * others go through the same fog as the side panel (ranges or "unknown").
 */
export function hoverCardRows(
  snap: Snapshot,
  map: WorldMap,
  mode: MapMode,
  province: number,
  yours: Nation | undefined,
): HoverCard | null {
  const p = map.provinces[province];
  if (!p) return null;
  const owners = ownersOf(snap, map.provinces.length);
  const ownerIndex = owners[province] ?? -1;
  const nation = ownerIndex >= 0 ? snap.nations[ownerIndex] : undefined;
  const footer = provinceFooter(map, snap, mode, province);
  if (!nation) {
    return { nationId: null, title: p.name, subtitle: 'Unclaimed land', rows: [], footer: [] };
  }
  const own = yours?.id === nation.id;
  const know = own ? 1 : knowledge(snap, yours, nation);
  const year = yearOf(snap);
  const subtitle = `${nation.government} · ${nation.leader.name}, ${Math.round(year - nation.leader.birthYear)}`;
  const rows: Row[] = [];
  const fog = (v: number, key: string, f: (x: number) => string) =>
    fogNumber(v, know, `${nation.id}${key}`, f);
  const rel = yours && !own ? relationBetween(snap, yours.id, nation.id) : undefined;

  switch (mode) {
    case 'political': {
      if (own) {
        rows.push(['Your nation', `${nation.provinces.length} provinces`]);
      } else if (rel && yours) {
        rows.push(['Opinion of you', pct(rel.opinion)]);
        rows.push(['Trust', pct(rel.trust)]);
        rows.push(['Tension', pct(rel.tension)]);
        rows.push([
          'Agreement',
          [rel.treaty?.kind, ...rel.pacts, rel.deal ? 'trade deal' : undefined]
            .filter(Boolean)
            .join(', ') || 'none',
        ]);
      } else if (!own) rows.push(['Relations', 'no contact']);
      const wars = warsOf(snap, nation.id);
      rows.push(['At war with', wars.length ? wars.join(', ') : 'nobody']);
      break;
    }
    case 'terrain':
      break;
    case 'resources': {
      const stock = Object.entries(nation.stockpile)
        .filter(([, v]) => v > 0.05)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3);
      rows.push([
        'Stockpiles',
        know < 0.3
          ? 'unknown'
          : stock.map(([k, v]) => `${TRADED_LABEL[k] ?? k} ${num(v, 0)}`).join(', ') || 'empty',
      ]);
      const t = nation.lastTick.trade;
      const short = Object.entries(nation.lastTick.resources.satisfaction)
        .filter(([, v]) => v < 0.9)
        .map(([k]) => TRADED_LABEL[k] ?? k);
      rows.push(['Short of', know < 0.3 ? 'unknown' : short.join(', ') || 'nothing']);
      const best = (r: Record<string, number>) =>
        Object.entries(r)
          .filter(([, v]) => v > 0.05)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2)
          .map(([k]) => TRADED_LABEL[k] ?? k)
          .join(', ') || 'none';
      rows.push(['Exports', know < 0.5 ? 'unknown' : best(t.exports)]);
      rows.push(['Imports', know < 0.5 ? 'unknown' : best(t.imports)]);
      break;
    }
    case 'culture': {
      const share = new Map<number, number>();
      for (const id of nation.provinces) {
        const q = map.provinces[id];
        if (q) share.set(q.culture, (share.get(q.culture) ?? 0) + q.population);
      }
      const total = [...share.values()].reduce((a, b) => a + b, 0) || 1;
      const sorted = [...share.entries()].sort((a, b) => b[1] - a[1]);
      const main = sorted[0];
      rows.push(['Main culture', main ? (map.cultures[main[0]]?.name ?? String(main[0])) : '—']);
      rows.push(['Minorities', pct(main ? 1 - main[1] / total : 0)]);
      break;
    }
    case 'ideology': {
      rows.push(['Ideology', ideologyDef(defaultContent, nation.ideology).name]);
      if (yours && !own) {
        const a = affinity(defaultContent, yours.ideology, nation.ideology);
        rows.push([
          'Closeness to yours',
          a > 0.9 ? 'same' : a > 0 ? 'close' : a < 0 ? 'opposed' : 'neutral',
        ]);
      }
      break;
    }
    case 'unrest': {
      rows.push(['Stability', fog(nation.resources.stability, 's', pct)]);
      const rebel = nation.provinces.filter(
        (id) => (snap.provinceState[id]?.rebels ?? 0) >= 0.5,
      ).length;
      const unrest = nation.provinces.filter(
        (id) => (snap.provinceState[id]?.unrest ?? 0) >= 0.3,
      ).length;
      rows.push(['Unrest provinces', know >= 0.5 ? String(unrest) : 'unknown']);
      rows.push(['Held by rebels', know >= 0.5 ? String(rebel) : 'unknown']);
      break;
    }
    case 'war': {
      const mine = yours ? totalForces(yours) : 0;
      const ratio = (v: number, m: number) => (m > 0 ? ` (×${(v / m).toFixed(1)} yours)` : '');
      const f = totalForces(nation);
      rows.push([
        'Divisions',
        fogNumber(f, Math.max(know, 0.5), `${nation.id}d`, (v) => num(v)) +
          (own ? '' : ratio(f, mine)),
      ]);
      rows.push(['Air', num(nation.air) + (own ? '' : ratio(nation.air, yours?.air ?? 0))]);
      rows.push(['Navy', num(nation.navy) + (own ? '' : ratio(nation.navy, yours?.navy ?? 0))]);
      const wars = warsOf(snap, nation.id);
      rows.push(['At war with', wars.length ? wars.join(', ') : 'nobody']);
      break;
    }
    case 'intel': {
      rows.push(['Knowledge', `${knowledgeLabel(know)} (${pct(know)})`]);
      if (yours && !own) {
        rows.push(['Agent network', pct(yours.intel.network[nation.id] ?? 0)]);
        const fresh = yours.intel.fresh[nation.id] ?? 0;
        rows.push(['Last intel', fresh > 0.6 ? 'recent' : fresh > 0.15 ? 'ageing' : 'stale']);
      }
      break;
    }
  }
  return { nationId: nation.id, title: nation.name, subtitle, rows, footer };
}
