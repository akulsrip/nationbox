import { describe, expect, it } from 'vitest';
import {
  BRANCH_IDS,
  cloneData,
  createWorld,
  defaultContent,
  generateWorld,
  defaultProvinceCount,
  loadState,
  nextTech,
  potentialOutput,
  saveState,
  techCost,
  techMultiplier,
  tick,
} from '../src';
import type { GameState } from '../src';
import { makeWorld, rejections, run } from './helpers';

function copy(s: GameState): GameState {
  const { map, ...rest } = s;
  return { ...cloneData(rest), map };
}

const techs = defaultContent.techs;

describe('tech data', () => {
  it('has unique ids, known branches and historical years that follow chain order', () => {
    expect(new Set(techs.map((t) => t.id)).size).toBe(techs.length);
    for (const branch of BRANCH_IDS) {
      const chain = techs.filter((t) => t.branch === branch);
      expect(chain.length).toBeGreaterThan(0);
      for (let i = 1; i < chain.length; i++) {
        expect(chain[i]!.historicalYear).toBeGreaterThanOrEqual(chain[i - 1]!.historicalYear);
      }
    }
    for (const t of techs) {
      expect(BRANCH_IDS).toContain(t.branch);
      expect(t.cost).toBeGreaterThan(0);
      expect(t.effects.length).toBeGreaterThan(0);
    }
  });

  it('keeps speculative techs far in the future and very expensive', () => {
    const speculative = techs.filter((t) => t.historicalYear >= 2040);
    expect(speculative.length).toBeGreaterThanOrEqual(2);
    for (const t of speculative) expect(t.cost).toBeGreaterThanOrEqual(30);
  });
});

describe('starting techs', () => {
  const world = (startDate: string): GameState =>
    createWorld(
      {
        seed: 42,
        map: generateWorld({ seed: 42, provinces: defaultProvinceCount(6) }).map,
        startDate,
      },
      defaultContent,
    );

  it('later starts begin with more techs, and each nation holds a prefix of every chain', () => {
    const mean = (s: GameState): number =>
      s.nations.reduce((a, n) => a + n.research.techs.length, 0) / s.nations.length;
    expect(mean(world('1930-01-01'))).toBeLessThan(mean(world('1946-01-01')));
    expect(mean(world('1946-01-01'))).toBeLessThan(mean(world('1990-01-01')));
    for (const n of world('1975-01-01').nations) {
      for (const branch of BRANCH_IDS) {
        const chain = techs.filter((t) => t.branch === branch).map((t) => t.id);
        const have = chain.map((id) => n.research.techs.includes(id));
        expect(have.indexOf(false) === -1 || !have.slice(have.indexOf(false)).includes(true)).toBe(
          true,
        );
      }
      expect(n.techLevel).toBeCloseTo(n.research.techs.length / techs.length, 10);
    }
  });
});

describe('research', () => {
  it('turns research spending into unlocked techs, carrying surplus over', () => {
    const state = copy(makeWorld(42, 6));
    const n = state.nations[0]!;
    n.research.priorities = {
      agriculture: 1,
      industry: 0,
      extraction: 0,
      science: 0,
      military: 0,
      air: 0,
      naval: 0,
      nuclear: 0,
    };
    n.research.progress.agriculture = 1e6;
    const before = n.research.techs.length;
    const after = tick(state).state.nations[0]!;
    expect(after.research.techs.length).toBeGreaterThan(before);
    expect(after.research.progress.agriculture).toBeLessThan(1e6);
    expect(after.techLevel).toBeGreaterThan(before / techs.length);
  });

  it('costs more ahead of history and less when related nations already have the tech', () => {
    const state = copy(makeWorld(42, 6));
    const n = state.nations[0]!;
    const tech = nextTech(n, 'industry', defaultContent)!;
    const base = techCost(state, n, tech, defaultContent);
    const early = copy(state);
    early.date = { ...early.date, year: tech.historicalYear - 10 };
    expect(techCost(early, early.nations[0]!, tech, defaultContent)).toBeGreaterThan(base * 2);

    const shared = copy(state);
    for (const rel of shared.relations) {
      for (const id of [rel.a, rel.b]) {
        const other = shared.nations.find((x) => x.id === id)!;
        if (other.id !== n.id && !other.research.techs.includes(tech.id)) {
          other.research.techs.push(tech.id);
        }
      }
    }
    expect(techCost(shared, shared.nations[0]!, tech, defaultContent)).toBeLessThan(base);
    expect(techCost(shared, shared.nations[0]!, tech, defaultContent)).toBeGreaterThanOrEqual(
      base * (1 - defaultContent.balance.research.catchupCap) - 1e-9,
    );
  });

  it('farming techs raise food yield and industry techs raise civilian output', () => {
    const state = copy(makeWorld(42, 6));
    const n = state.nations[0]!;
    n.research.techs = [];
    const bare = potentialOutput(state, n, defaultContent).food;
    n.research.techs = ['mechanised_farming'];
    expect(potentialOutput(state, n, defaultContent).food).toBeCloseTo(bare * 1.3, 6);
    n.research.techs = ['electrification', 'assembly_automation'];
    expect(techMultiplier(n, 'civilianOutput', defaultContent)).toBeCloseTo(1.1 * 1.1, 10);
    n.research.techs = [];
    expect(techMultiplier(n, 'civilianOutput', defaultContent)).toBe(1);
  });

  it('science techs speed research up', () => {
    const n = copy(makeWorld(42, 6)).nations[0]!;
    n.research.techs = [];
    const slow = techMultiplier(n, 'researchSpeed', defaultContent);
    n.research.techs = ['research_laboratories', 'university_expansion'];
    expect(techMultiplier(n, 'researchSpeed', defaultContent)).toBeGreaterThan(slow);
  });
});

describe('research priorities action', () => {
  it('normalises, costs political capital and rejects bad input', () => {
    const state = copy(makeWorld(42, 6));
    const n = state.nations[0]!;
    n.resources.politicalCapital = 10;
    const ok = tick(state, {
      actions: [
        {
          type: 'setResearchPriorities',
          nationId: n.id,
          priorities: {
            agriculture: 2,
            industry: 1,
            extraction: 1,
            science: 0,
            military: 0,
            air: 0,
            naval: 0,
            nuclear: 0,
          },
        },
      ],
    });
    expect(rejections(ok.events)).toEqual([]);
    const p = ok.state.nations[0]!.research.priorities;
    expect(p.agriculture).toBeCloseTo(0.5, 10);
    expect(p.science).toBe(0);
    expect(Object.values(p).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(ok.state.nations[0]!.resources.politicalCapital).toBeLessThan(10);

    for (const bad of [
      {
        agriculture: -1,
        industry: 1,
        extraction: 1,
        science: 1,
        military: 1,
        air: 1,
        naval: 1,
        nuclear: 1,
      },
      {
        agriculture: 0,
        industry: 0,
        extraction: 0,
        science: 0,
        military: 0,
        air: 0,
        naval: 0,
        nuclear: 0,
      },
    ]) {
      const res = tick(state, {
        actions: [{ type: 'setResearchPriorities', nationId: n.id, priorities: bad }],
      });
      expect(rejections(res.events)).toHaveLength(1);
    }
  });
});

describe('research in a run', () => {
  it('budgets include research, techs only grow, and saves round-trip', () => {
    const start = makeWorld(7, 6);
    const end = run(start, 365 * 5);
    for (const [i, n] of end.nations.entries()) {
      const b = n.policy.budget;
      const lines = b.military + b.welfare + b.infrastructure + b.research;
      expect(lines).toBeGreaterThan(0.3);
      expect(lines).toBeLessThanOrEqual(1.5 + 1e-6);
      expect(b.research).toBeGreaterThan(0);
      expect(n.research.techs.length).toBeGreaterThanOrEqual(
        start.nations[i]!.research.techs.length,
      );
    }
    expect(loadState(saveState(end))).toEqual(end);
    expect(run(makeWorld(7, 6), 365 * 5).nations[0]!.research).toEqual(end.nations[0]!.research);
  });
});
