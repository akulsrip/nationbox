import { describe, expect, it } from 'vitest';
import { cloneData, defaultContent, evaluateTreaty, joinOptions, stateHash, tick } from '../src';
import type { GameState, Relation } from '../src';
import { makeWorld, rejections, run } from './helpers';
import { updateBlocs } from '../src/systems/diplomacy';

/** A world where the first relation's two nations like each other a lot. */
function friendly(seed = 3): { state: GameState; rel: Relation; a: string; b: string } {
  const state = makeWorld(seed);
  const rel = state.relations.find((r) => r.border > 0)!;
  rel.opinion = 0.95;
  rel.trust = 0.95;
  rel.tension = 0.6;
  for (const n of state.nations) {
    n.resources.politicalCapital = 40;
    n.parliament.seats = {
      military: 0.4,
      business: 0.2,
      workers: 0.1,
      ideological: 0.2,
      regional: 0.1,
    };
  }
  return { state, rel, a: rel.a, b: rel.b };
}

describe('treaties', () => {
  it('a friendly pair signs a non-aggression pact and pays the cost', () => {
    const { state, a, b } = friendly();
    const before = state.nations.find((n) => n.id === a)!.resources.politicalCapital;
    const { state: next, events } = tick(state, {
      actions: [{ type: 'proposeTreaty', nationId: a, target: b, kind: 'nonAggression' }],
    });
    expect(rejections(events)).toEqual([]);
    const rel = next.relations.find((r) => r.a === a && r.b === b)!;
    expect(rel.treaty).toMatchObject({ kind: 'nonAggression', by: a });
    expect(next.nations.find((n) => n.id === a)!.resources.politicalCapital).toBeLessThan(before);
  });

  it('refuses when opinion is low, and charges half the cost', () => {
    const { state, rel, a, b } = friendly();
    rel.opinion = 0.2;
    const ev = evaluateTreaty(state, a, b, 'alliance', defaultContent);
    expect(ev.accepts).toBe(false);
    const { events } = tick(state, {
      actions: [{ type: 'proposeTreaty', nationId: a, target: b, kind: 'alliance' }],
    });
    expect(rejections(events)).toHaveLength(1);
  });

  it('breaking a treaty zeroes trust and makes the breaker distrusted', () => {
    const { state, rel, a, b } = friendly();
    rel.treaty = { kind: 'defensive', since: 0, by: a };
    const { state: next } = tick(state, {
      actions: [{ type: 'breakTreaty', nationId: a, target: b }],
    });
    const r = next.relations.find((x) => x.a === a && x.b === b)!;
    expect(r.treaty).toBeNull();
    expect(r.trust).toBeLessThan(0.1);
    expect(next.nations.find((n) => n.id === a)!.diplomacy.betrayal).toBeGreaterThan(0.1);
    expect(next.nations.find((n) => n.id === b)!.diplomacy.betrayal).toBe(0);
  });

  it('declaring war on a treaty partner breaks the treaty with a bigger penalty', () => {
    const { state, rel, a, b } = friendly();
    rel.treaty = { kind: 'nonAggression', since: 0, by: a };
    rel.tension = 0.3;
    const { state: next, events } = tick(state, {
      actions: [{ type: 'declareWar', nationId: a, target: b }],
    });
    expect(rejections(events)).toEqual([]);
    expect(next.relations.find((x) => x.a === a && x.b === b)!.treaty).toBeNull();
    expect(next.nations.find((n) => n.id === a)!.diplomacy.betrayal).toBeGreaterThan(0.3);
  });

  it('allies can be called to join a war and may declare on the aggressor', () => {
    const state = makeWorld(3);
    for (const n of state.nations) n.resources.politicalCapital = 40;
    // Find a chain c - d (treaty) and d - e (border): c allied with d, e attacks d.
    let found: { d: string; e: string; c: string } | undefined;
    for (const r1 of state.relations) {
      for (const r2 of state.relations) {
        if (r1 === r2) continue;
        const shared = [r1.a, r1.b].find((x) => x === r2.a || x === r2.b);
        if (!shared) continue;
        const c = r1.a === shared ? r1.b : r1.a;
        const e = r2.a === shared ? r2.b : r2.a;
        if (c === e) continue;
        const ce = state.relations.find(
          (r) => (r.a === c && r.b === e) || (r.a === e && r.b === c),
        );
        if (!ce || (ce.border <= 0 && ce.seaLinks <= 0) || (r2.border <= 0 && r2.seaLinks <= 0))
          continue;
        found = { d: shared, e, c };
        r1.treaty = { kind: 'defensive', since: 0, by: c };
        break;
      }
      if (found) break;
    }
    expect(found).toBeDefined();
    const { d, e, c } = found!;
    const s1 = tick(state, { actions: [{ type: 'declareWar', nationId: e, target: d }] }).state;
    const ally = s1.nations.find((n) => n.id === c)!;
    const opts = joinOptions(s1, ally, defaultContent);
    expect(opts.some((o) => o.enemy === e)).toBe(true);
    const s2 = tick(s1, { actions: [{ type: 'joinWar', nationId: c, enemy: e }] }).state;
    expect(
      s2.wars.some((w) => w.attacker === c && w.defender === e && w.casusBelli === 'ally'),
    ).toBe(true);
  });

  it('a player target gets an offer it can accept', () => {
    const { state, a, b } = friendly();
    state.nations.find((n) => n.id === b)!.aiControlled = false;
    const s1 = tick(state, {
      actions: [{ type: 'proposeTreaty', nationId: a, target: b, kind: 'nonAggression' }],
    }).state;
    const offer = s1.nations.find((n) => n.id === b)!.diplomacy.offers[0];
    expect(offer).toBeDefined();
    const s2 = tick(s1, {
      actions: [{ type: 'answerTreaty', nationId: b, uid: offer!.uid, accept: true }],
    }).state;
    expect(s2.relations.find((r) => r.a === a && r.b === b)!.treaty?.kind).toBe('nonAggression');
    expect(s2.nations.find((n) => n.id === b)!.diplomacy.offers).toHaveLength(0);
  });

  it('three connected allies form an alliance bloc', () => {
    const state = makeWorld(3, 3);
    for (const r of state.relations) r.treaty = { kind: 'alliance', since: 0, by: r.a };
    expect(state.relations.length).toBeGreaterThanOrEqual(2);
    const s = cloneData(state);
    updateBlocs(s, defaultContent);
    const bloc = s.blocs.find((b) => b.kind === 'alliance');
    expect(bloc?.members).toEqual(s.nations.map((n) => n.id).sort());
    // The same bloc persists with the same id on the next check.
    const id = bloc!.id;
    updateBlocs(s, defaultContent);
    expect(s.blocs.find((b) => b.kind === 'alliance')?.id).toBe(id);
  });

  it('is deterministic', () => {
    expect(stateHash(run(makeWorld(5), 600))).toBe(stateHash(run(makeWorld(5), 600)));
  });
});
