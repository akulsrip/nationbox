import type { FromServer, ToServer, ToSession } from './protocol';

/**
 * How the page talks to a game session: a Web Worker in this tab (single-player) or a WebSocket to
 * a LAN host (multiplayer). Both carry the same session messages.
 */
export interface Transport {
  post(m: ToSession): void;
  close(): void;
}

export interface TransportEvents {
  message(m: FromServer): void;
  /** The connection ended (multiplayer only): the host stopped, the network dropped, or a refusal. */
  closed?(reason: string): void;
}

export function workerTransport(on: TransportEvents): Transport {
  const w = new Worker(new URL('./worker/simWorker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<FromServer>) => on.message(e.data);
  return { post: (m) => w.postMessage(m), close: () => w.terminate() };
}

export interface JoinInfo {
  room: string;
  name: string;
  /** Lets one browser hold several seats (`&seat=2`); each seat keeps its own token. */
  seat?: string;
}

const tokenKey = (j: JoinInfo): string =>
  `nationbox-token-${j.room.toUpperCase()}${j.seat ? `-${j.seat}` : ''}`;

/** The socket of the host that served this page (`/ws`, proxied by Vite in development). */
export function socketTransport(join: JoinInfo, on: TransportEvents): Transport {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${window.location.host}/ws`);
  let closedByUs = false;
  let refusal: string | null = null;
  ws.onopen = () => {
    const token = window.localStorage.getItem(tokenKey(join));
    const hello: ToServer = {
      type: 'hello',
      room: join.room,
      name: join.name,
      ...(token ? { token } : {}),
    };
    ws.send(JSON.stringify(hello));
  };
  ws.onmessage = (e: MessageEvent<string>) => {
    const m = JSON.parse(e.data) as FromServer;
    if (m.type === 'welcome') window.localStorage.setItem(tokenKey(join), m.token);
    if (m.type === 'rejected') refusal = m.reason;
    on.message(m);
  };
  ws.onclose = (e) => {
    if (closedByUs) return;
    on.closed?.(
      refusal ??
        (e.code === 4001
          ? 'This seat was opened in another tab.'
          : 'The connection to the host was lost (the host stopped or the network dropped).'),
    );
  };
  return {
    post: (m) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
    },
    close: () => {
      closedByUs = true;
      ws.close();
    },
  };
}
