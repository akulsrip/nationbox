# Web front end (first slice)

Run it: `pnpm install && pnpm web` (dev server) or `pnpm web:build` (production build in
`web/dist`). Checks: `pnpm check` (types, lint, format, tests including `web/test`). A browser
smoke test with screenshots: build, run `pnpm --filter @nationbox/web exec vite preview --port 4173`,
then `node web/e2e/screenshots.mjs [url] [outDir]` (needs Playwright and Chromium; it fails on
any console error or if the clock does not advance).

## Stack and layout

- **Vite + TypeScript strict + React** for panels, **PixiJS 8** for the map (chosen by Luka).
- **The simulation runs in a Web Worker** (`src/worker/simWorker.ts`), a thin adapter around the
  shared single-player `GameSession` from `session/` (run loop, inbox, auto-pause, autosave; the
  same code the LAN host runs, see docs/multiplayer.md). `useSim` takes a transport: the worker, or
  a WebSocket to a host when the page is opened with `?join=ROOM`. The page never touches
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
- **Clock:** pause and five speeds (1, 3, 7, 15, 30 days a second, so a year takes about 6 minutes, 2 minutes, 52 s, 24 s, 12 s); the button tooltips give the figure. Space pauses and resumes at the speed you last ran. Opposition fast-forward starts at the top speed.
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

## Front arrows

In the War map mode each offensive objective is drawn as an arrow from the province an advance
starts in (the own-held neighbour with the longest shared border, or across a strait) to the
objective. Your own arrow is blue. An enemy arrow is drawn in its nation's colour only when your
knowledge of that nation (`knowledgeOf`) is at least 0.5, so the fog rules apply. To aim an
offensive, drag from a province of yours that borders an enemy province into that province
(other drags pan the map); this sends the same `setFrontOrders` action as the Military panel and
keeps your stance. Arrow logic is in `web/src/map/arrows.ts`.

## Not in this slice

Intelligence, the newspaper, minimap, auto-pause settings (on or off), save
and load in the UI, the paper-texture shader map, army cards and battle reports, and the real flags, fonts and typewriter styling. Border widths scale with zoom.
Tooltip breakdowns show only what the sim exposes.

## Saving and loading

- **Save file** (`web/src/saves/format.ts`): one JSON text, `{"header": {...}, "state": <full game state>}`.
  The header holds the label, wall-clock time, mode (regular or permanent), kind (manual or autosave),
  the player's nation and the in-game date. The state is the sim's canonical save text (about 260 KB at the
  start), so a save is self-contained. This is the same file the browser stores, Export downloads and a
  future desktop build would write to a save folder. Loading checks the file format version and the sim's
  schema version and gives a readable error for anything else.
- **Storage interface** (`web/src/saves/storage.ts`): `SaveStorage` with `list`, `save`, `load` and `remove`,
  working on the text of a save file. The browser backend is IndexedDB (`indexedDbStorage`); tests use
  `memoryStorage`. A Tauri or Electron build adds a backend that reads and writes files in a folder
  (and could sync it with a cloud service) without touching the game.
- **Regular mode:** Save / Load panel (bottom bar) with Save as new, Overwrite, Load, Export, Delete and
  Import file. An Autosave slot is written every in-game year, whenever you pause and on every auto-pause.
  Loading pauses the game. The new-game screen lists the same saves under "Saved games".
- **Permanent mode** (tick the box when taking over a nation): one slot (`permanent`), autosaved the
  same way, never loaded back to an earlier point. It shows only "Continue" on the start screen, and
  the panel offers no manual saves, loading or export. Starting a new permanent game replaces the slot.
  Limitation: a browser tab cannot write on close, so the latest autosave (at most about a year or the
  last pause old) is what Continue resumes.
- Worker messages: `save` and `load` (page to worker), `saveData`, `loadError` and a `world` message that
  carries `playerId` and `permanent` (worker to page).

## Theme and shell (UI polish, part 1)

- Dark theme only. CSS variables in `web/src/styles.css`: `--bg`, `--paper` (surface), `--paper-dark` (raised), `--ink`, `--ink-soft`, `--line`, plus semantic colours (gold treasury, violet political capital, teal stability, red war, blue manpower/info, green good). All colours are placeholders to tune.
- Fonts are bundled through `@fontsource` (no network at run time): Inter (UI, tabular figures), Lora (headings and law documents), Courier Prime (typed memos and the newspaper).
- Documents, memos and the newspaper stay light "paper" inside the dark UI: those classes redefine the variables locally.
- Top bar: date and a map-layer dropdown (`data-testid=mode-select`) on the left, stat chips with icons in the middle, speed controls on the right.
- Bottom bar: panels grouped as Economy, Politics, Foreign, War, Game, each with a small line icon (`web/src/ui/Icon.tsx`) and a red badge for pending items.
- Side panel: a key-number strip (name, government, provinces, people, output) above the tabs.

## Atlas map (UI polish, part 2)

- Printed-atlas look on the dark UI: deep-blue sea with pale water-lining rings along every coast (drawn once per world), land colours blended 22% toward parchment in every map mode, finer borders (thin province lines, dark national lines, ink-blue coast), and a paper-grain noise tile fixed over the whole map.
- Nation names are Lora small caps, letter-spaced, sized by province count and laid along the nation's longer axis (clamped to about 30 degrees), each with its flag to the left.
- Flags are procedural (`web/src/map/flag.ts`): a pure function of the nation id (6 layouts, 3 colours from a 9-colour palette) returning plain shapes drawn by both Pixi (map) and SVG (`web/src/ui/Flag.tsx`, side panel). The customise-country screen will edit them later.
- Hover outlines a province in white; selection is amber; your own nation is outlined in light blue.

## Panels, sound and settings (UI polish, part 3)

- Panel tables share one look (small caps headers, tabular figures, row hover); `.pos` and `.neg` colour good and bad values. The Nation tab output figure has a hover breakdown (revenue, upkeep, spending, tax rate).
- Settings (`web/src/settings.ts`, kept in localStorage, not in saves): auto-pause (`major` default, `all` also pauses on every inbox message, `off` never, except that being overthrown always pauses), sound volume and mute. They appear on the new-game screen and in a gear popover in the top bar. The worker gets the auto-pause mode through a `settings` message.
- The new-game screen has a start-year field (1930 to 2020, default 1946); `?year=` in the address still works as a fallback.
- Sound effects are synthesised with Web Audio (`web/src/sound.ts`): a soft click on every button, a chime when the game auto-pauses, a low alarm when a war is declared. No audio files and no music. No keyboard shortcuts or tutorial (Luka's decision); Space still pauses.

## Multiplayer client

`?join=ROOM` opens the join screen, then the lobby card (players, nations to claim, Ready), the
clock strip under the top bar while playing, and a Disconnected screen when the host goes away.
Code: `src/transport.ts`, `src/ui/multiplayer/`. The protocol, snapshot helpers and save format
moved to `session/src/` (`src/protocol.ts` and `src/saves/format.ts` re-export them). See
docs/multiplayer.md.

## Land renderer (map look, part A)

The land is no longer drawn by Pixi polygons. `web/src/map/landLayer.ts` owns a second WebGL2 canvas under the Pixi one and draws all land in one fragment shader from a province-id texture: jittered sampling gives crisp rugged outlines, coast and nation borders are thicker than hairline province borders (dashed where the controller is not the owner), the Political layer fills each nation with its flag (centred, unscaled in proportion, just covering the nation's bounding box and cropped by its border), a diagonal hatch band runs inside every nation border, relief shading and grain sit on top, and the hovered nation gets full hatching, a darker inner band and a large italic name (`nationLabels.ts`, a DOM overlay so it stays sharp). Other layers keep their data colours with the same hatch and outline. Pixi still draws front lines, your outline, selection, city dots, arrows and province names. No sim or save change.

## Markers, seas and legends (map look, part B)

- **City dots** come in three sizes by population (terciles of the world's provinces). Each nation's capital gets a star. Dots and stars are separate small Pixi objects whose scale grows only as `zoom^-0.25` of the map scale, so they stay small markers when zoomed in.
- **Province names** are gone from the map; they show only in the hover card.
- **Sea names** (`map/seaNames.ts`): the largest bodies of water (up to five) get generated names (`Jodbul Ocean`, `Sea of X`) from the world seed and a sound set, placed where water is furthest from any coast (the map edge counts as coast). Drawn as faint italic serif letters by `NationLabels`, hidden when zoomed in far.
- **Waves**: faint swell lines in the sea shader, fading out toward the coast.
- **Rivers** (`map/rivers.ts`): derived in the browser from the elevation grid (every land cell drains to its lowest neighbour, flow is summed, only chains that reach the sea and are long enough are drawn). Purely visual and thin; flat worlds get few.
- **Legend** (`ui/MapLegend.tsx`): a key for the active layer, bottom left (swatches per nation, biome, resource, culture, ideology; gradients for unrest and intel; war and drag hint). Hidden while a map tool is open. Replaces the old text legends.

## Helper: tips, first steps, alerts, glossary

Web only, no sim or save change; never pauses the game (so it is safe in multiplayer). The texts live in `web/src/help/tips.json`.

- **First-time tips:** the first time a panel opens, a short card at its top says what it does (`PanelTip`); "Got it" or "Don't show tips".
- **First steps:** seven goals (two map layers, budget, research priorities, cabinet, a construction, the newspaper, start the clock) tick off by themselves; the list can be hidden.
- **Alerts:** `advisorNotes(snapshot, nationId)` (pure, `help/advisor.ts`) finds problems: treasury near zero, food shortage, stability under 35%, war support under 25% in a war, a coup plot, research under 3% of the budget, unpaid bond interest, rebels at 30%. Checked once a game month; the same alert is not repeated within 6 months. Each alert is a memo from the chief of staff (a name from your culture's sound set) in the **Advisor** tab (badge for new ones, typed before 1985 and computer messages after), with a button that opens the right panel.
- **Glossary:** a "?" in every panel header explains political capital, stability, war support, mandate, fog, factions, conspiracy and tension.
- **Settings:** the Helper checkbox and a Reset tips button are in the settings popover. What you have seen and ticked is stored in the browser (`nationbox.help`), per player, not in saves.
