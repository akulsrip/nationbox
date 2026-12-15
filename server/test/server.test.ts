import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { FromServer, Lobby, Snapshot, ToServer } from '@nationbox/session';
import { startHost } from '../src/host';
import type { Host } from '../src/host';

/** A test client: every message it got, and a way to wait for the next matching one. */
class Client {
  readonly ws: WebSocket;
  readonly got: FromServer[] = [];
  private waiters: { test: (m: FromServer) => boolean; done: (m: FromServer) => void }[] = [];

  constructor(port: number) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.on('message', (data) => {
      const m = JSON.parse(data.toString()) as FromServer;
      this.got.push(m);
      for (const w of [...this.waiters]) {
        if (w.test(m)) {
          this.waiters = this.waiters.filter((x) => x !== w);
          w.done(m);
        }
      }
    });
  }

  open(): Promise<void> {
    return new Promise((done, fail) => {
      this.ws.once('open', () => done());
      this.ws.once('error', fail);
    });
  }

  send(m: ToServer): void {
    this.ws.send(JSON.stringify(m));
  }

  /** Wait for the next matching message. */
  wait<T extends FromServer>(test: (m: FromServer) => m is T, ms?: number): Promise<T>;
  wait(test: (m: FromServer) => boolean, ms?: number): Promise<FromServer>;
  wait(test: (m: FromServer) => boolean, ms = 8000): Promise<FromServer> {
    return new Promise((done, fail) => {
      const timer = setTimeout(
        () => fail(new Error(`timed out; got ${this.got.map((m) => m.type).join(',')}`)),
        ms,
      );
      this.waiters.push({
        test,
        done: (m) => {
          clearTimeout(timer);
          done(m);
        },
      });
    });
  }

  lobby(test: (l: Lobby) => boolean): Promise<Lobby> {
    return this.wait((m) => m.type === 'lobby' && test(m.lobby)).then(
      (m) => (m as { lobby: Lobby }).lobby,
    );
  }

  snapshot(test: (s: Snapshot) => boolean): Promise<Snapshot> {
    return this.wait((m) => m.type === 'snapshot' && test(m.snapshot)).then(
      (m) => (m as { snapshot: Snapshot }).snapshot,
    );
  }

  close(): Promise<void> {
    return new Promise((done) => {
      if (this.ws.readyState === WebSocket.CLOSED) return done();
      this.ws.once('close', () => done());
      this.ws.close();
    });
  }
}

async function joinRoom(port: number, name: string, token?: string) {
  const c = new Client(port);
  await c.open();
  const welcome = c.wait((m) => m.type === 'welcome');
  const world = c.wait((m) => m.type === 'world');
  c.send({ type: 'hello', room: 'TEST', name, ...(token ? { token } : {}) });
  const w = (await welcome) as Extract<FromServer, { type: 'welcome' }>;
  const wd = (await world) as Extract<FromServer, { type: 'world' }>;
  return { c, playerId: w.playerId, token: w.token, world: wd };
}

let host: Host;
let webRoot: string;
let savesDir: string;

beforeAll(async () => {
  webRoot = mkdtempSync(join(tmpdir(), 'nationbox-web-'));
  savesDir = mkdtempSync(join(tmpdir(), 'nationbox-saves-'));
  writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>NationBox</title>');
  host = await startHost({
    port: 0,
    host: '127.0.0.1',
    room: 'TEST',
    seed: 42,
    nations: 4,
    webRoot,
    savesDir,
    graceMs: 400,
    countdownMs: 50,
    snapshotMs: 50,
  });
});

afterAll(async () => {
  await host.close();
});

describe('LAN host', () => {
  it('serves the web app, falling back to index.html for app paths', async () => {
    const res = await fetch(`http://127.0.0.1:${host.port}/?join=TEST`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('NationBox');
    const deep = await fetch(`http://127.0.0.1:${host.port}/some/where`);
    expect(await deep.text()).toContain('NationBox');
  });

  it('refuses a wrong room code', async () => {
    const c = new Client(host.port);
    await c.open();
    const rejected = c.wait((m) => m.type === 'rejected');
    c.send({ type: 'hello', room: 'NOPE', name: 'X' });
    expect(((await rejected) as { reason: string }).reason).toMatch(/No room NOPE/);
    await c.close();
  });

  it('survives an oversized frame and ignores badly typed messages', async () => {
    const bad = await joinRoom(host.port, 'Bad', undefined);
    const good = await joinRoom(host.port, 'Good', undefined);
    // Wrong field types are dropped: "yes" is not a Ready.
    bad.c.send({ type: 'ready', ready: 'yes' } as never);
    const complaint = bad.c.wait((m) => m.type === 'error');
    bad.c.send({ type: 'claim', nationId: 42 } as never);
    expect(((await complaint) as { message: string }).message).toMatch(/malformed/);
    // More than the 1 MiB limit: the host drops this socket, nothing else.
    const closed = new Promise((done) => bad.c.ws.once('close', done));
    bad.c.ws.send('x'.repeat(1_100_000));
    await closed;
    const lobby = await good.c.lobby((l) =>
      l.players.some((p) => p.id === bad.playerId && !p.connected),
    );
    expect(lobby.players.find((p) => p.id === bad.playerId)).toMatchObject({
      ready: false,
      nationId: null,
    });
    // The host still answers.
    const other = await joinRoom(host.port, 'Later', undefined);
    expect(other.world.snapshot.nations.length).toBeGreaterThan(0);
    await other.c.close();
    await good.c.close();
  });

  it('plays a two-player game: claims, own actions only, shared ticks, AI cover and reconnect', async () => {
    const ana = await joinRoom(host.port, 'Ana');
    const bo = await joinRoom(host.port, 'Bo');
    const nations = ana.world.snapshot.nations;
    const [A, B] = [nations[0]!.id, nations[1]!.id];

    ana.c.send({ type: 'claim', nationId: A });
    bo.c.send({ type: 'claim', nationId: B });
    const claimed = await ana.c.lobby(
      (l) => l.players.filter((p) => p.nationId !== null).length === 2,
    );
    expect(claimed.players.filter((p) => p.nationId).map((p) => [p.name, p.nationId])).toEqual([
      ['Ana', A],
      ['Bo', B],
    ]);
    // Somebody else's nation cannot be claimed.
    const err = bo.c.wait((m) => m.type === 'error');
    bo.c.send({ type: 'claim', nationId: A });
    expect(((await err) as { message: string }).message).toMatch(/held by Ana/);

    // Actions: your own nation works, a foreign one is refused.
    const outcomes = ana.c.wait((m) => m.type === 'outcomes');
    ana.c.send({
      type: 'actions',
      actions: [
        { type: 'setTaxRate', nationId: A, taxRate: 0.3 },
        { type: 'setTaxRate', nationId: B, taxRate: 0.31 },
      ],
    });
    const out = ((await outcomes) as Extract<FromServer, { type: 'outcomes' }>).outcomes;
    expect(out.find((o) => o.action.nationId === A)!.ok).toBe(true);
    expect(out.find((o) => o.action.nationId === B)).toMatchObject({
      ok: false,
      reason: 'not your nation',
    });

    // Everyone ready: a countdown, then the shared clock runs and both see the same ticks.
    const start = ana.world.snapshot.tick;
    const running = ana.c.lobby((l) => l.started && l.speed > 0);
    ana.c.send({ type: 'ready', ready: true });
    bo.c.send({ type: 'ready', ready: true });
    await running;
    await Promise.all([
      ana.c.snapshot((s) => s.tick > start + 5),
      bo.c.snapshot((s) => s.tick > start + 5),
    ]);
    const ticks = (c: Client) =>
      c.got.flatMap((m) => (m.type === 'snapshot' ? [m.snapshot.tick] : []));
    const shared = ticks(ana.c).filter((t) => t > start && ticks(bo.c).includes(t));
    expect(shared.length).toBeGreaterThan(0);
    // Each player's view is about their own nation.
    const last = (c: Client) =>
      (c.got.filter((m) => m.type === 'snapshot').at(-1) as { snapshot: Snapshot }).snapshot;
    expect(last(ana.c).view?.nationId).toBe(A);
    expect(last(bo.c).view?.nationId).toBe(B);
    expect(last(ana.c).nations.find((n) => n.id === B)!.policy.taxRate).not.toBe(0.31);

    // Bo drops: the nation runs untouched for the grace period, then the AI covers.
    await bo.c.close();
    const covered = await ana.c.lobby((l) =>
      l.players.some((p) => p.id === bo.playerId && p.aiCovering),
    );
    expect(covered.players.find((p) => p.id === bo.playerId)!.connected).toBe(false);
    await ana.c.snapshot((s) => s.nations.find((n) => n.id === B)!.aiControlled);

    // Bo comes back with the same token and gets the seat and the nation back.
    const seatBack = ana.c.lobby((l) =>
      l.players.some((p) => p.id === bo.playerId && p.connected && !p.aiCovering),
    );
    const back = await joinRoom(host.port, 'Bo', bo.token);
    expect(back.playerId).toBe(bo.playerId);
    expect(back.world.playerId).toBe(B);
    const seat = await seatBack;
    expect(seat.players.find((p) => p.id === bo.playerId)!.nationId).toBe(B);
    // A reconnect does not stop the clock; a pause does. Saving on the host writes a file.
    back.c.send({ type: 'speed', speed: 0 });
    await ana.c.lobby((l) => l.speed === 0);
    back.c.send({ type: 'save', id: 'manual', label: 'Test save', kind: 'manual' });
    await ana.c.wait((m) => m.type === 'saveStatus');
    await new Promise((r) => setTimeout(r, 200));
    expect(readdirSync(savesDir)).toContain('TEST-manual.json');
    // A failed write (here a folder is in the way) leaves no temporary file behind.
    mkdirSync(join(savesDir, 'TEST-blocked.json'));
    back.c.send({ type: 'save', id: 'blocked', label: 'Blocked', kind: 'manual' });
    await new Promise((r) => setTimeout(r, 300));
    expect(readdirSync(savesDir).filter((f) => f.endsWith('.tmp'))).toEqual([]);

    await ana.c.close();
    await back.c.close();
  });
});
