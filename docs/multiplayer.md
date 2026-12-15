# Local (LAN) multiplayer

Several people play one world from their own browsers: each human rules one nation, the AI runs
the rest. One computer hosts; everyone else joins with a link. No accounts, no cloud.

## Hosting and joining

```sh
pnpm host                       # build the web app, then start the host on port 5174
pnpm host -- --seed 7 --nations 8 --year 1960
pnpm host -- --load saves/ABCD-autosave.json   # continue a saved multiplayer game
pnpm host:only                  # start without rebuilding (web/dist must exist)
```

Other options: `--port`, `--room CODE`, `--saves DIR` (default `./saves`), `--grace S` (seconds before
the AI covers a disconnected player, default 60), `--countdown S` (default 10). `--help` lists them.

On start the host prints the room code and one URL per network address, e.g.
`http://192.168.1.23:5174/?join=ABCD` (and a QR code of the first one). Players open that URL,
type a name and join. The host player opens the same link (or `http://localhost:5174/?join=ABCD`).

Network notes:

- Everyone must be on the same network as the host. Guest Wi-Fi networks often isolate devices from
  each other ("client isolation"); use the main network or a phone hotspot.
- If others cannot connect, the host's firewall is the usual cause: `sudo ufw allow 5174/tcp`
  (Linux), or allow Node in the Windows/macOS firewall prompt.
- Over the internet: put everyone on a virtual LAN (Tailscale or ZeroTier; the host prints its
  Tailscale address as one of the URLs), or expose the port with a tunnel (e.g. `cloudflared
tunnel --url http://localhost:5174`). The game sends full state to every client, so only play with
  people you trust (see Known limitations).

Development: run `pnpm host:only` and `pnpm web`; Vite proxies `/ws` to port 5174, so
`http://localhost:5173/?join=ABCD` works with hot reload. `&seat=2` in the URL gives one browser a
second seat (its own token), handy for testing with two tabs.

## Architecture

- **Authoritative host.** One Node process (`server/`) runs the simulation, serves `web/dist` and a
  WebSocket on `/ws` (one port). Browsers send commands and receive snapshots, exactly like the
  single-player page talks to its Web Worker. No lockstep, no WebRTC; clients never simulate.
- **`session/` (`@nationbox/session`)** holds the `GameSession`: run loop (100 ms beat, 1/5/20/60
  ticks per beat, 80 ms budget), per-player inbox (`inboxFor`), single-player auto-pause and
  autosave, and the multiplayer rules below. It is environment-free (no DOM, no Node): clock, timers
  and message delivery are injected (`Clock`, `ManualClock` for tests). The web worker runs one in
  single-player mode; the host runs one in multiplayer mode.
- **`server/`**: `host.ts` (HTTP static files with an index.html fallback, WebSocket upgrade,
  permessage-deflate at level 1), `room.ts` (room code, sockets, tokens, save files), `main.ts`
  (command line, LAN addresses). One room per host process.
- **Identity.** On first join the host issues a random token; the browser keeps it in localStorage
  per room. The public player id is a hash of the token, so the same browser gets the same seat
  after a reload, a dropped connection or a host restart from a save.
- **Sim changes.** `GameState.gameOvers` and `GameState.oppositions` are per nation (schema v38), so
  one human's coup, assassination or electoral defeat does not touch the others. A fallen ruler's
  nation passes to the AI.

## Protocol

JSON over the socket. Types in `session/src/protocol.ts`.

- Client to host: `hello {room, name, token?}` first, then the session messages: `actions`,
  `speed` (0 pauses, 1 to 5 asks for that speed), `ready {ready}`, `claim {nationId}`, `release`,
  `save {id, label}`. `generate`, `load`, `takeOver` are single-player only and refused.
- Host to client: `welcome {playerId, token}` or `rejected {reason}`; then `world` (map, outline
  geometry, first snapshot, your nation), `lobby` (players, started, effective speed, countdown),
  `snapshot` (full state without the map plus your `view`, at most every 200 ms), `inbox` (your
  own items), `outcomes` (results of your actions), `saveStatus`, `error`.
- The host only applies actions whose `nationId` is the sender's nation; others come back as
  refused outcomes (`not your nation`). The sim validates the rest as usual.
- Snapshots are serialised once per beat for everyone, with each player's view spliced in.
  Messages that change the state trigger at most one extra snapshot per 100 ms, and a socket with
  more than 2 MB still unsent skips snapshots until it catches up.
- The host checks each message's field types (malformed ones are dropped), allows 40 messages a
  second per socket and frames up to 1 MiB; a bad frame closes only that socket. Dropped or
  malformed messages get an `error` reply (at most one a second).

## Rules (decided by the owner)

1. **Pause and start.** The game starts paused (the lobby). Anyone can pause at any time. To
   unpause, every connected player presses Ready; then a 10 s countdown runs, shown to everyone.
   Any pause, a player un-readying or a new player joining cancels it.
2. **Speed.** Each player asks for a speed; the game runs at the slowest speed asked for among
   connected players (the same five-step ladder as single-player).
3. **No auto-pause** in multiplayer. Major events go to each player's own inbox, and a major event for any human (the ones that pause single-player) drops every player's requested speed to 1x; players raise it again when ready. Single-player
   keeps its auto-pause settings.
4. **Disconnects.** A disconnected player's nation runs untouched for 60 s, then the AI covers
   for them (`aiControlled` and `aiCover` set). While covered the AI decides, but the sim still treats
   the leader as the player's: ageless, and a coup or assassination is that player's fall. When the
   player reconnects (same browser token) they get the seat and the nation back. The host pings every
   socket every 10 s and drops those that do not answer, so a sleeping laptop counts as away. If
   everyone leaves, the clock pauses.
5. **Overthrown.** A player whose rule ends in a coup or assassination becomes a spectator and may
   take over any nation that is AI-run and not held by another player (the lobby card opens).
   The game goes on for everyone. A player voted out leads the opposition of their nation as in
   single-player and keeps their seat; while in opposition the host accepts only opposition actions
   from them. Giving up a nation ("Give up") hands it to the AI and ends any opposition there. An
   absent opposition leader who wins the election back gets the grace period and then the AI's cover.
   Coup conspiracies (see docs/coups.md) work per nation: warnings and failed attempts reach only
   the threatened player and never pause the game; while the AI covers an absent player it may use
   the counter-measures, and a successful coup is still that player's fall.
6. **Saves** are on the host: an autosave every in-game year and on every pause (`saves/ROOM-autosave.json`),
   and the Save button in the Save/Load panel. Multiplayer saves keep the seats (player ids, names,
   nations); `--load` restores them and absent players get the usual grace period. A seat saved
   while the AI was covering gets its nation back on reconnect. Nations no seat holds (for example
   when loading a single-player save on the host) go to the AI and can be claimed. Players can create
   at most 20 save files per room on the host (files already in the saves folder count). A host save loaded in the browser gives the other seats'
   nations to the AI.
7. **Ironman (permanent mode) is off** in multiplayer.
8. **Menu → Leave the room** closes the connection and goes to the single-player start screen. The
   game does not pause for the others; the seat is kept as for any disconnect.

## Known limitations

- **Every client receives the full game state**, including other players' hidden details (fog of
  war is applied in the UI only). Fine for friends on a LAN; do not play with strangers.
- One room per host process; the world is chosen on the host's command line (no in-lobby
  regeneration).
- The host's CPU runs the sim for everyone; snapshots are about 300 KB of JSON before compression.
- Mid-game joiners can take any free AI nation; there is no host approval.
- Trade deals proposed by one player to another take effect without the other human agreeing (the
  sim's existing behaviour for deals with any nation).
- The heartbeat runs on the host's event loop: if the host stalls for longer than a ping round
  (10 to 20 s), live players can be dropped and must reconnect (their seat is kept).
- The WebSocket does not check the page's Origin, so any page the host's visitors open could talk to
  it; fine on a trusted LAN.

## Follow-ups

- **M6: per-player state filtering and diffs**: send each player only what their intel allows,
  and send changes instead of full snapshots. Needed before playing with strangers.
- **M7: chat** (and diplomacy messages between human players).
- In-lobby world settings, kicking players, several rooms per host.
- Ask the human target before a trade deal (or other offer) from another player takes effect.
- An Origin check on the WebSocket upgrade.
