import type { Content, DomesticWhen, FactionId, StoryText } from '../content/types';
import { liveNations } from './annex';
import { Rng } from '../core/rng';
import type { GameState, NewsEntry, NewsKind, Nation, NationId } from '../state/types';
import type { TickEvent } from '../tick';
import { visibleUnrest } from './cultures';
import { DAYS_PER_TICK } from '../core/calendar';
import { propagandaRunning } from './decrees';
import { knowledgeOf } from './intel';
import { authoritarianism } from './regime';
import { relationOf, warScore } from './war';

/** Ticks in one newspaper issue (about a month). */
export function issueTicks(state: Pick<GameState, 'config'>, content: Content): number {
  return Math.max(
    1,
    Math.round(content.balance.newspaper.issueDays / DAYS_PER_TICK[state.config.tickLength]),
  );
}

/** Issue number a tick belongs to. */
export function issueOf(state: Pick<GameState, 'config' | 'tick'>, content: Content): number {
  return Math.floor(state.tick / issueTicks(state, content));
}

/** Press freedom level of a nation: 0 state press, 1 licensed, 2 free. */
export function pressLevel(nation: Nation): number {
  return nation.laws.pressFreedom?.level ?? 1;
}

export function pushNews(
  state: GameState,
  entry: Omit<NewsEntry, 'id' | 'tick' | 'debunked' | 'planted'> & { planted?: NationId | null },
  content: Content,
): NewsEntry {
  const full: NewsEntry = {
    ...entry,
    planted: entry.planted ?? null,
    id: state.news.nextId,
    tick: state.tick,
    debunked: false,
  };
  state.news.nextId += 1;
  state.news.log.push(full);
  const b = content.balance.newspaper;
  const oldest = state.tick - b.logMaxAgeIssues * issueTicks(state, content);
  state.news.log = state.news.log.filter((e) => e.tick >= oldest).slice(-b.logKept);
  return full;
}

/**
 * Record what happened this tick in the news log, by comparing the state before and after the tick
 * (plus the tick's own events). Nothing else in the sim needs to know about the newspaper.
 */
export function recordNews(
  prev: GameState,
  state: GameState,
  events: readonly TickEvent[],
  content: Content,
): void {
  const add = (
    kind: NewsKind,
    nations: NationId[],
    subject: NationId,
    polarity: NewsEntry['polarity'],
    detail: string | null,
    importance: number,
  ): void => {
    pushNews(state, { kind, nations, subject, polarity, detail, importance }, content);
  };
  const prevWars = new Set(prev.wars.map((w) => w.id));
  for (const war of state.wars) {
    if (!prevWars.has(war.id))
      add('warDeclared', [war.attacker, war.defender], war.attacker, 'neutral', null, 3);
  }
  for (const war of prev.wars) {
    if (state.wars.some((w) => w.id === war.id)) continue;
    const attackerWon = warScore(prev, war, war.attacker) >= 0;
    const winner = attackerWon ? war.attacker : war.defender;
    const loser = attackerWon ? war.defender : war.attacker;
    add('peace', [winner, loser], loser, 'bad', null, 3);
  }
  for (const rel of state.relations) {
    const before = relationOf(prev, rel.a, rel.b);
    const had = before?.treaty ?? null;
    const has = rel.treaty;
    if (!had && has) {
      const label = content.treaties.kinds.find((k) => k.id === has.kind)?.label ?? has.kind;
      add('treatySigned', [rel.a, rel.b], rel.a, 'good', label.toLowerCase(), 2);
    } else if (had && !has) {
      const label = content.treaties.kinds.find((k) => k.id === had.kind)?.label ?? had.kind;
      const a = state.nations.find((n) => n.id === rel.a);
      const b = state.nations.find((n) => n.id === rel.b);
      const pa = prev.nations.find((n) => n.id === rel.a);
      const pb = prev.nations.find((n) => n.id === rel.b);
      const breakerIsA =
        (a?.diplomacy.betrayal ?? 0) - (pa?.diplomacy.betrayal ?? 0) >=
        (b?.diplomacy.betrayal ?? 0) - (pb?.diplomacy.betrayal ?? 0);
      const [x, y] = breakerIsA ? [rel.a, rel.b] : [rel.b, rel.a];
      add('treatyBroken', [x, y], x, 'bad', label.toLowerCase(), 2);
    }
  }
  for (const e of events) {
    if (e.type === 'eventPending') {
      const info = content.newspaper.events[e.notice.template];
      if (info) {
        add(
          'event',
          [e.notice.nationId],
          e.notice.nationId,
          info.polarity,
          e.notice.template,
          e.notice.major ? 3 : 2,
        );
      }
    } else if (e.type === 'election') {
      add('election', [e.nationId], e.nationId, 'neutral', null, 2);
    } else if (e.type === 'ministerResigned') {
      add('resignation', [e.nationId], e.nationId, 'bad', e.ministry, 1);
    }
  }
  for (const nation of state.nations) {
    if (!nation.defunct || prev.nations.find((n) => n.id === nation.id)?.defunct) continue;
    add('annexation', [nation.id, nation.defunct.by], nation.id, 'bad', null, 4);
  }
  for (const nation of liveNations(state)) {
    const before = prev.nations.find((n) => n.id === nation.id);
    if (!before) continue;
    if (nation.leader.name !== before.leader.name) {
      const cause = nation.leader.cause;
      const kind =
        cause === 'coup' ? 'coup' : cause === 'assassination' ? 'assassination' : 'succession';
      add(
        kind,
        [nation.id],
        nation.id,
        kind === 'succession' ? 'neutral' : 'bad',
        null,
        kind === 'succession' ? 2 : 3,
      );
    }
    if (nation.government === 'authoritarian' && before.government === 'democracy') {
      if (nation.lastSelfCoup !== before.lastSelfCoup) {
        add('selfCoup', [nation.id], nation.id, 'bad', null, 3);
      } else if (nation.leader.cause !== 'coup' || nation.leader.name === before.leader.name) {
        add('electionsSuspended', [nation.id], nation.id, 'bad', null, 3);
      }
    } else if (nation.government === 'democracy' && before.government === 'authoritarian') {
      add('electionsRestored', [nation.id], nation.id, 'good', null, 3);
    }
    if (nation.emergency && !before.emergency) {
      add('emergency', [nation.id], nation.id, 'bad', null, 2);
    }
    if (nation.revolution.stage === 1 && before.revolution.stage === 0) {
      add('protests', [nation.id], nation.id, 'bad', null, 2);
    }
    if (nation.leader.cause === 'revolution' && nation.leader.name !== before.leader.name) {
      add('revolution', [nation.id], nation.id, 'bad', null, 3);
    }
    const cs = nation.conspiracy;
    if (cs.stage === 1 && before.conspiracy.stage === 0)
      add('coupRumour', [nation.id], nation.id, 'bad', null, 1);
    if (cs.stage === 2 && before.conspiracy.stage < 2)
      add('coupPlot', [nation.id], nation.id, 'bad', null, 2);
    if (cs.lastFailed >= 0 && cs.lastFailed !== before.conspiracy.lastFailed)
      add('coupFailed', [nation.id], nation.id, 'bad', null, 3);
    if (nation.blockade >= 0.3 && before.blockade < 0.3) {
      add('blockade', [nation.id], nation.id, 'bad', null, 2);
    }
    const rebelCount = nation.provinces.filter(
      (id) => (state.provinceState[id]?.rebels ?? 0) >= content.balance.rebels.holdAt,
    ).length;
    const rebelBefore = before.provinces.filter(
      (id) => (prev.provinceState[id]?.rebels ?? 0) >= content.balance.rebels.holdAt,
    ).length;
    if (rebelCount > 0 && rebelBefore === 0) {
      add('rebellion', [nation.id], nation.id, 'bad', null, 2);
    }
    if (nation.lastSecession && nation.lastSecession.tick !== before.lastSecession?.tick) {
      add('secession', [nation.id, nation.lastSecession.to], nation.id, 'bad', null, 3);
    }
    if (nation.research.techs.length > before.research.techs.length) {
      const id = nation.research.techs[nation.research.techs.length - 1];
      const label = content.techs.find((t) => t.id === id)?.label ?? String(id);
      add('tech', [nation.id], nation.id, 'good', label, 1);
    }
    const last = nation.intel.incidents[nation.intel.incidents.length - 1];
    const lastBefore = before.intel.incidents[before.intel.incidents.length - 1];
    if (
      last &&
      (!lastBefore || lastBefore.tick !== last.tick || lastBefore.op !== last.op) &&
      last.other
    ) {
      add('incident', [last.other, nation.id], last.other, 'bad', last.op, 2);
      if (last.op === 'propaganda') {
        for (const e of state.news.log) {
          if (e.planted === last.other && e.nations[0] === nation.id) e.debunked = true;
        }
      }
    }
  }
}

export interface Story {
  id: number;
  headline: string;
  body: string;
  /** How the paper stands behind it. */
  tag: 'reliable' | 'state press' | 'intelligence' | 'rumour' | 'retracted';
  kind: NewsKind;
  nations: NationId[];
}

export interface Paper {
  issue: number;
  /** Tick the issue is dated at (its last tick). */
  tick: number;
  stories: Story[];
}

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

const OP_WORDS: Record<string, string> = {
  gatherIntel: 'spying',
  stealTech: 'stealing technology',
  sabotage: 'sabotage',
  fundRebels: 'funding rebels',
  propaganda: 'a smear campaign',
  counterIntel: 'counter-espionage',
};

/**
 * The world paper for one issue, as seen by `observer` (null = nobody in particular). Stories about
 * a nation come through its own press: a state press suppresses or spins bad news, a free press does
 * not. An observer who knows the nation well (agents or an alliance) sees through it.
 */
export function worldPaper(
  state: GameState,
  observer: Nation | null,
  issue: number,
  content: Content,
): Paper {
  const b = content.balance.newspaper;
  const t = content.newspaper;
  const T = issueTicks(state, content);
  const from = issue * T;
  const to = from + T;
  const rng = Rng.fromSeed('paper', state.seed, issue, observer?.id ?? '-');
  const nameOf = (id: NationId): string => state.nations.find((n) => n.id === id)?.name ?? id;
  const candidates = state.news.log
    .filter((e) => e.tick >= from && e.tick < to)
    .sort((x, y) => y.importance - x.importance || x.id - y.id);
  const stories: Story[] = [];
  const perNation = new Map<NationId, number>();
  for (const e of candidates) {
    if (stories.length >= b.maxStories) break;
    const used = perNation.get(e.subject) ?? 0;
    if (used >= b.maxPerNation) continue;
    const story = render(e);
    if (!story) continue;
    perNation.set(e.subject, used + 1);
    stories.push(story);
  }
  if (stories.length === 0) {
    const q = t.world.quiet;
    stories.push({
      id: 0,
      headline: q.headline,
      body: q.body,
      tag: 'reliable',
      kind: 'event',
      nations: [],
    });
  }
  return { issue, tick: to - 1, stories };

  function render(e: NewsEntry): Story | null {
    const [a = '', bNation = ''] = e.nations;
    const vars = { a: nameOf(a), b: nameOf(bNation), what: e.detail ?? '' };
    if (e.kind === 'rumour') {
      const tpl = e.debunked ? t.world.retracted : t.world.rumour;
      const line = t.world.rumourLines[Number(e.detail) % t.world.rumourLines.length] ?? '';
      const knows =
        observer && observer.id !== a
          ? knowledgeOf(state, observer, state.nations.find((n) => n.id === a) as Nation, content)
          : 1;
      if (knows >= b.revealKnowledge && !e.debunked) return null; // the observer's agents know it is nonsense
      return {
        id: e.id,
        headline: fill(tpl.headline, { ...vars, what: line }),
        body: fill(tpl.body, vars),
        tag: e.debunked ? 'retracted' : 'rumour',
        kind: e.kind,
        nations: e.nations,
      };
    }
    let headline: string;
    let body: string;
    let spin: string | undefined;
    let spinBody: string | undefined;
    if (e.kind === 'event') {
      const info = t.events[e.detail ?? ''];
      const tpl = info;
      if (!tpl) return null;
      headline = fill(tpl.headline, vars);
      body = '';
      spin = tpl.spin ? fill(tpl.spin, vars) : undefined;
      spinBody = 'State media call the matter minor.';
    } else {
      const tpl = t.world[e.kind];
      headline = fill(tpl.headline, {
        ...vars,
        what: e.kind === 'incident' ? (OP_WORDS[e.detail ?? ''] ?? '') : vars.what,
      });
      body = fill(tpl.body, {
        ...vars,
        what: e.kind === 'incident' ? (OP_WORDS[e.detail ?? ''] ?? '') : vars.what,
      });
      spin = tpl.spin
        ? fill(tpl.spin, {
            ...vars,
            what: e.kind === 'incident' ? (OP_WORDS[e.detail ?? ''] ?? '') : vars.what,
          })
        : undefined;
      spinBody = tpl.spinBody ? fill(tpl.spinBody, vars) : undefined;
    }
    if (!body && e.kind === 'event') body = 'Details are still emerging.';
    const subject = state.nations.find((n) => n.id === e.subject);
    const own = observer !== null && observer.id === e.subject;
    if (e.polarity !== 'bad' || !subject || own) {
      return { id: e.id, headline, body, tag: 'reliable', kind: e.kind, nations: e.nations };
    }
    const level = Math.min(2, Math.max(0, pressLevel(subject)));
    const suppressed = rng.next() < (b.suppress[level] ?? 0);
    const spun = !suppressed && rng.next() < (b.spin[level] ?? 0);
    if (!suppressed && !spun) {
      return { id: e.id, headline, body, tag: 'reliable', kind: e.kind, nations: e.nations };
    }
    const sees =
      observer !== null && knowledgeOf(state, observer, subject, content) >= b.revealKnowledge;
    if (sees)
      return { id: e.id, headline, body, tag: 'intelligence', kind: e.kind, nations: e.nations };
    if (suppressed || !spin) return null;
    return {
      id: e.id,
      headline: spin,
      body: spinBody ?? '',
      tag: 'state press',
      kind: e.kind,
      nations: e.nations,
    };
  }
}

export interface DomesticStory {
  headline: string;
  body: string;
  tag: 'paper' | 'state paper' | 'pamphlet';
}

export interface DomesticPaper {
  issue: number;
  /** 'free', 'licensed' or 'state' press. */
  press: 'free' | 'licensed' | 'state';
  stories: DomesticStory[];
}

function whenHolds(w: DomesticWhen, nation: Nation, state: GameState, content: Content): boolean {
  const food = nation.lastTick.resources.satisfaction.food;
  const workers = nation.factions.find((f) => f.id === 'workers')?.approval ?? 0.5;
  const atWar = state.wars.some((x) => x.attacker === nation.id || x.defender === nation.id);
  if (w.foodBelow !== undefined && food >= w.foodBelow) return false;
  if (w.foodAbove !== undefined && food <= w.foodAbove) return false;
  if (w.stabilityBelow !== undefined && nation.resources.stability >= w.stabilityBelow)
    return false;
  if (w.stabilityAbove !== undefined && nation.resources.stability <= w.stabilityAbove)
    return false;
  if (w.warSupportBelow !== undefined && nation.resources.warSupport >= w.warSupportBelow)
    return false;
  if (w.atWar !== undefined && atWar !== w.atWar) return false;
  if (w.taxAbove !== undefined && nation.policy.taxRate <= w.taxAbove) return false;
  if (w.workersBelow !== undefined && workers >= w.workersBelow) return false;
  const cl = nation.pop.classes;
  if (w.coupStage !== undefined && nation.conspiracy.stage < w.coupStage) return false;
  if (w.revolutionStage !== undefined && nation.revolution.stage < w.revolutionStage) return false;
  if (w.meterAbove !== undefined && authoritarianism(nation, content) < w.meterAbove) return false;
  if (w.recentEvent !== undefined) {
    const since = state.tick - 2 * issueTicks(state, content);
    const ev = nation.events;
    const seen =
      ev.pending.some((p) => p.template === w.recentEvent && p.since >= since) ||
      ev.history.some((h) => h.template === w.recentEvent && h.tick >= since);
    if (!seen) return false;
  }
  if (w.workersLivingBelow !== undefined && cl.workers.living >= w.workersLivingBelow) return false;
  if (w.farmersLivingBelow !== undefined && cl.farmers.living >= w.farmersLivingBelow) return false;
  if (w.middleLivingBelow !== undefined && cl.middle.living >= w.middleLivingBelow) return false;
  return true;
}

/**
 * The domestic paper for a nation: a few stories from a citizen's point of view. A state press
 * prints the official version instead, but pamphlets and rumours leak out when hidden unrest or
 * faction anger is high, a hint of the pressure building underneath.
 */
export function domesticPaper(
  state: GameState,
  nation: Nation,
  issue: number,
  content: Content,
): DomesticPaper {
  const b = content.balance.newspaper;
  const rng = Rng.fromSeed('domestic', state.seed, issue, nation.id);
  // A home propaganda drive puts the papers under the official line while it lasts.
  const level = propagandaRunning(nation) ? 0 : Math.min(2, Math.max(0, pressLevel(nation)));
  const press = level === 2 ? 'free' : level === 1 ? 'licensed' : 'state';
  const stories: DomesticStory[] = [];
  const matching = content.newspaper.domestic.filter((d) =>
    whenHolds(d.when, nation, state, content),
  );
  // Specific stories first, in a varying order; one ordinary-life filler (no conditions) rounds
  // the page off when there is room, and carries it alone when nothing else fits.
  const specific = shuffled(
    matching.filter((d) => Object.keys(d.when).length > 0),
    rng,
  ).sort((x, y) => Number(y.when.coupStage !== undefined) - Number(x.when.coupStage !== undefined));
  const filler = matching.filter((d) => Object.keys(d.when).length === 0);
  const pamphlets = leaks(nation, level, rng, content);
  const room = Math.max(1, b.domesticMax - pamphlets.length);
  const chosen = specific.slice(0, room);
  if (filler.length > 0 && (chosen.length === 0 || (chosen.length < room && rng.next() < 0.6)))
    chosen.push(rng.pick(filler));
  for (const d of chosen) {
    const useState = level === 0 || (level === 1 && rng.next() < b.licensedStateChance);
    const text: StoryText = useState ? d.state : d.honest;
    stories.push({
      headline: text.headline,
      body: text.body,
      tag: useState ? 'state paper' : 'paper',
    });
  }
  stories.push(...pamphlets);
  return { issue, press, stories };
}

function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

function leaks(nation: Nation, level: number, rng: Rng, content: Content): DomesticStory[] {
  const b = content.balance.newspaper;
  if (level >= 2) return [];
  const hidden = Math.max(0, nation.lastTick.unrest - visibleUnrest(nation, content));
  const out: DomesticStory[] = [];
  for (const p of content.newspaper.pamphlets) {
    const f = nation.factions.find((x) => x.id === (p.faction as FactionId));
    const angry = f !== undefined && f.approval < b.pamphletApproval;
    const unrestLeak = p.faction === 'regional' && hidden > b.pamphletUnrest;
    if (!angry && !unrestLeak) continue;
    if (rng.next() < 0.7) out.push({ headline: p.headline, body: p.body, tag: 'pamphlet' });
  }
  return out.slice(0, 2);
}
