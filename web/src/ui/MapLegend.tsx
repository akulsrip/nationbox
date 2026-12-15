import type { ReactElement } from 'react';
import { defaultContent } from '@nationbox/sim';
import type { WorldMap } from '@nationbox/sim';
import { FINITE_LABELS, INK, biomeColour, cultureColour, mix, nationColour } from '../map/palette';
import type { MapMode } from '../map/palette';
import type { Snapshot } from '../protocol';

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
const PAPER = 0xe9e2d0;

const NOTES: Partial<Record<MapMode, string>> = {
  resources: 'Paler = poor in finite resources, greener = more food',
  ideology: 'Each nation is coloured by its ideology',
  unrest: 'Real value, not the visible part',
  intel: 'Your own nation is fully known',
  culture: 'One colour per culture',
  terrain: 'Shaded by elevation',
  war: 'Red line = front. Blue arrow = your offensive: drag from a front province of yours into an enemy province to aim it.',
};

type Entry = { colour: string; label: string };

function gradient(from: number, to: number, lo: string, hi: string): ReactElement {
  return (
    <div className="legend-gradient">
      <span>{lo}</span>
      <i
        style={{
          background: `linear-gradient(90deg, ${hex(mix(from, 0xf0e6cc, 0.22))}, ${hex(mix(to, 0xf0e6cc, 0.22))})`,
        }}
      />
      <span>{hi}</span>
    </div>
  );
}

function entries(mode: MapMode, map: WorldMap, snap: Snapshot): Entry[] {
  switch (mode) {
    case 'political':
      return snap.nations
        .map((n, i) => ({ colour: hex(nationColour(i)), label: n.name, gone: n.defunct !== null }))
        .filter((x) => !x.gone)
        .map(({ colour, label }) => ({ colour, label }));
    case 'terrain':
      return ['mountain', 'forest', 'grassland', 'steppe', 'desert', 'tundra'].map((b) => ({
        colour: hex(biomeColour(b)),
        label: b[0]?.toUpperCase() + b.slice(1),
      }));
    case 'resources':
      return FINITE_LABELS.map((f) => ({ colour: hex(f.colour), label: f.label }));
    case 'culture':
      return map.cultures.map((c) => ({ colour: hex(cultureColour(c.id)), label: c.name }));
    case 'ideology':
      return defaultContent.ideologies.map((d) => ({
        colour: hex(Number(d.color)),
        label: d.name,
      }));
    case 'war':
      return [
        { colour: hex(mix(0x888888, PAPER, 0.15)), label: 'At war' },
        { colour: hex(mix(0x888888, PAPER, 0.6)), label: 'At peace' },
        { colour: hex(mix(0x888888, INK, 0.35)), label: 'Occupied' },
      ];
    default:
      return [];
  }
}

/** A small key for the active map layer, bottom left of the map. */
export function MapLegend({
  mode,
  map,
  snap,
}: {
  mode: MapMode;
  map: WorldMap;
  snap: Snapshot;
}): ReactElement | null {
  let body: ReactElement;
  if (mode === 'unrest') body = gradient(PAPER, 0xc0392b, 'Calm', 'Unrest');
  else if (mode === 'intel') body = gradient(PAPER, 0x3b6ea5, 'Unknown', 'Well known');
  else {
    const list = entries(mode, map, snap);
    if (!list.length) return null;
    body = (
      <ul>
        {list.map((e) => (
          <li key={e.label}>
            <i style={{ background: e.colour }} />
            {e.label}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="map-legend" data-testid="map-legend">
      <h4>{mode === 'war' ? 'War' : mode[0]?.toUpperCase() + mode.slice(1)}</h4>
      {NOTES[mode] && <div className="legend-note">{NOTES[mode]}</div>}
      {body}
    </div>
  );
}
