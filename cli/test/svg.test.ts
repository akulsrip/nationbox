import { describe, expect, it } from 'vitest';
import { generateWorld } from '@nationbox/sim';
import { renderSvg } from '../src/svg';

describe('renderSvg', () => {
  const { map } = generateWorld({ seed: 42 });

  it.each(['province', 'biome'] as const)('draws a well-formed %s map without NaN', (mode) => {
    const svg = renderSvg(map, mode);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('gives every province a filled outline in province mode', () => {
    const svg = renderSvg(map, 'province');
    const fills = svg.match(/<path d="M[^"]+Z" fill="hsl/g) ?? [];
    expect(fills.length).toBe(map.provinces.length);
  });

  it('is deterministic', () => {
    expect(renderSvg(map, 'province')).toBe(renderSvg(map, 'province'));
  });
});
