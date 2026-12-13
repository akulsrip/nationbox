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

## Not in this slice

The player nation runs on the AI's autopilot: there are no player actions yet (budget, laws,
cabinet, diplomacy, war orders). Also missing: the full-screen panels, newspaper, minimap, the
auto-pause settings (on or off), save and load in the UI, the paper-texture shader map, army and
front arrows, and the real flags, fonts and typewriter styling. Border widths scale with zoom.
