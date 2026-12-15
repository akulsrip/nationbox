import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import type { ToServer } from '@nationbox/session';
import { Room, randomRoomCode } from './room';
import type { RoomOptions } from './room';

export const DEFAULT_PORT = 5174;

export interface HostOptions {
  /** TCP port (0 picks a free one). Default 5174. */
  port?: number;
  /** Interface to listen on. Default all (0.0.0.0) so the LAN can join. */
  host?: string;
  /** Built web app (web/dist) to serve, or null to serve only the WebSocket. */
  webRoot?: string | null;
  /** Room code; random 4 letters by default. */
  room?: string;
  /** A fresh world: seed, nation count and start year. Ignored when `loadText` is given. */
  seed?: number;
  nations?: number;
  startYear?: number;
  /** Text of a save file to continue (multiplayer saves bring their seats). */
  loadText?: string;
  savesDir?: string | null;
  /** Ping sockets this often and drop those that miss a pong (sleeping laptops, lost Wi-Fi). */
  heartbeatMs?: number;
  graceMs?: number;
  countdownMs?: number;
  snapshotMs?: number;
  log?: (line: string) => void;
}

export interface Host {
  port: number;
  room: Room;
  close(): Promise<void>;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

/** Serve a file from the built web app; unknown paths get index.html (the app reads `?join=`). */
async function serveStatic(root: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://host');
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
  let file = resolve(root, rel);
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  const info = await stat(file).catch(() => null);
  if (!info || info.isDirectory()) file = join(root, 'index.html');
  const index = await stat(file).catch(() => null);
  if (!index) {
    res
      .writeHead(503, { 'content-type': 'text/plain; charset=utf-8' })
      .end('The web app is not built. Run `pnpm web:build` (or start with `pnpm host`).');
    return;
  }
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600',
  });
  const stream = createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

/** Start the LAN host: one room, the web app over HTTP and the game over a WebSocket at /ws. */
export async function startHost(opts: HostOptions = {}): Promise<Host> {
  const log = opts.log ?? (() => undefined);
  const roomOpts: RoomOptions = {
    code: (opts.room ?? randomRoomCode()).toUpperCase(),
    savesDir: opts.savesDir ?? null,
    log,
  };
  if (opts.graceMs !== undefined) roomOpts.graceMs = opts.graceMs;
  if (opts.countdownMs !== undefined) roomOpts.countdownMs = opts.countdownMs;
  if (opts.snapshotMs !== undefined) roomOpts.snapshotMs = opts.snapshotMs;
  const room = new Room(roomOpts);
  if (opts.loadText !== undefined) room.session.load(opts.loadText);
  else room.session.generate(opts.seed ?? 42, opts.nations ?? 6, opts.startYear);

  const webRoot = opts.webRoot ? resolve(opts.webRoot) : null;
  const http = createServer((req, res) => {
    if (!webRoot) {
      res.writeHead(404).end('This host serves only the game socket at /ws.');
      return;
    }
    serveStatic(webRoot, req, res).catch(() => res.writeHead(500).end());
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 1 << 20,
    // Snapshots are large JSON; fast compression keeps the host's CPU free for the sim.
    perMessageDeflate: { zlibDeflateOptions: { level: 1 }, threshold: 1024 },
  });
  http.on('upgrade', (req, socket, head) => {
    if (new URL(req.url ?? '/', 'http://host').pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => greet(ws));
  });

  wss.on('error', (e) => log(`socket server error: ${String(e)}`));

  // Heartbeat: a socket that does not answer a ping by the next round is dead (half-open).
  const alive = new WeakMap<WebSocket, boolean>();
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      ws.ping();
    }
  }, opts.heartbeatMs ?? 10_000);

  function greet(ws: WebSocket): void {
    // A bad frame (too big, invalid UTF-8, broken compression) must only cost that socket; the
    // close handler in the room then disconnects the player.
    ws.on('error', (e) => {
      log(`socket error: ${e.message}`);
      ws.terminate();
    });
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    // The first message must be a hello for this room.
    const timeout = setTimeout(() => ws.close(4000, 'no hello'), 10_000);
    ws.once('message', (data) => {
      clearTimeout(timeout);
      let hello: Extract<ToServer, { type: 'hello' }> | null = null;
      try {
        const m = JSON.parse(data.toString()) as ToServer;
        if (m.type === 'hello' && typeof m.room === 'string') hello = m;
      } catch {
        hello = null;
      }
      if (!hello) {
        ws.close(4000, 'expected hello');
        return;
      }
      room.join(ws, hello);
    });
  }

  await new Promise<void>((done, fail) => {
    http.once('error', fail);
    http.listen(opts.port ?? DEFAULT_PORT, opts.host ?? '0.0.0.0', () => done());
  });
  const port = (http.address() as AddressInfo).port;

  return {
    port,
    room,
    close: async () => {
      clearInterval(heartbeat);
      room.close();
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((done) => wss.close(() => done()));
      http.closeAllConnections();
      await new Promise<void>((done) => http.close(() => done()));
    },
  };
}

/** IPv4 addresses of this machine on its networks (Wi-Fi, Ethernet, VPNs such as Tailscale). */
export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  return out;
}

/** Read a save file for `loadText`. */
export function readSave(path: string): Promise<string> {
  return readFile(path, 'utf8');
}
