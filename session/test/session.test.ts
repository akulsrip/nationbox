import { describe, expect, it } from 'vitest';
import { cloneData, createWorld, defaultContent } from '@nationbox/sim';
import type { Content, GameState } from '@nationbox/sim';
import {
  DAYS_PER_SECOND,
  GameSession,
  LOCAL_PLAYER,
  ManualClock,
  inboxFor,
  packSave,
  playerRules,
} from '../src';
import type { FromSession, Lobby, SaveHeader, SessionOptions } from '../src';

const world = createWorld({ seed: 42, nations: 4 }, defaultContent);

/** A fresh copy of the shared world, optionally changed. */
function freshState(change?: (s: GameState) => void): GameState {
  const { map, ...rest } = world;
  const s: GameState = { ...cloneData(rest), map };
  change?.(s);
  return s;
}

function header(nationId: string, extra: Partial<SaveHeader> = {}): SaveHeader {
  return {
    format: 'nationbox-save',
    version: 1,
    label: 'test',
    savedAt: 'now',
    mode: 'regular',
    kind: 'manual',
    nationId,
    nation: nationId,
    date: '',
    ...extra,
  };
}

/** A session with a manual clock and a log of every message per player. */
function setup(mode: 'single' | 'multi', extra: Partial<SessionOptions> = {}) {
  const clock = new ManualClock();
  const log = new Map<string, FromSession[]>();
  const session = new GameSession({
    mode,
    clock,
    room: 'ABCD',
    // The old fast ladder, so these tests keep their tick counts (speed 1 = one tick a beat).
    daysPerSecond: [0, 10, 50, 200, 600, 1200],
    graceMs: 1000,
    countdownMs: 500,
    send: (id, m) => {
      const list = log.get(id) ?? [];
      list.push(m);
      log.set(id, list);
    },
    ...extra,
  });
  const of = <T extends FromSession['type']>(id: string, type: T) =>
    (log.get(id) ?? []).filter((m): m is Extract<FromSession, { type: T }> => m.type === type);
  const lobby = (id: string): Lobby => {
    const all = of(id, 'lobby');
    return (all[all.length - 1] as { lobby: Lobby }).lobby;
  };
  return { clock, log, session, of, lobby };
}

/** Content where an assassination operation always works. */
function sureAssassins(): Content {
  const content = cloneData(defaultContent);
  content.intel.operations.find((o) => o.id === 'assassinate')!.base = 100;
  return content;
}

const [A, B] = [world.relations[0]!.a, world.relations[0]!.b];

/** A two-player room: p1 holds A, p2 holds B, game loaded and paused. */
function room(extra: Partial<SessionOptions> = {}) {
  const t = setup('multi', extra);
  t.session.load(packSave(header(''), freshState()));
  t.session.connect('p1', 'Ana');
  t.session.connect('p2', 'Bo');
  t.session.handle('p1', { type: 'claim', nationId: A });
  t.session.handle('p2', { type: 'claim', nationId: B });
  return t;
}

function readyAll(t: ReturnType<typeof setup>, ids: string[]): void {
  for (const id of ids) t.session.handle(id, { type: 'ready', ready: true });
}

describe('speed ladder', () => {
  it('runs 1, 3, 7, 15 and 30 days a second and carries fractions between beats', () => {
    for (const [speed, days] of [
      [1, 1],
      [2, 3],
      [3, 7],
      [4, 15],
      [5, 30],
    ] as const) {
      const t = setup('single', { daysPerSecond: DAYS_PER_SECOND });
      t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), freshState()) });
      t.session.handle(LOCAL_PLAYER, { type: 'settings', autoPause: 'off' });
      const start = t.session.current!.tick;
      t.session.handle(LOCAL_PLAYER, { type: 'speed', speed });
      t.clock.advance(10_000);
      expect(t.session.current!.tick - start).toBe(days * 10);
    }
  });
});

describe('single-player session', () => {
  it('runs the clock at the chosen speed and stops when paused', () => {
    const t = setup('single');
    t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), freshState()) });
    expect(t.of(LOCAL_PLAYER, 'world')).toHaveLength(1);
    const start = t.session.current!.tick;
    t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 2 });
    t.clock.advance(1000);
    expect(t.session.current!.tick).toBe(start + 50);
    t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 0 });
    t.clock.advance(1000);
    expect(t.session.current!.tick).toBe(start + 50);
    expect(t.of(LOCAL_PLAYER, 'snapshot').length).toBeGreaterThan(5);
  });

  it('autosaves when the in-game year turns', () => {
    const t = setup('single');
    t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), freshState()) });
    t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 4 });
    t.clock.advance(800);
    const saves = t.of(LOCAL_PLAYER, 'saveData');
    expect(saves.some((s) => s.header.kind === 'autosave' && s.id === 'autosave')).toBe(true);
  });

  it('auto-pauses on being overthrown even with auto-pause off', () => {
    // A lone assassin strikes every tick.
    const content = cloneData(defaultContent);
    content.balance.leaders.assassinBase = 1e6;
    const t = setup('single', { content });
    t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), freshState()) });
    t.session.handle(LOCAL_PLAYER, { type: 'takeOver', nationId: A });
    t.session.handle(LOCAL_PLAYER, { type: 'settings', autoPause: 'off' });
    t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 1 });
    t.clock.advance(100);
    const pause = t.of(LOCAL_PLAYER, 'autoPause');
    expect(pause).toHaveLength(1);
    expect(pause[0]!.reason).toMatch(/assassinated/);
    expect(t.session.speed).toBe(0);
    t.clock.advance(1000);
    expect(t.of(LOCAL_PLAYER, 'autoPause')).toHaveLength(1);
  });

  it('only accepts actions for the player nation', () => {
    const t = setup('single');
    t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), freshState()) });
    t.session.handle(LOCAL_PLAYER, {
      type: 'actions',
      actions: [
        { type: 'setTaxRate', nationId: A, taxRate: 0.3 },
        { type: 'setTaxRate', nationId: B, taxRate: 0.3 },
      ],
    });
    const out = t.of(LOCAL_PLAYER, 'outcomes')[0]!.outcomes;
    expect(out).toHaveLength(1);
    expect(out[0]!.action.nationId).toBe(A);
  });
});

/** Content tweaks for single-player auto-pause tests. */
function withBalance(change: (c: Content) => void): Content {
  const c = cloneData(defaultContent);
  c.balance.leaders.coupBase = 0;
  c.balance.leaders.assassinBase = 0;
  change(c);
  return c;
}

/** A single-player game on A, which holds an election on the next tick. */
function electionNext(change?: (s: GameState) => void): string {
  const s = freshState((s) => {
    const a = s.nations.find((n) => n.id === A)!;
    a.aiControlled = false;
    a.government = 'democracy';
    a.parliament.nextElection = s.tick;
    change?.(s);
  });
  return packSave(header(A), s);
}

function single(content: Content, text: string, autoPause: 'major' | 'all' | 'off') {
  const t = setup('single', { content });
  t.session.handle(LOCAL_PLAYER, { type: 'load', text });
  t.session.handle(LOCAL_PLAYER, { type: 'settings', autoPause });
  t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 1 });
  t.clock.advance(100);
  return t;
}

const texts = (t: ReturnType<typeof setup>) =>
  t.of(LOCAL_PLAYER, 'inbox').flatMap((m) => m.items.map((i) => i.text));

describe('single-player auto-pause settings', () => {
  const kept = withBalance((c) => (c.balance.leaders.electionReplaceChance = 0));
  const lost = withBalance((c) => (c.balance.leaders.electionReplaceChance = 1e6));

  it("'all' also pauses on a minor item; 'major' does not", () => {
    const all = single(kept, electionNext(), 'all');
    expect(all.of(LOCAL_PLAYER, 'autoPause')[0]?.reason).toMatch(/election held/);
    const major = single(kept, electionNext(), 'major');
    expect(texts(major).some((x) => /election held/.test(x))).toBe(true);
    expect(major.of(LOCAL_PLAYER, 'autoPause')).toHaveLength(0);
  });

  it("losing an election pauses, but not with 'off'", () => {
    const major = single(lost, electionNext(), 'major');
    expect(major.of(LOCAL_PLAYER, 'autoPause')[0]?.reason).toMatch(/You lost the election/);
    const off = single(lost, electionNext(), 'off');
    expect(texts(off).some((x) => /You lost the election/.test(x))).toBe(true);
    expect(off.of(LOCAL_PLAYER, 'autoPause')).toHaveLength(0);
    expect(off.session.speed).toBe(1);
  });

  it('opposition: winning back and losing again are announced and pause', () => {
    // Lose an election, then hold another in opposition.
    const first = single(lost, electionNext(), 'major');
    const inOpp = first.session.current!;
    expect(inOpp.oppositions.map((o) => o.nationId)).toEqual([A]);
    const again = (win: boolean) => {
      const s = cloneData({ ...inOpp, map: undefined as never });
      const next: GameState = { ...s, map: inOpp.map };
      next.nations.find((n) => n.id === A)!.parliament.nextElection = next.tick;
      const c = withBalance((c) => {
        c.balance.opposition.winMin = win ? 1 : 0;
        c.balance.opposition.winMax = win ? 1 : 0;
      });
      return single(c, packSave(header(A), next), 'major');
    };
    expect(again(true).of(LOCAL_PLAYER, 'autoPause')[0]?.reason).toMatch(/back in office/);
    expect(again(false).of(LOCAL_PLAYER, 'autoPause')[0]?.reason).toMatch(
      /lost the election again/,
    );
  });

  it('a beat stops after its 80 ms budget', () => {
    const t = setup('single');
    t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), freshState()) });
    t.clock.drift = 30;
    const start = t.session.current!.tick;
    t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 4 });
    t.clock.advance(100);
    const done = t.session.current!.tick - start;
    expect(done).toBeGreaterThan(0);
    expect(done).toBeLessThan(60);
  });

  it('pausing autosaves at most every 3 s', () => {
    const t = setup('single');
    t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), freshState()) });
    const pauseAfter = (ms: number) => {
      t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 1 });
      t.clock.advance(ms);
      t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 0 });
      return t.of(LOCAL_PLAYER, 'saveData').length;
    };
    expect(pauseAfter(3100)).toBe(1);
    expect(pauseAfter(1000)).toBe(1);
    expect(pauseAfter(2500)).toBe(2);
  });

  it('a permanent game autosaves to its own slot, and never after the fall', () => {
    const t = setup('single');
    t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), freshState()) });
    t.session.handle(LOCAL_PLAYER, { type: 'takeOver', nationId: A, permanent: true });
    t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 1 });
    t.clock.advance(3100);
    t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 0 });
    const save = t.of(LOCAL_PLAYER, 'saveData').at(-1)!;
    expect(save).toMatchObject({ id: 'permanent', header: { mode: 'permanent' } });

    const content = withBalance((c) => (c.balance.leaders.assassinBase = 1e6));
    const u = setup('single', { content });
    u.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), freshState()) });
    u.session.handle(LOCAL_PLAYER, { type: 'takeOver', nationId: A, permanent: true });
    u.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 1 });
    u.clock.advance(100);
    expect(u.of(LOCAL_PLAYER, 'autoPause')).toHaveLength(1);
    expect(u.of(LOCAL_PLAYER, 'saveData')).toHaveLength(0);
  });

  it('after the fall, actions get a refusal and the old nation no longer pauses the game', () => {
    const content = withBalance((c) => (c.balance.leaders.assassinBase = 1e6));
    const t = setup('single', { content });
    t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), freshState()) });
    t.session.handle(LOCAL_PLAYER, { type: 'takeOver', nationId: A });
    t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 1 });
    t.clock.advance(100);
    t.session.handle(LOCAL_PLAYER, {
      type: 'actions',
      actions: [{ type: 'setTaxRate', nationId: A, taxRate: 0.3 }],
    });
    expect(t.of(LOCAL_PLAYER, 'outcomes').at(-1)!.outcomes[0]).toMatchObject({
      ok: false,
      reason: 'your rule is over',
    });
    // Watching on: the former nation's events no longer reach the inbox.
    const before = texts(t).length;
    t.session.handle(LOCAL_PLAYER, { type: 'settings', autoPause: 'off' });
    t.session.handle(LOCAL_PLAYER, { type: 'speed', speed: 1 });
    t.clock.advance(500);
    expect(
      texts(t)
        .slice(before)
        .some((x) => /^Event:|assassinated/.test(x)),
    ).toBe(false);
  });

  it('a save made after the fall loads as a fallen game', () => {
    const fallen = freshState((s) => {
      s.gameOvers.push({ nationId: A, cause: 'coup', tick: s.tick });
    });
    const t = setup('single');
    t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), fallen) });
    t.session.handle(LOCAL_PLAYER, {
      type: 'actions',
      actions: [{ type: 'setTaxRate', nationId: A, taxRate: 0.3 }],
    });
    expect(t.of(LOCAL_PLAYER, 'outcomes').at(-1)!.outcomes[0]!.ok).toBe(false);
  });
});

describe('inbox per player', () => {
  it('a scandal in the government you oppose is announced and pauses', () => {
    const s = freshState((s) => {
      s.oppositions.push({
        nationId: A,
        leader: cloneData(s.nations[0]!.leader),
        sinceTick: 0,
        support: 0.4,
        politicalCapital: 20,
        deals: [],
        lastExposeTick: -1e9,
        lastConfidenceTick: -1e9,
        opposed: {},
        lost: 0,
        backlashes: [],
      });
    });
    const template = defaultContent.balance.opposition.scandalTemplates[0]!;
    const news = inboxFor(
      s,
      s,
      [{ type: 'eventPending', notice: { nationId: A, template, major: true } } as never],
      A,
    );
    expect(news.items.map((i) => i.text).join('\n')).toMatch(/Scandal in the government/);
    expect(news.pauseReason).not.toBeNull();
  });

  it('in opposition the old nation sends no decision notices, offers or attack alerts', () => {
    const shadow = (s: GameState): void => {
      s.oppositions.push({
        nationId: B,
        leader: cloneData(s.nations[1]!.leader),
        sinceTick: 0,
        support: 0.4,
        politicalCapital: 20,
        deals: [],
        lastExposeTick: -1e9,
        lastConfidenceTick: -1e9,
        opposed: {},
        lost: 0,
        backlashes: [],
      });
    };
    const prev = freshState(shadow);
    const next = freshState((s) => {
      shadow(s);
      s.wars.push({ id: 'w-test', attacker: A, defender: B } as GameState['wars'][number]);
      s.nations.find((n) => n.id === B)!.diplomacy.offers.push({ uid: 'o1', from: A } as never);
    });
    expect(playerRules(next, B)).toBe(false);
    expect(playerRules(next, A)).toBe(true);
    expect(playerRules(next, null)).toBe(false);
    const news = inboxFor(
      prev,
      next,
      [{ type: 'eventPending', notice: { nationId: B, template: 'x', major: true } } as never],
      B,
    );
    const text = news.items.map((i) => i.text).join('\n');
    expect(text).not.toMatch(/Event:|offers a treaty/);
    expect(text).toMatch(/declared war/);
    expect(news.pauseReason).not.toMatch(/attacked/);
  });

  it('coup warnings reach only the threatened ruler', () => {
    const s = freshState();
    const events = [
      { type: 'coupWarning', nationId: A, stage: 2, plotter: 'General X' },
      { type: 'coupFailed', nationId: A, plotter: null },
    ] as never[];
    const mine = inboxFor(s, s, events, A);
    expect(mine.items.map((i) => i.text).join('\n')).toMatch(/General X[\s\S]*crushed/);
    expect(mine.pauseReason).toMatch(/coup plot/);
    expect(inboxFor(s, s, events, B).items).toEqual([]);
  });

  it('a war declared on you pauses with an attack notice; a spectator hears of it too', () => {
    const prev = freshState();
    const next = freshState((s) => {
      s.wars.push({ id: 'w-test', attacker: A, defender: B } as GameState['wars'][number]);
    });
    const victim = inboxFor(prev, next, [], B);
    expect(victim.pauseReason).toMatch(/You are being attacked/);
    const watcher = inboxFor(prev, next, [], null);
    expect(watcher.items.map((i) => i.text)).toEqual(victim.items.map((i) => i.text));
    expect(watcher.pauseReason).not.toMatch(/attacked/);
  });
});

describe('multiplayer session', () => {
  it('starts paused; unpausing needs everyone ready and then a countdown', () => {
    const t = room();
    expect(t.session.speed).toBe(0);
    t.session.handle('p1', { type: 'ready', ready: true });
    t.clock.advance(2000);
    expect(t.session.speed).toBe(0);
    expect(t.lobby('p2').countdownMs).toBeNull();
    t.session.handle('p2', { type: 'ready', ready: true });
    expect(t.lobby('p1').countdownMs).toBe(500);
    t.clock.advance(499);
    expect(t.session.speed).toBe(0);
    t.clock.advance(1);
    expect(t.session.speed).toBe(2);
    expect(t.lobby('p1').started).toBe(true);
    expect(t.lobby('p1').players.every((p) => !p.ready)).toBe(true);
  });

  it('any pause cancels the countdown and clears ready flags', () => {
    const t = room();
    readyAll(t, ['p1', 'p2']);
    t.clock.advance(300);
    t.session.handle('p2', { type: 'speed', speed: 0 });
    expect(t.lobby('p1').countdownMs).toBeNull();
    expect(t.lobby('p1').players.some((p) => p.ready)).toBe(false);
    t.clock.advance(1000);
    expect(t.session.speed).toBe(0);
  });

  it('anyone can pause a running game', () => {
    const t = room();
    readyAll(t, ['p1', 'p2']);
    t.clock.advance(500);
    const tick = t.session.current!.tick;
    t.clock.advance(200);
    expect(t.session.current!.tick).toBeGreaterThan(tick);
    t.session.handle('p1', { type: 'speed', speed: 0 });
    const paused = t.session.current!.tick;
    t.clock.advance(1000);
    expect(t.session.current!.tick).toBe(paused);
  });

  it('runs at the lowest speed asked for among connected players', () => {
    const t = room();
    t.session.handle('p1', { type: 'speed', speed: 4 });
    t.session.handle('p2', { type: 'speed', speed: 3 });
    readyAll(t, ['p1', 'p2']);
    t.clock.advance(500);
    expect(t.session.speed).toBe(3);
    const tick = t.session.current!.tick;
    t.clock.advance(100);
    expect(t.session.current!.tick).toBe(tick + 20);
    t.session.handle('p1', { type: 'speed', speed: 1 });
    expect(t.session.speed).toBe(1);
    expect(t.lobby('p2').speed).toBe(1);
    // A disconnected player's wish no longer counts.
    t.session.disconnect('p1');
    expect(t.session.speed).toBe(3);
  });

  it('a major event for a human drops everyone to the slowest speed instead of pausing', () => {
    const t = room();
    t.session.handle('p1', { type: 'speed', speed: 4 });
    t.session.handle('p2', { type: 'speed', speed: 3 });
    readyAll(t, ['p1', 'p2']);
    t.clock.advance(500);
    // Run until the world throws a major event at a player (deterministic for this seed).
    for (let i = 0; i < 200 && t.session.speed !== 1; i++) t.clock.advance(100);
    expect(t.session.speed).toBe(1);
    expect(t.lobby('p1').speed).toBe(1);
    expect(t.lobby('p2').speed).toBe(1);
    expect(t.of('p1', 'autoPause')).toHaveLength(0);
  });

  it('never auto-pauses; a fallen player becomes a spectator and may take an AI nation', () => {
    const content = sureAssassins();
    const t = room({ content });
    const s = t.session;
    // A runs an assassination on B (neighbours) with a full network: B falls, the game goes on.
    const st = s.current!;
    const a = st.nations.find((n) => n.id === A)!;
    a.intel.network[B] = 1;
    a.resources.politicalCapital = 50;
    a.resources.treasury = 1000;
    readyAll(t, ['p1', 'p2']);
    t.clock.advance(500);
    s.handle('p1', {
      type: 'actions',
      actions: [{ type: 'runOperation', nationId: A, op: 'assassinate', target: B }],
    });
    expect(t.of('p1', 'outcomes').at(-1)!.outcomes[0]!.ok).toBe(true);
    const bo = t.lobby('p1').players.find((p) => p.id === 'p2')!;
    expect(bo.nationId).toBeNull();
    expect(bo.fallen).toMatchObject({ nationId: B, cause: 'assassination' });
    expect(t.of('p2', 'inbox').flatMap((m) => m.items.map((i) => i.text))).toContain(
      'You have been assassinated. Your rule is over.',
    );
    expect(s.current!.nations.find((n) => n.id === B)!.aiControlled).toBe(true);
    expect(t.of('p1', 'autoPause')).toHaveLength(0);
    expect(s.speed).toBe(2);
    // Taking over a nation nobody holds.
    const free = s.current!.nations.find((n) => n.id !== A && n.id !== B)!;
    s.handle('p2', { type: 'claim', nationId: A });
    expect(t.of('p2', 'error').at(-1)!.message).toMatch(/held by Ana/);
    s.handle('p2', { type: 'claim', nationId: free.id });
    expect(t.lobby('p2').players.find((p) => p.id === 'p2')!.nationId).toBe(free.id);
    expect(s.current!.nations.find((n) => n.id === free.id)!.aiControlled).toBe(false);
  });

  it('rejects actions for a nation the player does not hold', () => {
    const t = room();
    t.session.handle('p1', {
      type: 'actions',
      actions: [
        { type: 'setTaxRate', nationId: B, taxRate: 0.3 },
        { type: 'setTaxRate', nationId: A, taxRate: 0.3 },
      ],
    });
    const out = t.of('p1', 'outcomes').at(-1)!.outcomes;
    expect(out.find((o) => o.action.nationId === B)).toMatchObject({
      ok: false,
      reason: 'not your nation',
    });
    expect(out.find((o) => o.action.nationId === A)!.ok).toBe(true);
    expect(t.session.current!.nations.find((n) => n.id === B)!.policy.taxRate).not.toBe(0.3);
  });

  it('a disconnected nation runs untouched for the grace period, then the AI covers until reconnect', () => {
    const t = room();
    t.session.disconnect('p2');
    t.clock.advance(999);
    expect(t.session.current!.nations.find((n) => n.id === B)!.aiControlled).toBe(false);
    t.clock.advance(1);
    expect(t.session.current!.nations.find((n) => n.id === B)!.aiControlled).toBe(true);
    expect(t.lobby('p1').players.find((p) => p.id === 'p2')!.aiCovering).toBe(true);
    t.session.connect('p2', 'Bo');
    expect(t.session.current!.nations.find((n) => n.id === B)!.aiControlled).toBe(false);
    const me = t.lobby('p2').players.find((p) => p.id === 'p2')!;
    expect(me).toMatchObject({ nationId: B, aiCovering: false, connected: true });
    expect(t.of('p2', 'world').at(-1)!.playerId).toBe(B);
  });

  it('pauses when everyone has left', () => {
    const t = room();
    readyAll(t, ['p1', 'p2']);
    t.clock.advance(500);
    t.session.disconnect('p1');
    expect(t.session.speed).toBe(2);
    t.session.disconnect('p2');
    expect(t.session.speed).toBe(0);
  });

  it('host saves keep the seats, and loading gives players their nations back', () => {
    const files: { id: string; text: string; header: SaveHeader }[] = [];
    const t = room({ writeSave: (id, text, h) => files.push({ id, text, header: h }) });
    t.session.handle('p1', { type: 'save', id: 'mine', label: 'Mine', kind: 'manual' });
    expect(files).toHaveLength(1);
    expect(files[0]!.header.multiplayer!.players).toEqual([
      { id: 'p1', name: 'Ana', nationId: A },
      { id: 'p2', name: 'Bo', nationId: B },
    ]);
    const u = setup('multi');
    u.session.load(files[0]!.text);
    u.session.connect('p2', 'Bo');
    expect(u.lobby('p2').players.find((p) => p.id === 'p2')!.nationId).toBe(B);
    expect(u.lobby('p2').started).toBe(true);
    // p1 has not come back: after the grace period the AI covers for them.
    u.clock.advance(1000);
    expect(u.lobby('p2').players.find((p) => p.id === 'p1')!.aiCovering).toBe(true);
  });

  it('refuses world changes from players', () => {
    const t = room();
    t.session.handle('p1', { type: 'generate', seed: 1, nations: 4 });
    expect(t.of('p1', 'error').at(-1)!.message).toMatch(/host decides/);
  });
});

/** A saved two-seat room (p1 on A, p2 on B) whose state `change` prepares, loaded with nobody connected. */
function loadedRoom(change: (s: GameState) => void, extra: Partial<SessionOptions> = {}) {
  const t = setup('multi', extra);
  const s = freshState((s) => {
    for (const id of [A, B]) s.nations.find((n) => n.id === id)!.aiControlled = false;
    change(s);
  });
  const seats = {
    room: 'ABCD',
    players: [
      { id: 'p1', name: 'Ana', nationId: A },
      { id: 'p2', name: 'Bo', nationId: B },
    ],
  };
  t.session.load(packSave(header('', { multiplayer: seats }), s));
  return t;
}

const nationOf = (t: ReturnType<typeof setup>, id: string) =>
  t.session.current!.nations.find((n) => n.id === id)!;

describe('multiplayer readiness edge cases', () => {
  it('a player joining during the countdown cancels it; the unready one leaving starts it', () => {
    const t = room();
    readyAll(t, ['p1', 'p2']);
    t.session.connect('p3', 'Cy');
    expect(t.lobby('p1').countdownMs).toBeNull();
    t.clock.advance(1000);
    expect(t.session.speed).toBe(0);
    t.session.disconnect('p3');
    expect(t.lobby('p1').countdownMs).toBe(500);
    t.clock.advance(500);
    expect(t.session.speed).toBe(2);
  });

  it('spectators must be ready too, and a room of spectators can start', () => {
    const t = room();
    t.session.connect('p3', 'Cy');
    readyAll(t, ['p1', 'p2']);
    t.clock.advance(1000);
    expect(t.session.speed).toBe(0);
    readyAll(t, ['p3']);
    t.clock.advance(500);
    expect(t.session.speed).toBe(2);

    const u = setup('multi');
    u.session.load(packSave(header(''), freshState()));
    u.session.connect('s1', 'Watcher');
    readyAll(u, ['s1']);
    u.clock.advance(500);
    expect(u.session.speed).toBe(2);
  });
});

describe('multiplayer load and AI cover', () => {
  it('a seat saved while the AI covered gets its nation back on reconnect', () => {
    const t = loadedRoom((s) => {
      const b = s.nations.find((n) => n.id === B)!;
      b.aiControlled = true;
      b.aiCover = true;
    });
    t.session.connect('p2', 'Bo');
    expect(nationOf(t, B)).toMatchObject({ aiControlled: false, aiCover: false });
    expect(t.lobby('p2').players.find((p) => p.id === 'p2')!.aiCovering).toBe(false);
  });

  it('loading hands nations nobody holds to the AI, so they can be claimed', () => {
    const t = setup('multi');
    const s = freshState((s) => (s.nations.find((n) => n.id === A)!.aiControlled = false));
    t.session.load(packSave(header(A), s));
    expect(nationOf(t, A).aiControlled).toBe(true);
    t.session.connect('p1', 'Ana');
    t.session.handle('p1', { type: 'claim', nationId: A });
    expect(t.lobby('p1').players[0]!.nationId).toBe(A);
  });

  it('a browser load of a host save gives the other seats to the AI', () => {
    const t = setup('single');
    const s = freshState((s) => {
      for (const id of [A, B]) s.nations.find((n) => n.id === id)!.aiControlled = false;
    });
    t.session.handle(LOCAL_PLAYER, { type: 'load', text: packSave(header(A), s) });
    expect(nationOf(t, A).aiControlled).toBe(false);
    expect(nationOf(t, B).aiControlled).toBe(true);
  });

  it('a coup while the AI covers is that player’s fall, not a nation to reclaim', () => {
    const content = cloneData(defaultContent);
    content.balance.leaders.assassinBase = 1e6;
    const t = loadedRoom(
      (s) => {
        const b = s.nations.find((n) => n.id === B)!;
        b.aiControlled = true;
        b.aiCover = true;
      },
      { content },
    );
    t.session.connect('p1', 'Ana');
    // Ana releases her nation so only Bo's covered nation can fall to the assassins.
    t.session.handle('p1', { type: 'release' });
    readyAll(t, ['p1']);
    t.clock.advance(600);
    const bo = t.lobby('p1').players.find((p) => p.id === 'p2')!;
    expect(bo.fallen).toMatchObject({ nationId: B, cause: 'assassination' });
    expect(bo.nationId).toBeNull();
    t.session.connect('p2', 'Bo');
    expect(nationOf(t, B)).toMatchObject({ aiControlled: true, aiCover: false });
  });
});

describe('multiplayer opposition seats', () => {
  /** p1 was voted out in A (opposition), p2 plays B. */
  function opposition(extra: Partial<SessionOptions> = {}) {
    return loadedRoom((s) => {
      const a = s.nations.find((n) => n.id === A)!;
      a.aiControlled = true;
      a.government = 'democracy';
      a.parliament.nextElection = s.tick + 40;
      s.oppositions.push({
        nationId: A,
        leader: cloneData(a.leader),
        sinceTick: s.tick,
        support: 1,
        politicalCapital: 30,
        deals: [],
        lastExposeTick: -1e9,
        lastConfidenceTick: -1e9,
        opposed: {},
        lost: 0,
        backlashes: [],
      });
    }, extra);
  }

  it('in opposition only opposition actions are accepted', () => {
    const t = opposition();
    t.session.connect('p1', 'Ana');
    t.session.handle('p1', {
      type: 'actions',
      actions: [
        { type: 'setTaxRate', nationId: A, taxRate: 0.3 },
        { type: 'campaign', nationId: A },
      ],
    });
    const out = t.of('p1', 'outcomes').at(-1)!.outcomes;
    expect(out.find((o) => o.action.type === 'setTaxRate')).toMatchObject({
      ok: false,
      reason: 'you are in opposition',
    });
    expect(out.find((o) => o.action.type === 'campaign')!.ok).toBe(true);
  });

  it('giving up the nation ends the opposition', () => {
    const t = opposition();
    t.session.connect('p1', 'Ana');
    t.session.handle('p1', { type: 'release' });
    expect(t.session.current!.oppositions).toEqual([]);
  });

  it('an absent opposition leader who wins the election back is covered by the AI after the grace period', () => {
    const content = cloneData(defaultContent);
    content.balance.opposition.winMin = 1;
    content.balance.opposition.winMax = 1;
    content.balance.leaders.coupBase = 0;
    content.balance.leaders.assassinBase = 0;
    const t = opposition({ content });
    t.session.connect('p2', 'Bo');
    readyAll(t, ['p2']);
    // The first grace period ends (t = 1000 ms) while A is still the AI's: nothing to cover.
    t.clock.advance(1100);
    expect(t.session.current!.oppositions).toHaveLength(1);
    // The election comes about 40 ticks after the start (t = 1300 ms): won back, A is human again.
    t.clock.advance(400);
    expect(t.session.current!.oppositions).toEqual([]);
    expect(nationOf(t, A).aiControlled).toBe(false);
    t.clock.advance(1100);
    expect(nationOf(t, A)).toMatchObject({ aiControlled: true, aiCover: true });
    expect(t.lobby('p2').players.find((p) => p.id === 'p1')!.aiCovering).toBe(true);
  });
});

describe('AI cover follows the sim', () => {
  it('covered, voted out, wins back while away: the seat is covered again after the grace period', () => {
    const content = cloneData(defaultContent);
    content.balance.leaders.electionReplaceChance = 1e6;
    content.balance.leaders.coupBase = 0;
    content.balance.leaders.assassinBase = 0;
    content.balance.opposition.winMin = 1;
    content.balance.opposition.winMax = 1;
    const t = loadedRoom(
      (s) => {
        const b = s.nations.find((n) => n.id === B)!;
        b.aiControlled = true;
        b.aiCover = true;
        b.government = 'democracy';
        b.parliament.nextElection = s.tick + 5;
      },
      { content },
    );
    t.session.connect('p1', 'Ana');
    t.session.handle('p1', { type: 'release' });
    readyAll(t, ['p1']);
    t.clock.advance(700);
    // Voted out while away: the cover has ended and Bo leads the opposition.
    expect(t.session.current!.oppositions.map((o) => o.nationId)).toEqual([B]);
    expect(nationOf(t, B).aiCover).toBe(false);
    expect(t.lobby('p1').players.find((p) => p.id === 'p2')!.aiCovering).toBe(false);
    // The next election is won back while Bo is still away.
    nationOf(t, B).parliament.nextElection = t.session.current!.tick;
    t.clock.advance(200);
    expect(t.session.current!.oppositions).toEqual([]);
    expect(nationOf(t, B).aiControlled).toBe(false);
    t.clock.advance(1100);
    expect(nationOf(t, B)).toMatchObject({ aiControlled: true, aiCover: true });
    expect(t.lobby('p1').players.find((p) => p.id === 'p2')!.aiCovering).toBe(true);
    t.session.connect('p2', 'Bo');
    expect(nationOf(t, B)).toMatchObject({ aiControlled: false, aiCover: false });
  });
});
