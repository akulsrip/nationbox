# NationBox

Single-player grand-strategy sandbox (working title). The design brief and source of truth is
[CLAUDE.md](CLAUDE.md).

## Layout

| Folder     | What                                                                                      |
| ---------- | ----------------------------------------------------------------------------------------- |
| `sim/`     | `@nationbox/sim`: pure, deterministic game logic. No DOM, no Node, no deps.               |
| `cli/`     | `@nationbox/cli`: headless runner for AI-only simulations.                                |
| `web/`     | `@nationbox/web`: browser front end (Vite placeholder for now).                           |
| `session/` | `@nationbox/session`: environment-free game session (run loop, inbox, multiplayer rules). |
| `server/`  | `@nationbox/server`: LAN multiplayer host (Node + WebSocket).                             |
| `data/`    | Data-driven content (JSON).                                                               |
| `docs/`    | Per-system design docs.                                                                   |

## Setup

Requires Node 26 (LTS) and pnpm 10 (`corepack enable` picks up the pinned version).

```sh
pnpm install
pnpm check        # typecheck + lint + format check + tests
pnpm sim -- --seed 42 --nations 8 --years 50   # headless AI-only run
pnpm world -- --seed 42                          # generate a world, write an SVG map to runs/
pnpm play                                        # launcher: update, then single-player or host multiplayer
pnpm web                                         # browser front end (map, clock, panels); see docs/web.md
pnpm host                                        # LAN multiplayer host on port 5174; see docs/multiplayer.md
```
