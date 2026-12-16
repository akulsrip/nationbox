import { clamp01 } from '../core/math';
import { liveNations } from './annex';
import { Rng } from '../core/rng';
import type {
  Content,
  EventConditions,
  EventEffects,
  EventOptionDef,
  EventTemplate,
  FactionId,
  Ministry,
} from '../content/types';
import type { EventsState, GameState, Nation, PendingEvent } from '../state/types';
import { visibleUnrest } from './cultures';
import { yearsPerTick } from './economy';
import { MINISTRIES, minister, replaceMinister } from './ministers';
import { warsOf } from './war';
import { applyDebtMeasure } from './debt';

export function emptyEvents(): EventsState {
  return { nextUid: 1, pending: [], scheduled: [], history: [], lastFired: {}, modifiers: [] };
}

export function eventTemplate(content: Content, id: string): EventTemplate {
  const t = content.events.templates.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown event template ${id}`);
  return t;
}

export interface EventNotice {
  nationId: string;
  template: string;
  uid: number;
  major: boolean;
  /** True when it was resolved automatically (nobody chose in time). */
  auto: boolean;
  /** The option taken, for auto-resolved events. */
  option: string | null;
}

function approvalOf(nation: Nation, faction: FactionId): number {
  return nation.factions.find((f) => f.id === faction)?.approval ?? 0.5;
}

export function conditionsHold(
  state: GameState,
  nation: Nation,
  when: EventConditions,
  content: Content,
): boolean {
  const food = nation.lastTick.resources.satisfaction.food;
  if (when.stabilityBelow !== undefined && nation.resources.stability >= when.stabilityBelow)
    return false;
  if (when.stabilityAbove !== undefined && nation.resources.stability <= when.stabilityAbove)
    return false;
  if (when.foodBelow !== undefined && food >= when.foodBelow) return false;
  if (when.foodAbove !== undefined && food <= when.foodAbove) return false;
  if (when.atWar !== undefined && warsOf(state, nation.id).length > 0 !== when.atWar) return false;
  if (
    when.workersApprovalBelow !== undefined &&
    approvalOf(nation, 'workers') >= when.workersApprovalBelow
  )
    return false;
  if (
    when.militaryApprovalBelow !== undefined &&
    approvalOf(nation, 'military') >= when.militaryApprovalBelow
  )
    return false;
  if (when.unrestAbove !== undefined && visibleUnrest(nation, content) <= when.unrestAbove)
    return false;
  if (when.tech !== undefined && !nation.research.techs.includes(when.tech)) return false;
  if (when.nuclearProgramme !== undefined) {
    const has = nation.nuclear.programme || nation.nuclear.warheads > 0;
    if (has !== when.nuclearProgramme) return false;
  }
  for (const [cat, level] of Object.entries(when.lawAtMost ?? {})) {
    if ((nation.laws[cat as keyof Nation['laws']]?.level ?? 1) > (level ?? 1)) return false;
  }
  return true;
}

/** Events come more often for big, repressive nations that have ruled a long time. */
/** Share of the normal event rate left when `waiting` events are unanswered. */
export function eventCalm(waiting: number, content: Content): number {
  const backlog = Math.max(0, waiting - content.balance.events.calmAfter);
  return 1 / (1 + content.balance.events.calmSlope * backlog);
}

export function eventPressure(state: GameState, nation: Nation, content: Content): number {
  const b = content.balance.events;
  const mean = liveNations(state).reduce((a, n) => a + n.population, 0) / liveNations(state).length;
  const years = state.tick * yearsPerTick(state);
  return (
    1 +
    b.sizePressure * Math.max(0, nation.population / mean - 1) +
    b.repressionPressure * content.governments[nation.government].unrestSuppression +
    b.incumbencyPressure * Math.min(2, years / 50)
  );
}

function makePending(
  nation: Nation,
  tpl: EventTemplate,
  tick: number,
  rng: Rng,
  fixed?: { ministry: Ministry | null; ministerName: string | null; faction: FactionId | null },
): PendingEvent {
  let ministry: Ministry | null = fixed?.ministry ?? null;
  let ministerName = fixed?.ministerName ?? null;
  let faction = fixed?.faction ?? null;
  if (!fixed && tpl.target) {
    ministry =
      tpl.target.ministry === 'random'
        ? (MINISTRIES[rng.int(0, MINISTRIES.length - 1)] as Ministry)
        : tpl.target.ministry;
    const m = minister(nation, ministry);
    ministerName = m.name;
    faction = m.faction;
  }
  const pending: PendingEvent = {
    uid: nation.events.nextUid,
    template: tpl.id,
    since: tick,
    ministry,
    ministerName,
    faction,
  };
  nation.events.nextUid += 1;
  nation.events.lastFired[tpl.id] = tick;
  return pending;
}

/**
 * Per nation and tick: expire modifiers, fire due follow-ups, roll for new events, and give
 * unresolved events their default option after `autoResolveYears`. Returns notices for the UI.
 */
export function updateEvents(state: GameState, nation: Nation, content: Content): EventNotice[] {
  const notices: EventNotice[] = [];
  const ev = nation.events;
  const dt = yearsPerTick(state);
  const b = content.balance.events;
  const rng = Rng.fromSeed('events', state.seed, state.tick, nation.id);
  ev.modifiers = ev.modifiers.filter((m) => m.until > state.tick);

  // Follow-ups that have come due.
  const due = ev.scheduled.filter((s) => s.at <= state.tick);
  if (due.length > 0) {
    ev.scheduled = ev.scheduled.filter((s) => s.at > state.tick);
    for (const s of due) {
      const tpl = eventTemplate(content, s.template);
      const p = makePending(nation, tpl, state.tick, rng, s);
      ev.pending.push(p);
      notices.push({
        nationId: nation.id,
        template: tpl.id,
        uid: p.uid,
        major: tpl.severity === 'major',
        auto: false,
        option: null,
      });
    }
  }

  // A debt crisis whose debt has been repaid in the meantime lapses.
  if (nation.debt.principal <= 0) {
    const stale = ev.pending.findIndex((p) => p.template === 'debt_crisis');
    if (stale >= 0) {
      ev.pending.splice(stale, 1);
      nation.debt.warned = false;
    }
  }

  // Interest has gone mostly unpaid for a year: the creditors force a decision.
  if (
    nation.debt.principal > 0 &&
    !nation.debt.warned &&
    nation.debt.missedYears >= content.balance.debt.warnMissedYears &&
    !ev.pending.some((p) => p.template === 'debt_crisis')
  ) {
    const tpl = eventTemplate(content, 'debt_crisis');
    const p = makePending(nation, tpl, state.tick, rng);
    ev.pending.push(p);
    nation.debt.warned = true;
    notices.push({
      nationId: nation.id,
      template: tpl.id,
      uid: p.uid,
      major: true,
      auto: false,
      option: null,
    });
  }

  // New events from world state.
  // The more events wait unanswered, the rarer new ones become (normal rate up to calmAfter).
  const calm = eventCalm(ev.pending.length, content);
  const pressure = eventPressure(state, nation, content) * calm * content.balance.events.rateScale;
  for (const tpl of content.events.templates) {
    if (tpl.chancePerYear <= 0) continue;
    if (ev.pending.some((p) => p.template === tpl.id)) continue;
    const last = ev.lastFired[tpl.id];
    if (last !== undefined && (state.tick - last) * dt < tpl.cooldownYears) continue;
    if (!conditionsHold(state, nation, tpl.when, content)) continue;
    if (rng.next() >= tpl.chancePerYear * pressure * dt) continue;
    const p = makePending(nation, tpl, state.tick, rng);
    ev.pending.push(p);
    notices.push({
      nationId: nation.id,
      template: tpl.id,
      uid: p.uid,
      major: tpl.severity === 'major',
      auto: false,
      option: null,
    });
  }

  // Nobody decided in time: take the default option.
  for (const p of [...ev.pending]) {
    if ((state.tick - p.since) * dt < b.autoResolveYears) continue;
    const tpl = eventTemplate(content, p.template);
    const option = tpl.options.find((o) => o.default) ?? (tpl.options[0] as EventOptionDef);
    applyOption(state, nation, p, option, content, true);
    notices.push({
      nationId: nation.id,
      template: tpl.id,
      uid: p.uid,
      major: false,
      auto: true,
      option: option.label,
    });
  }
  return notices;
}

export function applyEffects(
  state: GameState,
  nation: Nation,
  pending: PendingEvent,
  effects: EventEffects,
  content: Content,
): void {
  const r = nation.resources;
  const dt = yearsPerTick(state);
  if (effects.stability) r.stability = clamp01(r.stability + effects.stability);
  if (effects.warSupport) r.warSupport = clamp01(r.warSupport + effects.warSupport);
  if (effects.politicalCapital)
    r.politicalCapital = Math.max(0, r.politicalCapital + effects.politicalCapital);
  if (effects.fatigue) {
    nation.fatigueRelief = Math.min(30, nation.fatigueRelief + effects.fatigue);
  }
  if (effects.debt) applyDebtMeasure(state, nation, effects.debt, content);
  if (effects.mandate) {
    nation.parliament.mandate = clamp01(nation.parliament.mandate + effects.mandate);
  }
  if (effects.treasuryYears) {
    r.treasury = Math.max(0, r.treasury + effects.treasuryYears * nation.lastTick.revenue);
  }
  if (effects.population)
    nation.population = Math.max(0.1, nation.population * (1 + effects.population));
  if (effects.contaminate) {
    const rng = Rng.fromSeed('contaminate', state.seed, state.tick, nation.id);
    const choices = nation.provinces.filter((p) => p !== nation.capital);
    const id = choices.length > 0 ? rng.pick(choices) : nation.capital;
    const ps = state.provinceState[id];
    if (ps) ps.devastation = Math.max(ps.devastation, effects.contaminate);
  }
  if (effects.civilianIndustry)
    r.industry.civilian = Math.max(0, r.industry.civilian * (1 + effects.civilianIndustry));
  for (const [key, delta] of Object.entries(effects.approval ?? {})) {
    const targets: FactionId[] =
      key === 'all'
        ? nation.factions.map((f) => f.id)
        : key === 'minister'
          ? pending.faction
            ? [pending.faction]
            : []
          : [key as FactionId];
    for (const id of targets) {
      const f = nation.factions.find((x) => x.id === id);
      if (f) f.approval = clamp01(f.approval + (delta ?? 0));
    }
  }
  if (effects.fireMinister && pending.ministry) {
    const current = minister(nation, pending.ministry);
    if (current.name === pending.ministerName) {
      const rng = Rng.fromSeed('event-fire', state.seed, state.tick, pending.uid);
      replaceMinister(state, nation, pending.ministry, rng, content);
    }
  }
  if (effects.modifier) {
    nation.events.modifiers.push({
      label: effects.modifier.label,
      until: state.tick + Math.ceil(effects.modifier.years / dt),
      output: effects.modifier.output ?? 0,
      stability: effects.modifier.stability ?? 0,
    });
  }
  const chainRng = Rng.fromSeed('event-chain', state.seed, state.tick, pending.uid);
  for (const s of effects.schedule ?? []) {
    if (chainRng.next() >= s.chance) continue;
    nation.events.scheduled.push({
      template: s.event,
      at: state.tick + Math.ceil(s.delayYears / dt),
      ministry: pending.ministry,
      ministerName: pending.ministerName,
      faction: pending.faction,
    });
  }
}

/** Apply an option to a pending event and move it to history. `auto` options cost no political capital. */
export function applyOption(
  state: GameState,
  nation: Nation,
  pending: PendingEvent,
  option: EventOptionDef,
  content: Content,
  auto: boolean,
): void {
  if (!auto) nation.resources.politicalCapital -= option.cost;
  applyEffects(state, nation, pending, option.effects, content);
  const ev = nation.events;
  ev.pending = ev.pending.filter((p) => p.uid !== pending.uid);
  ev.history.push({
    template: pending.template,
    tick: state.tick,
    option: option.id,
    auto,
    ministerName: pending.ministerName,
  });
  const keep = content.balance.events.historyKept;
  if (ev.history.length > keep) ev.history.splice(0, ev.history.length - keep);
}

/** Output and stability from active event modifiers, for the law-effects total. */
export function modifierTotals(nation: Nation): { output: number; stability: number } {
  let output = 0;
  let stability = 0;
  for (const m of nation.events.modifiers) {
    output += m.output;
    stability += m.stability;
  }
  return { output, stability };
}
