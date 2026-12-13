# Web front end (first slice)

Run it: `pnpm install && pnpm web` (dev server) or `pnpm web:build` (production build in
`web/dist`). Checks: `pnpm check` (types, lint, format, tests including `web/test`). A browser
smoke test with screenshots: build, run `pnpm --filter @nationbox/web exec vite preview --port 4173`,
then `node web/e2e/screenshots.mjs [url] [outDir]` (needs Playwright and Chromium; it fails on
any console error or if the clock does not advance).

## Stack and layout

- **Vite + TypeScript strict + React** for panels, **PixiJS 8** for the map (chosen by Luka).
- **The simulation runs in a Web Worker** (`src/worker/simWorker.ts`). The page never touches
  game state: it sends commands (`generate`, `speed`) and receives the static world once
  (map and outline geometry) and then a snapshot (state without the map) about ten times a
  second (`src/protocol.ts`).
- **Outline geometry** (smoothed province loops and borders) comes from `sim/src/worldgen/outlines.ts`,
  moved out of the CLI so the SVG preview and the browser draw identical shapes.
- `src/map/MapView.tsx` draws fills, borders, cities and labels, with drag to pan, wheel to zoom
  and click to select (a cell lookup, no per-shape hit testing). Layers redraw only when their
  inputs change. `src/map/palette.ts` holds the colours and the map modes.
- `src/ui/`: top bar, side panel, new-game card, tooltips. `src/useSim.ts` owns the worker.

## What it does

- **New game:** generates a world (seed and number of nations, regenerate or random seed), click
  a nation, "Take over". Generation runs in the worker and takes about a second.
- **Map modes:** political, terrain, resources (richest finite resource, greener = more food),
  culture, unrest (the real separatist value), war (fronts in red, enemy-held provinces tinted).
  Your nation is outlined in blue; the selected province in red.
- **Clock:** pause and four speeds (10, 50, 200, 600 days a second); Space toggles pause.
  **Auto-pause** (on): a war starting or ending stops the clock with a notice.
- **Top bar:** date, speeds, treasury, political capital, stability, war support, manpower; each
  number has a hover breakdown (placeholder breakdowns, limited to what the sim exposes).
- **Side panel:** province inspector, nation inspector (cabinet, factions, wars), and the AI
  decision log with its top reasons.

## Player actions

"Take over" sets the nation's `aiControlled` to false (`takeControl` in the sim), so the AI stops
deciding for it; everything else keeps running. The page sends `actions` to the worker, which
applies them at once with `applyActions` (also while paused; the same validation and costs as
inside a tick, equal to applying them first thing in the next tick) and answers with the
outcomes. A refusal shows its reason in the panel. The worker only accepts actions for the
player's own nation.

The bottom bar opens full-screen panels over the blurred map (Esc closes):

- **Budget:** tax rate and the four budget shares (rescaled to 100%), with the political capital
  cost of each change and this year's revenue and spending.
- **Cabinet:** the five ministers (skill, loyalty, ambition, faction) and replacing one (two
  clicks, shows the cost).
- **Research:** branch priorities, the next tech per branch with progress and cost, known techs.
- **Diplomacy:** per neighbour: tension, trade, propose a deal (greyed with the reason when
  tension is too high), impose or lift an embargo, declare war (cost and casus belli on hover).
- **Military:** forces, and per war the score, losses, war support, stance, objective (enemy
  provinces on the front) and asking for peace (greyed unless the enemy would accept).
- **Titles:** preset dropdown with a preview of the offices.

What the player can currently do (declaration costs and refusals, acceptable peace, valid
objectives, research costs) is computed in the worker next to the full state and sent as
`snapshot.view` (`PlayerView`). Static costs come straight from `defaultContent`.

The **inbox** (side panel tab) lists wars starting and ending and your ministers resigning. A war
starting or ending still auto-pauses the clock, with a different message when you are the one
attacked. Without the AI spending it, your political capital builds up, so changes become
affordable.

## Not in this slice

Parliament and laws, intelligence, the newspaper, minimap, auto-pause settings (on or off), save
and load in the UI, the paper-texture shader map, army and front arrows (orders are set from the
Military panel), and the real flags, fonts and typewriter styling. Border widths scale with zoom.
Tooltip breakdowns show only what the sim exposes.
