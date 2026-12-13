import { describe, expect, it } from 'vitest';
import {
  TITLE_ROLES,
  defaultContent,
  loadState,
  saveState,
  stateName,
  tick,
  titleFor,
} from '../src';
import { makeWorld, rejections } from './helpers';

describe('title presets', () => {
  it('has five presets, each naming every role and the nation slot', () => {
    expect(defaultContent.titles.map((p) => p.id).sort()).toEqual(
      ['federal', 'monarchy', 'presidential', 'soviet', 'westminster'].sort(),
    );
    for (const preset of defaultContent.titles) {
      expect(preset.stateForm).toContain('{nation}');
      for (const role of TITLE_ROLES) {
        expect(preset.titles[role].length).toBeGreaterThan(0);
      }
      expect(Object.keys(preset.titles).sort()).toEqual([...TITLE_ROLES].sort());
    }
  });

  it('the data file lists the same roles the code expects', () => {
    // Guards against the TITLE_ROLES list and data/titles.json drifting apart.
    const preset = defaultContent.titles[0]!;
    expect(Object.keys(preset.titles).sort()).toEqual([...TITLE_ROLES].sort());
  });

  it('every preset fits a government type, and both types have presets', () => {
    for (const g of ['democracy', 'authoritarian', 'monarchy'] as const) {
      expect(defaultContent.titles.some((p) => p.government === g)).toBe(true);
    }
  });
});

describe('nation titles', () => {
  it('each AI nation gets a preset that fits its government', () => {
    const state = makeWorld(42, 6);
    for (const n of state.nations) {
      const preset = defaultContent.titles.find((p) => p.id === n.titlePreset)!;
      expect(preset.government).toBe(n.government);
    }
  });

  it('builds the state name and role titles from the preset', () => {
    const state = makeWorld(42, 6);
    const n = state.nations[0]!;
    n.titlePreset = 'monarchy';
    expect(stateName(n, defaultContent)).toBe(`Kingdom of ${n.name}`);
    expect(titleFor(n, 'headOfState', defaultContent)).toBe('King');
    n.titlePreset = 'soviet';
    expect(stateName(n, defaultContent)).toBe(`People's Republic of ${n.name}`);
    expect(titleFor(n, 'ministerIntelligence', defaultContent)).toMatch(/State Security/);
  });

  it('is deterministic, and different seeds can pick different presets', () => {
    const a = makeWorld(42, 6).nations.map((n) => n.titlePreset);
    const b = makeWorld(42, 6).nations.map((n) => n.titlePreset);
    expect(a).toEqual(b);
    const many = new Set<string>();
    for (const seed of [42, 7, 99, 3]) {
      for (const n of makeWorld(seed, 6).nations) many.add(n.titlePreset);
    }
    expect(many.size).toBeGreaterThan(2);
  });

  it('the player can switch preset for free; unknown presets are rejected', () => {
    const state = makeWorld(42, 6);
    const n = state.nations[0]!;
    const pc = n.resources.politicalCapital;
    const ok = tick(state, {
      actions: [{ type: 'setTitlePreset', nationId: n.id, preset: 'federal' }],
    });
    expect(rejections(ok.events)).toEqual([]);
    expect(ok.state.nations[0]!.titlePreset).toBe('federal');
    expect(ok.state.nations[0]!.resources.politicalCapital).toBeGreaterThanOrEqual(pc);
    const bad = tick(state, {
      actions: [{ type: 'setTitlePreset', nationId: n.id, preset: 'nonsense' }],
    });
    expect(rejections(bad.events)[0]?.reason).toMatch(/unknown title preset/);
    expect(bad.state.nations[0]!.titlePreset).toBe(n.titlePreset);
  });

  it('survives a save and load', () => {
    const state = makeWorld(42, 6);
    state.nations[1]!.titlePreset = 'monarchy';
    const back = loadState(saveState(state));
    expect(back.nations[1]!.titlePreset).toBe('monarchy');
  });
});
