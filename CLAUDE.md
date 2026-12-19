# Nation Game — Project Brief

Working title: none yet. This file is the project's source of truth for design intent.
Update it when decisions change; keep the **Decided** / **Open** split honest.
Everything in this file is decided unless it is listed under Open questions or explicitly
marked as proposed/open. Details remain tunable through playtesting and headless runs.

## Pitch

A single-player, turn-based political / diplomacy / war / nation-management game
against AI nations, on a procedurally generated world, with open-ended (endless) play.
The game is split into two connected layers: **nation management** and **war management**.

## Reference games (what to take, what to leave)

| Game      | Take                                                                                | Leave                                       |
| --------- | ----------------------------------------------------------------------------------- | ------------------------------------------- |
| Polytopia | Turn-based flow, readable combat, small clear maps                                  | Thin "unlock" tech tree                     |
| Suzerain  | Decisions through people (ministers, factions, rival leaders); delayed consequences | Linear authored story                       |
| HOI4      | War tied to economy and logistics                                                   | Micromanagement, war-only focus, complexity |

Other worth studying: Twilight Struggle (card-driven geopolitics), Democracy 4
(policies rippling through voter groups), Diplomacy board game (negotiation core).

## Decided

- **Single-player vs AI nations.** Multiplayer is a maybe, much later. Don't build for it now,
  but keep game state serialisable and logic separate from UI so it isn't ruled out.
- **Procedurally generated world.** No authored scenarios as the core mode.
- **Endless / open-ended play.** No fixed turn limit. Even total dominance (e.g. world conquest,
  a totalitarian regime) must not end the pressure: internal threats, dissent, new or revived
  rebellious factions, disasters etc. keep arising. If a game still goes stale, the answer is
  to start a new world; no artificial end state is needed.
- **Time model: pausable real-time** (Paradox-style): discrete internal ticks (e.g. days),
  adjustable speed, pause any time; one shared clock for nation and war layers.
- **Auto-pause:** on by default for major events (disasters, declarations of war, major
  losses, etc.). Optional toggle to also pause on minor events (ministerial decisions, other
  messages). Option to turn auto-pause off entirely.
- **Customisable political titles (sandbox).** The player chooses what their country calls its
  head of government, ministers, representatives, parliament etc., from presets based on
  real-world equivalents (e.g. Westminster, US, German, Soviet-style, monarchy). Implement as a
  data-driven naming table, not hard-coded strings; AI nations get one too.
- **Design identity:** a strategic/political sandbox.
- **Tech stack: TypeScript, web.** See Tech and work method.
- **Two full layers:**
  - **Nation management:** domestic politics, economy, factions, diplomacy.
  - **War management:** its own complete layer, not a minigame. **Front-based** (managing fronts,
    armies and operations), not direct unit-by-unit control.
  - The layers are intertwined: war draws on and affects the nation; politics constrains war.

## Core design principle

Both layers spend and affect the **same scarce resources**, so every choice trades off between
them. War costs support at home; diplomacy buys time; reforms weaken you short-term.
Avoid two disconnected games sharing a screen.

## Resource model (agreed in principle; numbers and details open)

### Core national resources

- **Treasury:** money; pays for armies, policies, bribes, everything.
- **Industry:** production capacity, split civilian/military (more equipment = weaker economy).
  Depends on raw resources (below).
- **Manpower:** from population; conscription pulls workers out of industry.
- **Political capital:** spent on laws, appointing/firing ministers, declaring war.
  Regeneration depends on government type.
- **Stability:** overall cohesion; low = unrest, strikes, rebellions.
- **War support:** public tolerance for war; drops with casualties and long wars, drags stability.
- **Factions:** several groups (military, business, workers, religious/ideological bloc,
  regional groups), each with its own approval and power.

### War <-> politics links

- Casualties -> lower war support -> lower stability -> restless factions.
- War empowers the military faction; a popular general with low loyalty = coup risk
  (Suzerain-style character drama inside wars).
- Internal threats become fronts: rebellions/insurgencies spawn fronts on own territory, so
  endless-play internal pressure uses the war layer directly.
- Conquest has costs: occupied land adds unrest and drains political capital.
- Fronts need supply, which runs on industry and infrastructure.

### Government type changes the rules

- Democracies: political capital from elections/mandate; war support matters a lot.
- Authoritarian: political capital via repression; repression hides dissent rather than
  removing it, so pressure builds and erupts suddenly.

### Raw resources (decided)

- Industry and other systems depend on raw resources located on the map.
- They regenerate naturally (forests, farmland, fisheries) or are finite and deplete (mines,
  fuel deposits), or are obtained via international trade.
- Small, era-neutral set: food, timber, ore/metals, fuel, plus 1-2 rare/strategic
  resources. Overharvesting renewables depletes them; finite deposits run out; new deposits
  can be discovered. Shifting scarcity is a long-game driver of trade, diplomacy and war.
- Trade: an international market with supply/demand prices between nations;
  trade deals, embargoes, sanctions; blockades and lost territory cut supply (war layer link);
  import dependence = diplomatic leverage.

### Ownership: nationalisation / privatisation (decided)

- Sectors/enterprises can be state-owned, private, or mixed, and the player can nationalise
  or privatise them.
- Nationalisation : direct control of output, profits to treasury, easy
  war-economy conversion; but business faction anger, lower efficiency/corruption risk,
  compensation costs, diplomatic incidents if foreign-owned assets are seized.
- Privatisation : efficiency, investment, tax revenue, business faction
  happy, cash from sales; but workers faction anger, less control in wartime (requisitioning
  costs money or political capital), monopolies, foreign buyers gaining leverage.

## Diplomacy (decided)

- Player <-> AI diplomacy is detailed; **AI <-> AI diplomacy also exists**, at a slightly less
  detailed level (alliances, wars, trade, blocs form among AIs without the player).
- **Relations per nation pair:** opinion (current liking: ideology, trade, incidents), trust
  (long memory of kept/broken promises; breaking treaties is seen by everyone), threat
  (perceived danger; fast growth/conquest pushes neighbours to coalitions).
- **Agreements:** trade deals, resource contracts, non-aggression pacts, defensive pacts,
  alliances, military access, guarantees of independence.
- **Pressure:** sanctions, embargoes, ultimatums, (non-)recognition of governments,
  conditional loans/aid.
- **Blocs:** alliances, trade unions, UN-like bodies, founded procedurally during play.
- **Client states:** puppets, spheres of influence.
- **Negotiation:** deals are bundles (give X for Y); AI evaluates by interest, opinion, trust.
  Diplomacy runs through people (foreign minister, ambassadors: skill, loyalty).
- **Domestic links:** treaty ratification by parliament in democracies (factions can block);
  allying with ideological enemies angers factions; agreements/ultimatums/breaking treaties
  cost political capital.
- **War links:** casus belli affects war support at home and threat abroad; peace terms
  (territory, reparations, demilitarised zones, puppets, ceasefire); harsh peace breeds
  revanchism.

## Intelligence and covert operations (decided)

- **Separate system that ties into diplomacy.** Affects relations and trade, war strategy and
  technology, and gives the player knowledge of what enemies and allies are doing.
- **Visibility model (decided):**
  - The whole world map is always visible (geography, borders, cities), like a full world map.
  - Always visible: rough strength and approximate army sizes of every nation.
  - Hidden beyond borders/cities: details (exact armies, plans, intentions, tech, internal
    state) must be discovered via intelligence gathering or **information sharing between
    allies**.
  - **Global "newspaper" feature** reveals bits of information about world events.
- **Newspaper bias (decided):** reports carry the bias of their source nation (state press in
  authoritarian states spins or hides things; free press is more reliable). Propaganda
  operations can plant misleading stories.
- **Domestic newspaper (decided):** a version about the player's own country, from the
  perspective of a regular citizen: how people live and how they view the country/government.
  Under censorship it turns into propaganda, while real (hidden) dissent leaks out
  through rumours or underground pamphlets, as a hint of building pressure.
- Intel-sharing as a diplomatic agreement; gathered intel ages and becomes
  less reliable over time unless refreshed.
- An agency with a budget; agent networks built up over time per target country.
- Operations: gather intel (intentions, war plans, army strength, tech level);
  steal technology (helps catch up; ties into the tech system); sabotage industry, supply or
  infrastructure; fund rebels/opposition or back coups (feeds others' internal threats);
  propaganda; counter-intelligence against foreign agents.
- Risk: exposed operations cause diplomatic incidents and loss of trust.
- Agency chief is a character (loyalty matters). In authoritarian states the agency
  doubles as secret police, i.e. the tool of repression from the government-type rules.
- AI nations run intelligence operations too, including against the player.

## AI behaviour (goal: a living world; large part of the codebase)

- **Layered AI:** strategic goals (years: expand, secure resources, survive, spread ideology),
  operational plans (months: build alliance, prepare war, reform economy), and execution
  (fronts, deals, budgets). Utility-based scoring, not scripts.
- **Same rules as the player:** AI uses only the information it has (visibility/intel rules),
  so it can misjudge, be bluffed, or be surprised.
- **Difficulty (decided):** whether AI gets advantages depends on difficulty level.
  Lower = AI handicaps/more forgiving; normal = same rules as player; higher =
  sharper AI first (fewer mistakes, better coordination, faster reactions), then modest bonuses
  (economy, intel). Bonuses listed openly in the difficulty settings.
- **Personality via leaders:** generated traits (aggressive, cautious, ideological, pragmatic,
  paranoid, opportunistic). Leaders change through elections, coups, deaths, revolutions, and
  the nation's behaviour shifts with them.
- **National memory:** grudges, debts, historical claims, past betrayals (feeds trust).
- **AI nations have internal politics too** (factions, stability, coups, revolutions, simpler
  than the player's), producing emergent world events and newspaper stories.
- **Level of detail:** nations relevant to the player (neighbours, rivals, allies) simulated in
  more detail; distant/minor nations more coarsely. Also a performance tool.
- **Decision logging:** every AI decision stores its top reasons. Used for debugging (debug
  inspector: "why did X declare war?") and in-game, filtered through intel and the newspaper
  ("sources suggest X is preparing...").
- **Tuning via headless AI-only runs:** track wars per decade, nation births/deaths,
  snowballing, stability spread, so the world stays dynamic but not chaotic.

## Nation management (decided)

- **Government and constitution:** government type (democracy variants, monarchy, one-party
  state, military junta, ...). Constitution = rules (term lengths, election system, split of
  power between head of state, government, parliament); changeable by reform, coup, revolution.
- **Cabinet:** one minister per ministry (finance, interior, foreign, defence, intelligence,
  industry, ...), titles per the naming table. Ministers are characters: skill, ideology,
  faction ties, loyalty, ambition. They bring proposals/decisions (Suzerain-style), can resign,
  cause scandals, or plot.
- **Changing ministers (decided):** firing normally costs political capital and angers their
  faction, but can be **justified** if they are caught in a scandal or affair. Ministers can be
  made **scapegoats**: when the player is involved in plots, or to shift blame for disasters.
  Scapegoating carries **potential delayed negative consequences** (resentment, leaks,
  revenge, the truth coming out later).
- **Laws and policies:** categories (economy, labour, civil rights, press freedom, conscription,
  welfare, education). Delayed effects: reforms hurt before they help.
- **Parliament:** seats by party, parties based on factions. Democracy: laws need votes, so
  coalitions, deals, concessions. Authoritarian: rubber-stamp parliament, but elite factions
  take its place as the obstacle.
- **Budget and economy:** income (taxes, state enterprises, tariffs), spending (military,
  welfare, infrastructure, research, intelligence), debt. Construction per province (factories,
  rail, power plants, mines). Research steered via funding priorities.
- **Population:** groups by class, culture, region; needs, ideology, opinion of the government.
  Living standard drives faction support and the domestic newspaper.
- **Events:** data-driven event templates triggered by world state (strikes, scandals,
  disasters, event chains).

### Losing power (decided)

- **Voted out:** optionally continue as the **opposition leader**; the rest of the world is
  simulated meanwhile, likely at a faster pace, until the player can return to power.
  (Opposition gameplay needs its own design: campaigning, parliamentary votes, coalitions,
  exposing scandals...)
- **Couped, ousted, killed or assassinated:** game over.
- The player is effectively a **leader character**, not an abstract nation.
- **The player is ageless** (gameplay choice) and has **no term limits**: survive and keep
  getting re-elected and you can rule forever. Monarchy/dictatorship works the same, just
  without the electoral "checkpoint" every few years. No succession system for the player.
- AI leaders DO age, die, and face term limits, keeping leader turnover (and thus
  AI personality shifts) going in the rest of the world.
- "Incumbency fatigue": the longer the player rules, the more voters/elites tire of
  them, adding long-game internal pressure.

## War layer (decided)

- **Armies and commanders:** armies of divisions by type (infantry, armour, artillery,
  motorised; more modern types with tech). Generals are characters (skill, traits, loyalty),
  linking to coup risk.
- **Fronts:** formed automatically along borders with enemies. Player assigns armies and sets a
  stance (hold, defend in depth, advance) and draws **offensive arrows** to objectives (city,
  port, resource region). Simulation resolves combat province by province along the line.
  Breakthroughs can **encircle** enemy armies in pockets.
- **Combat factors:** strength, morale/organisation, equipment, terrain, season/weather,
  supply, air support, commander skill, entrenchment.
- **Supply and production:** supply flows from depots via rail, roads, ports; out of supply =
  attrition. Industry produces equipment. **Mobilisation** takes time and pulls workers from the
  economy.
- **Air (simplified):** air superiority per region; support fronts or bomb enemy industry.
- **Sea (simplified):** fleets control sea zones; blockades (trade link) and naval invasions.
- **Occupation:** occupation policy (strict vs lenient) affects resistance; partisans cut supply.
- **Insurgency at home:** not a normal front but an area-control map.
- **Ending wars:** war score from achieved war goals feeds peace negotiations (see Diplomacy).
  **Most extreme outcome: full annexation**, followed by dealing with leftover resistance.

### Nuclear weapons (decided: full deterrence AND possible use)

- Owning nukes changes how others treat you (deterrence); using them is possible.
- Developing them is a long, expensive programme needing tech and resources
  (e.g. uranium); others may detect it through intelligence.
- Delivery systems advance with tech (bombers -> missiles).
- Consequences of use: devastated provinces with long-lasting effects, worldwide
  diplomatic outrage and collapsed trust, domestic factions split and stability shock,
  retaliation from other nuclear powers and their allies (mutually assured destruction).
- Nuclear umbrellas via alliances; non-proliferation treaties via blocs;
  AI nations can pursue, threaten with and (rarely) use nukes too.

## Interface (decided)

- **Overall feel: fairly clean.**
- **Full-screen map** with **map modes** (political, terrain, resources, economy, unrest/
  factions, diplomatic relations, intelligence coverage, war). The war view is a map mode:
  fronts as lines, drag to draw offensive arrows, side panel with army cards/battle reports.
- **Top bar:** date, time controls (speed, pause) and core resources (treasury, political
  capital, stability, war support, manpower).
- **Bottom bar:** buttons for the major panels (Cabinet, Parliament, Laws, Budget,
  Economy/Industry, Population, Research, Diplomacy, Intelligence, Military).
- **Side:** newspaper, messages/inbox and other more minor things.
- **Major panels open over the whole screen**, blurring the map behind them.
- **Tooltips everywhere:** every number breaks down on hover into its causes.
- Desktop-first: mouse, keyboard, hotkeys.

### Newspaper

- Lives in its **own tab** (side), with a **world / domestic switch**. No headline ticker.
- **World paper:** one page, issued regularly, with a few stories from a couple of countries.
- **Domestic paper:** same format, about the player's own country (citizen perspective).
- **Volume varies with events:** sometimes lots of news, sometimes almost nothing happening.
  Both papers keep a **typewritten look** throughout the game.

### Visual style

- **Map has a "paper" feel** (cartographic, printed-map look).
- **Memos, pamphlets and notes from characters** change with the era: hand- or typewritten
  early on, switching to computer messages around the 1980s-90s.
- **Proper law proposals stay "official"** (formal document look) in every era.
- Major events auto-pause and pop up; minor items wait in the inbox (see auto-pause settings).

## Saving (decided)

- **Regular mode:** normal save/load, multiple saves.
- **Permanent mode** (ironman-style): saves automatically on quit and at an autosave interval;
  saves cannot be loaded back to an earlier point. One save slot per permanent game,
  always overwritten. Relies on fully serialisable game state (already a core principle).

## Map representation (decided)

- **Province graph**: the world is a set of irregular provinces with an adjacency graph (land
  borders with lengths, plus sea links between landmasses). Provinces hold population, resources
  and (later) industry and regional factions; a front is the border between two nations'
  provinces. Chosen over a hex grid because front-based war and nation management both work at
  province level.
- Generated on a fine raster of cells (cells are generation and rendering detail, with a
  province-ID per cell for the later shader-based map). The simulation reasons about provinces only.
- Default size: about 12.5 provinces per nation (75 for the default 6 nations).

## World generation (decided pipeline)

Each step feeds the next; all seeded and deterministic.

1. **Terrain:** heightmap (noise, optionally plate-tectonics-like), continents/islands; settings
   for world size, land ratio, continent count.
2. **Climate:** temperature from latitude and elevation, rainfall, rivers flowing downhill.
3. **Biomes** from climate.
4. **Raw resources** placed by geology/biome (forests in wet temperate zones, ore in mountains,
   oil in sedimentary basins, fertile farmland on river plains). Deliberately uneven so
   trade and conflict over resources emerge.
5. **Population and cities:** on coasts, river mouths, fertile land.
6. **Provinces:** regions sized by population density; borders follow rivers and mountains.
7. **Nations:** seed capitals and grow outward; mix of great powers, medium and minor states.
8. **Cultures and languages:** procedural names from per-culture sound sets; cultures spread
   across borders (minorities -> separatism, claims, internal threats).
9. **Backstory simulation:** a few simplified decades run before the start, generating grudges,
   claims, alliances, and borders that don't match cultures.
10. **Era setup:** tech level, government types and ideologies fitting the chosen start year.

- Settings: seed, map size, number of nations, start year; maybe world tension/chaos level.

### New-game flow (decided)

1. **Generate the world**, and regenerate until the player likes it.
2. **Pick a spot on the map** for the player's country.
3. **Customise the country** (name, government type, political titles, flag, etc.), with
   **auto-generate options** for each item.

- **Picking a spot = taking over a whole generated nation** (decided). Starting size and power
  (great power vs small state) follow from the choice and act as a second difficulty lever.
- Possible much-later expansion: starting as a breakaway/separated region of an existing nation.
- Customising keeps the generated defaults unless changed; option to regenerate the
  nation's city/province names in a different cultural style.
- One shared nation generator (names, flags, governments) for AI and player nations;
  procedural flag generator (layouts, colours, symbols) plus manual editing.
- **Validation:** automated checks reject broken worlds (unplayable nations, isolated starts).

## Era and technology (decided)

- Technology **advances over time**; the player **chooses the starting point**.
- Earliest start: **1920s/30s**. Earlier eras = possible later expansion.
- **Default start** must let early computers be reached even in a shorter game.
  Proposed: ~1945-1950 (early computers within roughly a decade); a 1930s start suits
  players who want the full arc.
- Tech affects resources: which raw resources matter changes over time (e.g. oil rising,
  uranium and rare/strategic materials becoming relevant later). The raw-resource data must
  support resources whose value or usefulness changes with tech.
- Tech **loosely follows real history's order** (no computers in 1938 by rushing research).
- **Soft ceiling** around the present day, plus a few speculative near-future techs (e.g.
  fusion reactors) that are very expensive late-game options. No sci-fi beyond that.
- The world is procedural, so "era" means technology level and setting, not real history.
- Pacing link: tick length and game speed must allow decades of progress in a playable
  session (proposed tick: 1 day with fast speeds, or 1 week; to be tested in headless runs).

## Open questions

- Map libraries: PixiJS (2D) vs Three.js; UI framework (React or other).
- Tick length (day? week?). Exact major/minor event lists for auto-pause.
- Naming presets: final list; allow free-text custom names on top?
- Shared resource model: which currencies link the layers.
- AI nations: personalities, goals, how they do diplomacy and war.
- Internal-pressure systems for endless play: how dissent, factions, rebellions and disasters
  scale with size/dominance (bigger and more repressive = more internal strain?).
- Lose conditions: losing power (coup, revolution, conquest, collapse)? No win condition planned.
- Default start year (proposed ~1945-1950, see Era and technology).
- How strictly tech is gated by year (e.g. research penalty for being ahead of time, as in
  HOI4), and which speculative techs make the late-game list.
- Content of nation management: policies, ministers/characters, factions, events.
- Procedural generation scope: terrain, nations, cultures, borders, names, history?

## Tech and work method (decided)

All build work is done by Claude Code, so favour a stack that is fully text/code-driven and
testable from the command line, with no reliance on a visual editor.

- **Simulation core separate from presentation.** All game rules live in a pure, engine-free
  module: game state in, player/AI actions in, new state out. No rendering code inside it.
- **Deterministic and seeded.** One world seed + the exact same inputs reproduces a game
  (bug repro, saves, path to multiplayer). This does NOT make games repeat: each new game
  gets a new seed, and AI randomness and player choices make every game diverge.
  Works with real-time too, since it runs on discrete ticks internally.
- **Headless AI-vs-AI runs.** A CLI that plays N nations for hundreds of turns and logs stats.
  Main tool for balancing and for checking that endless play doesn't go stale or snowball.
- **Data-driven content.** Events, policies, factions, units etc. defined in data files
  (JSON/YAML), not hard-coded, so content can be written and tuned in bulk.
- **Tests** on simulation rules; **git** with small commits; one milestone at a time.
- **Debug view**: overlays and an inspector for any nation's internal state.

Target complexity: well below HOI4, but still deep (not a casual game).

Stack:

1. **TypeScript, web** (CHOSEN): sim core in plain TS; map in PixiJS (2D) or Three.js;
   UI panels in React or similar. Strong for UI-heavy strategy games, runs anywhere, can be
   packaged as a desktop app later (Tauri/Electron). Performance plan: simulation in a Web Worker;
   compact typed arrays for hot data; schedule updates so not everything ticks every tick;
   port hot spots (AI, pathfinding) to Rust→WASM only if profiling demands it.
   Map rendering: province-ID texture + shader (Paradox-style) for borders, owners, fronts.
   Claude Code can screenshot the browser (Playwright) to check its own visual work.
   Rejected alternatives:
2. **Godot 4 with C#**: only worth it if the game later wants a rich 3D world (terrain, lighting,
   animated units). With a front-based war layer, war visuals are map overlays, so little gain;
   weaker for dense UI, harder for Claude Code to visually check.
3. **Unity (C#)**: familiar from modding, but editor-heavy and awkward to drive purely from code.

## Build order

1. Rough prototype of the tick loop and the shared-resource loop (headless, no graphics).
2. World generation: terrain + nations + borders on a simple map.
3. Nation layer, minimal: a few resources, factions, actions per turn.
4. AI nations taking basic turns.
5. War layer, minimal: units/fronts, combat resolution, feeding back into the nation layer.
6. Diplomacy between AI and the player.
7. Long-game systems (events, crises, internal threats).
8. Visual and UI polish.

## Log

- 2026-12-12: Project brief created from initial brainstorming. Decided: single-player vs AI,
  procedural world, endless play, separate but connected nation and war layers.
- 2026-12-12: Godus dropped as a reference. Endless play: internal threats keep coming even after
  total dominance; a stale game means starting a new world. Tech/work method proposed.
- 2026-12-12: Pure turn-based reconsidered; exploring a turn-based / real-time grand strategy blend.
- 2026-12-12: War layer = front-based. TypeScript/web confirmed viable for target complexity.
- 2026-12-12: DECIDED: TypeScript (web) stack; pausable real-time time model.
- 2026-12-12: Auto-pause defaults decided; customisable political titles from real-world presets.
- 2026-12-12: Core resource model agreed in principle. Added raw resources (renewable/finite/
  traded) and nationalisation/privatisation.
- 2026-12-13: Tech advances over time; player-chosen start, earliest 1920s/30s; default start
  must reach early computers in a shorter game.
- 2026-12-13: Tech loosely follows real history; soft ceiling at present day plus a few
  expensive speculative near-future techs (e.g. fusion).
- 2026-12-13: Diplomacy model agreed in principle, incl. simplified AI-AI diplomacy.
  Intelligence/covert ops = own system linked to diplomacy, war, tech, knowledge.
- 2026-12-13: Visibility model: full map always visible; rough strengths/army sizes always
  visible; details via intelligence, ally sharing, and a global newspaper feature.
- 2026-12-13: Newspaper bias decided; domestic citizen-perspective newspaper added.
  AI behaviour brainstorm started (goal: living world).
- 2026-12-13: AI advantages depend on difficulty level.
- 2026-12-13: Save system: regular save/load + permanent (ironman) mode. World gen brainstorm.
- 2026-12-13: New-game flow: generate/regenerate world -> pick a spot on the map -> customise
  the country (auto-generate options).
- 2026-12-13: Player takes over a whole nation; breakaway-region start = possible later expansion.
- 2026-12-13: Nation management agreed in principle. Minister scandals/scapegoating decided.
  Losing power: voted out -> optional opposition play; coup/ouster/assassination -> game over.
- 2026-12-13: Player is ageless, no term limits; rule as long as you survive/get re-elected.
- 2026-12-13: War layer agreed in principle; full annexation as extreme peace outcome.
  Nukes: full deterrence + possible use.
- 2026-12-13: User reviewed the brief: all earlier proposals accepted as decided (except
  default start year and tick length, still to settle). Interface brainstorm next.
- 2026-12-13: Interface decided: clean, full-screen paper-style map with modes, top/bottom bars,
  side newspaper tab (world/domestic), full-screen panels with blurred map, era-changing memos.
- 2026-12-13: Milestone 0 and 1 built (PR on branch claude/project-thread-jney91). pnpm workspace
  (sim/ pure core, cli/ headless runner, web/ placeholder, data/, docs/), Node 26, TS strict,
  Vitest, ESLint purity rules. Headless sim core: seeded xoshiro128** RNG, serialisable GameState,
  day/week tick (default day, start 1946-01-01), placeholder economy/factions/trade/tension, utility
  AI with logged reasons, canonical-JSON save/load and state hashing, CLI (`pnpm sim -- --seed 42
--nations 8 --years 50`). All numbers are placeholders in data/*.json. Details in docs/sim-core.md.
- 2026-12-13: Map representation decided: province graph (Luka). Default 6 nations, about 75
  provinces. World generation stages 1-6 built (terrain, climate, biomes, raw resources, cities,
  provinces) with validation and an SVG preview (`pnpm world -- --seed 42`); see docs/worldgen.md.
- 2026-12-13: World generation step 7 built: nations (great/medium/minor) grown over the province
  graph; GameState now holds the map; relations only between touching nations. Default 6 nations,
  about 75 provinces. Nation start values still come from population only (resources not wired
  into the economy yet).
- 2026-12-13: Resource economy (M3a) built: provinces yield food/timber (renewable, degrade when
  overworked) and ore/fuel/uranium/rare metals (finite, deplete); nations hold stockpiles and
  extraction capacity paid from the infrastructure budget; industry output and military growth
  depend on input satisfaction; food shortage lowers stability and population growth. Deferred:
  harsher food-shortage effects, new deposit discovery, era-dependent resource value, trade and
  prices (M3b). See docs/resources.md.
- 2026-12-13: International market (M3b) built: world price per traded resource (food, timber, ore, fuel) from unmet buying versus unsold supply; neighbours trade surpluses for money at price plus shipping; trade deals, embargoes and import dependence; AI proposes deals and embargoes with logged reasons. Trade is thin in current balance (see docs/trade.md). Blockades, tariffs, transit trade and negotiation deferred.
- 2026-12-13: World balance for trade: ore and fuel deposits clustered into a few rich regions, and world supply calibrated to demand at the start (1.3x for food, ore and fuel, 1.5x timber), so some nations export and others depend on imports. Sea trade beyond neighbours still open.
- 2026-12-13: Food stopgap: placeholder yield growth raised to 2% a year (about doubling in 50 years), and population growth now scales with food satisfaction squared. Real farming tech (mechanisation, fertiliser, irrigation, funded from the research budget so nations that invest grow food faster) is deferred to the tech milestone.
- 2026-12-13: Sea trade: nations that both own a coastal province can trade by sea route even when they do not touch; shipping cost and trade share depend on distance, and far pairs feel less rivalry. REQUIRED follow-up (Luka): replace the placeholder straight-line sea distance with a proper sea graph (routes around coasts and through straits, ports). Inland nations stay land-only; blockades and naval costs come with the war layer.
- 2026-12-13: World generation step 8 built: 4 cultures per world with invented sound sets in data/cultures.json (not copied from real languages), spread over the province graph so they cross nation borders; provinces, cultures and nations get generated names; save schema v6. No gameplay effect yet (separatism, claims, unrest come later). See docs/worldgen.md.
- 2026-12-13: Sea pathfinding built (the required follow-up to sea trade): a sea graph computed at worldgen gives the real shortest water route between every pair of coastal provinces (8-direction Dijkstra over water cells, never crossing land, no route across disconnected water). Nation relations use that route length as their sea distance; the straight-line placeholder is gone. `pnpm world -- --lanes` draws the lanes. Save schema v7. Ports as buildings, blockable straits and naval costs belong to the war layer.
- 2026-12-13: Nation titles built: data-driven title presets in data/titles.json (Westminster, Presidential, Federal, Soviet-style, Monarchy) naming the state and ten offices; each nation has a preset (AI picks one fitting its government type), `titleFor` and `stateName` are the lookup, and `setTitlePreset` lets the player change it for free. Monarchy maps to the authoritarian type for now; a separate monarchy government type is a PLANNED follow-up (Luka). Save schema v8. See docs/titles.md.
- 2026-12-13: Culture effects built (placeholder numbers): provinces whose culture differs from their owner's build separatist unrest (faster with kin across a border), which lowers stability and Regional-groups approval; authoritarian rule hides half of it, but the real value keeps building. Claims (a province of your own culture held by a related nation) raise tension but never start wars. Culture does not affect trade directly (Luka); it only makes trade deals easier to accept between same-culture nations, and the same rule is meant for future treaties. Save schema v9. Rebellion, secession and civil war wait for the war layer. See docs/culture-effects.md.
- 2026-12-13: Monarchy and ministers built (placeholder numbers): monarchy is its own government type (political capital and unrest suppression between democracy and authoritarian; title preset Monarchy fits it). Each nation has a five-minister cabinet (finance, interior, foreign, defence, industry) of generated characters with skill, loyalty, ambition and a faction tie. Skill gives each ministry a small effect (about 8%), ministers lift their faction's approval, `setMinister` replaces one (costs political capital, angers their faction), ambitious disloyal ministers resign, and the AI logs cabinet decisions. Save schema v10. Scandals, scapegoating, proposals and plots wait for the events milestone. See docs/ministers.md.
- 2026-12-13: Backstory and era setup built (placeholder numbers; worldgen steps 9 and 10, simplified): 30 years of history in 5-year steps before the start date, where strong nations take border provinces from much weaker neighbours (never a capital, never leaving a nation too small or split). It leaves a history log, grudges per nation pair (higher start tension, harder deals, fading over time) and borders that do not match cultures. The start year picks an era from data/eras.json that sets government weights, title weights and a tech baseline; each nation gets a `techLevel` (no effect until the tech milestone). Wars, alliances and ideologies are not modelled yet. `--start-year` and `--backstory-years` CLI options. Save schema v11. See docs/backstory-era.md.
- 2026-12-13: Tech and research built (placeholder numbers): research is a fourth budget line, nations split research points over four branches (agriculture, industry, extraction, science) by priority, and 19 techs in data/techs.json unlock along each branch's chain with small multiplier effects. Soft year gating (cost +20% per year ahead of the tech's historical year, never blocked), catch-up (cost -10% per related nation that has it, max 30%), two very expensive speculative techs (vertical farming, fusion power). Start techs come from the era and each nation's start level; `techLevel` is now the share of techs unlocked. Farming techs replaced the flat 2% a year food yield stopgap. The AI has a research decision. Military and nuclear techs, tech theft and era-dependent resource value are not included. Food and timber prices still hit the cap in some runs (balancing pass). Save schema v12. See docs/tech.md.
- 2026-12-13: Balancing pass built (placeholder numbers): `pnpm balance` runs 8 seeds for 50 years and prints stability, price caps, reserves, techs, trade, treasuries and growth against target bands; a light regression test guards it. Fixed: food, timber, ore and fuel prices no longer sit at the cap, finite reserves last the run, and the AI keeps a steady research budget. New deposit discovery (yearly chance per nation, helped by extraction techs and infrastructure spending; save schema v13). Trade stays thin (1 to 3% of output vs a 5 to 15% target) and needs more uneven resource geography. See docs/balance.md.
- 2026-12-13: Trade fix attempt (placeholder numbers): food and timber yields now cluster into rich and poor regions like ore and fuel (`worldgen.resources.clustering`), supply calibration retuned. Trade roughly doubled to about 3% of output but is still under the 5 to 15% target; the simple market (deficits only, floor prices in a glut, little treasury) limits it. Options noted in docs/balance.md. No save schema change.
- 2026-12-13: Trade target lowered to about 2 to 8% of output for the current simple market (Luka); a richer market (credit, transit trade, more tradable goods) is a possible later follow-up.
- 2026-12-13: War layer first slice built (placeholder numbers): divisions (infantry, armour, artillery in data/units.json) follow military industry; wars between neighbours form fronts along adjacent provinces, with stances and objectives, weekly combat (terrain, entrenchment, supply), occupation, war score, peace (winner takes occupied provinces except the capital) and truces. Casualties and war weariness lower war support and stability, war empowers the military faction, trade between enemies stops. The AI has a logged war decision (declare, save political capital, orders, ask for peace). Save schema v14. Deferred: generals, encirclement, air and sea war, blockades, partisans, nukes, military techs, alliances, full elimination of nations. See docs/war.md.
- 2026-12-13: Longer wars (Luka; placeholder numbers): a winner can only impose peace on an enemy whose war support, manpower or army has run out; fronts advance more slowly with stronger entrenchment and thinner supply for armies deep in enemy land; nations at war mobilise (higher force target, faster rebuilding); the AI never starts a war it would plainly lose. Wars now last roughly one to eleven months. See docs/war.md.
- 2026-12-13: Web front end first slice built (Luka chose PixiJS + React): the sim runs in a Web Worker; paper-style province map with six map modes (political, terrain, resources, culture, unrest, war), pan/zoom/select, top bar with date, pause and four speeds and hover breakdowns of the core numbers, side panel (province, nation, AI decision log), new-game flow (generate, regenerate, pick a nation), auto-pause when a war starts or ends. Outline geometry moved from the CLI into sim/worldgen/outlines.ts. The player nation is on autopilot (no player actions yet). See docs/web.md.
- 2026-12-13: Player actions built (Luka approved the plan): taking over a nation turns its AI off, and the web UI sends the existing actions through the worker (`applyActions` applies them between ticks with the same validation and costs). Bottom bar with full-screen panels over the blurred map: Budget (tax, shares), Cabinet (replace ministers), Research (priorities), Diplomacy (trade deals, embargoes, declare war), Military (stance, objective, peace), Titles; an inbox tab; auto-pause also names an attack on you. Parliament, laws, intelligence, newspaper and save/load in the UI are not built. See docs/web.md.
- 2026-12-13: Parliament and laws built (placeholder numbers): the five factions are the parties with seat shares; democracies hold elections every 4 years (seats re-split from power and approval, mandate adds political capital), other governments' seats follow faction power. Seven law categories with three levels each (data/laws.json); a change is voted by majority (democracy), blocked by an unhappy elite (authoritarian) or by one of the two strongest factions (monarchy), with an optional concession to buy a faction. Effects phase in over 3 years with an immediate stability shock; AI has a monthly law decision. Parliament and Laws panels in the web UI. Voted-out/opposition play, scandals and party platforms are not built. Save schema v15. See docs/parliament-laws.md.
- 2026-12-13: Events built (placeholder numbers): data-driven templates in data/events.json (12 starters) with trigger conditions, a yearly chance scaled by pressure (bigger, more repressive, longer-ruling nations get more), 2 to 3 options each costing political capital, and scheduled follow-ups for chains. Minister scandals can be fired cheaply (justified); blaming a minister for a disaster is possible but can come back as a backlash years later (scapegoating). Pending events wait for a decision (the AI decides monthly with logged reasons; unresolved ones take their default after a year). Major events pause and open the Events panel. Save schema v16. See docs/events.md.
- 2026-12-13: Diplomacy built (placeholder numbers): relations now carry opinion and trust, nations a betrayal score for broken treaties. Four treaty kinds (non-aggression, guarantee, defensive pact, alliance) in data/treaties.json, accepted by weighing opinion, trust, shared threat and common enemies, ratified by parliament in democracies, at most 2 binding commitments per nation. Partners at war can be joined (`joinWar`, casus belli ally); breaking a treaty or attacking a partner costs trust with everyone. Alliance and trade blocs form from 3 or more linked nations. The AI proposes, breaks and joins with logged reasons; offers to the player arrive in the Treaties panel. Military access, ultimatums, sanctions and puppets are not built; wars are somewhat rarer. Save schema v17. See docs/diplomacy.md.
- 2026-12-13: Intelligence built (first slice, placeholder numbers): each nation funds an agency with a share of revenue (`setIntel`, separate from the budget lines) and has a sixth minister, the intelligence chief. Agent networks grow per target nation (faster in a focus nation) and fade without funding; knowledge of a nation comes from borders, alliances, the network and fresh intel, and fogs the Nation and AI tabs (ranges or "unknown"). Operations: gather intel, steal technology, sabotage industry, fund opposition, counter-intelligence; exposure causes incidents (tension, opinion and trust drop). Authoritarian agencies also suppress visible unrest. The AI runs operations with logged reasons but still decides on the true world state. Intelligence panel and Intel map mode in the web UI. Propaganda and the newspaper come next. Save schema v18. See docs/intelligence.md.
- 2026-12-13: Newspaper built (first slice, placeholder numbers): the sim keeps a news log (wars, peace, treaties, elections, events, tech, exposed operations, resignations) and builds a world paper per month from it. Stories about a nation come through its press (state, licensed or free by the press-freedom law): a state press hides or spins bad news, and observers with good intel on that nation see the truth. A new propaganda operation plants false rumours in the world paper (retracted if exposed). The domestic paper tells the player's own country from a citizen's view, switches to the official line under censorship, and leaks pamphlets when factions are angry or hidden unrest builds. Typewritten News tab with a world/domestic switch in the web UI. Era-changing memos and law documents are not built. Save schema v19. See docs/newspaper.md.
- 2026-12-14: Fogged AI built (placeholder numbers): AI nations now see other nations through a believed view (`believedView`): army strength, tech level and stability are the truth blurred by a standing, per-pair error that shrinks with knowledge (agents, alliances, fresh intel) and sharpens after a gather-intel operation. The AI's war decision, orders, calls to arms, treaty threat sharing and tech-theft targeting use it; it is slower to attack a neighbour it knows little about and scouts first. Treasuries and other details are still read exactly. Wars per run stayed in band (0 to 4 per 50 years). Save schema v20. See docs/intelligence.md.
- 2026-12-14: Save and load in the web UI built (Luka asked for a storage interface so a desktop app can add file saves): a save file is one JSON (header plus the full game state) that is the same in the browser, in Export/Import and in a future desktop build; `SaveStorage` (list, save, load, remove) has an IndexedDB backend now and can get a file-folder backend later. Regular mode: Save / Load panel (save as new, overwrite, load, export, delete, import), yearly autosave plus a save on every pause. Permanent (ironman) mode: tick it when taking over a nation; one slot, autosaved, only Continue, no loading back or export. Saved games are also listed on the new-game screen. No sim change. See docs/web.md.
- 2026-12-14: Military techs and front arrows built (placeholder numbers): a fifth research branch with 8 military techs (attack, defence, supply, mobilisation effects, and the motorised division unlock; data/techs.json, data/units.json). Default research split is 22% on each old branch and 12% on military; the AI leans toward military at war. Save schema v21. On the War map mode each offensive objective is drawn as an arrow (yours in blue; enemy arrows only when your intel on them is good), and you can drag from a front province of yours into an enemy province to aim it (same `setFrontOrders` action as the Military panel). Generals, nuclear techs, air and sea war are not built. See docs/tech.md, docs/war.md, docs/web.md.
- 2026-12-14: Balance pass after the military branch (placeholder numbers): political capital is capped at 60 and capital above 20 bleeds 30% of the excess a year, so an unspent stock no longer sits at 100; the tech-count band is now 12 to 18 techs at year 50 (the tree has 27; a `research.costScale` of 1 is kept because raising costs barely changed the count and pushed treasuries to zero). No save schema change. See docs/balance.md.
- 2026-12-14: Leaders, coups and succession built (placeholder numbers): every nation has a leader character whose traits drive the AI; AI leaders die, democratic ones lose elections or hit a 12-year limit, monarchies pass to heirs. Coups (more likely with low stability, an angry military, long rule and a weak interior minister) and lone assassins can replace any leader; a coup makes a nation authoritarian. New `assassinate` operation. A coup or assassination of the player ends the game (game-over card, permanent save removed); the player's leader is ageless with no term limit (a democracy can still vote them out, see opposition play). Also a war stalemate rule ends frozen wars in a white peace. Save schema v22. See docs/leaders.md.
- 2026-12-14: Decrees and campaigns built (placeholder numbers): political capital (and sometimes money) can be spent on 10 decrees in data/decrees.json (rally, public works, crackdown, military pay, tax holiday, regional fund, austerity, national project, election campaign, propaganda drive) with cooldowns, government limits and effects reusing the event effect model; the propaganda drive censors the domestic paper and can backfire later. `issueDecree` action, AI decree decision with logged reasons, Decrees panel in the web UI. No save schema change (cooldowns live in events.lastFired). See docs/decrees.md.
- 2026-12-14: Richer market built (placeholder numbers): trade credit (a cash-short buyer borrows from a trusting seller up to 25% of a year's revenue, 6% interest, repaid from the treasury, default after 2 missed years costs trust and opinion), import tariffs (`setTariff`, cut volume, pay the treasury, annoy exporters, AI sets them), and transit trade through a third nation for pairs that do not touch (middleman cut 8%). Trade panel in the web UI. Uranium, rare metals and manufactured goods are not traded yet (no consumers; era features). Trade share barely moved (about 2 to 4%), zero-treasury runs got a little more common. Save schema v23. See docs/trade.md.
- 2026-12-14: Diplomacy extras built (placeholder numbers): free trade and intel-sharing pacts, supply contracts (resource, amount, fixed price, years, trust loss when broken), sanctions that also cut the target's trade with the sanctioner's treaty partners, ultimatums (tribute, a border province or a puppet; the target gives in to a much stronger army), and puppets/client states (tribute, no attacks on the overlord, fights its wars, may break free; also from a decisive peace). AI `pact` decision, Agreements panel in the web UI. Military access is NOT built (wars only form between touching nations; needs multi-party fronts). Save schema v24. See docs/diplomacy.md.
- 2026-12-14: Air and naval war built (placeholder numbers): each nation has an air force and (if coastal) a navy that follow military industry; per war an air mission (support the fronts, or bomb enemy industry) uses air superiority; a stronger navy blockades the enemy's sea trade (blockade news story); occupation policy (lenient, standard, strict) and partisan resistance in occupied provinces thin the occupier's supply and stability. AI chooses air missions and policy; Military panel controls. Naval invasions, air techs and map overlays are not built. Save schema v25. See docs/war.md.
- 2026-12-14: Rebellions, secession and incumbency fatigue built (placeholder numbers): provinces with high separatist unrest in an unstable nation grow rebels; held provinces yield nothing, cost stability and thin supply; the government can tolerate, suppress or concede (`setRebelPolicy`, AI chooses with logged reasons); rebels holding a province for years break it away to a bordering nation of the same culture (new breakaway nations are not built). Every leader, the player included, builds incumbency fatigue with years in office (lower stability, higher coup chance, reset by a new leader, eased by the rally and election-campaign decrees). Save schema v26. See docs/rebels.md.
- 2026-12-14: Economy depth part A built (placeholder numbers): manufactured goods, uranium and rare metals are now consumed and traded (goods made by civilian industry and wanted by people, more with each tech; rare metals needed by industry and research; uranium by power), and construction per province (farms, mines, factories, levels 0 to 3, paid from the treasury with yearly upkeep, AI builds by return and shortage). Nations specialise, so trade rose from about 2 to 4% to about 4 to 12% of output (band now 4 to 15%). Zero-treasury runs got worse. Save schema v27. See docs/economy-depth.md.
- 2026-12-14: Economy depth part B built (placeholder numbers): three sectors (agriculture, extraction, industry) can be private, mixed or state-owned via `setOwnership` (one step, cooldown, political capital, compensation or sale cash, faction reactions); state ownership gives treasury profit and wartime requisition but loses efficiency; the AI chooses by government type and war. AI nations now send pact, supply-contract and ultimatum offers to the player, answered with `answerOffer` in the Agreements panel (declined ultimatums can mean war). Save schema v28. See docs/economy-depth.md.
- 2026-12-14: Population groups built (placeholder numbers): each nation's people are split into workers, farmers, middle class and elite (shares follow industrialisation), each with a living standard (food, goods, welfare, taxes, stability) and an opinion of the government that feeds the matching faction's approval (20% blend); provinces have a living standard too, and poverty in a minority province raises separatism. The domestic paper reports struggling classes. Population panel in the web UI. Migration, class-specific policies and per-class voting are not built. Save schema v29. See docs/population.md.
- 2026-12-14: Era features built (placeholder numbers): ideologies are now a real system (liberal, conservative, socialist, nationalist, religious, plus communist and fascist in early eras; data/ideologies.json): each nation has one drawn from the era and government type, same or close ideologies raise opinion and make treaties easier, opposed ones lower both, alliance-grade treaties across opposed ideologies anger the ideological bloc, new leaders may change the ideology and ideologies spread slowly between well-liked neighbours; Ideology map mode. Resource demand changes with tech (timber falls, fuel and ore rise). Inbox and event memos are typed until 1985, then computer messages; law documents keep the official look. Save schema v30. See docs/era-features.md.
- 2026-12-14: UI polish part 1 built (placeholder colours): dark theme only with bundled fonts (Inter, Lora, Courier Prime), semantic accent colours, light paper kept for law documents, memos and the newspaper; top bar has the date and a map-layer dropdown on the left, coloured stat chips in the middle and speed controls on the right; bottom bar is grouped (Economy, Politics, Foreign, War, Game) with icons and badges; side panel has a key-number strip. No sim change. Atlas map, flags, panel polish and sound effects come in parts 2 and 3. See docs/web.md.
- 2026-12-14: UI polish part 2 built (placeholder colours): printed-atlas map (deep-blue sea with water-lining rings, parchment-blended land in every map mode, finer borders, paper grain), serif letter-spaced nation names along each nation's long axis with a procedural flag beside them (also in the side panel), clearer hover and selection outlines. No sim change. See docs/web.md.
- 2026-12-14: UI polish part 3 built (placeholder sounds and colours): consistent panel tables, hover breakdown on output, start-year field and auto-pause setting (major events, all messages, never) on the new-game screen and in a top-bar settings popover with volume and mute, synthesised sound effects (button click, event chime, war alarm; no music, no audio files). Settings live in the browser, not in saves. No sim change. See docs/web.md.
- 2026-12-14: Opposition play built (placeholder numbers; Luka approved the plan): a player democracy can now lose an election; the nation goes to the AI and the player leads the opposition with their own political capital and a support figure. Actions: campaign, expose a scandal (real or false, which can backfire), oppose a recently changed law, strike a faction deal, call a no-confidence vote. At each election support is weighed against the government mandate; winning restores the player as leader, losing keeps them in opposition. The clock runs fast and auto-pauses at elections and scandals; a coup against the shadowed democracy ends the game. Opposition parties as separate AI players, campaigning on policies and starting in opposition are not built. Save schema v31. See docs/opposition.md.
- 2026-12-14: Generals built (placeholder numbers): each nation has a corps of 3 generals (skill, loyalty, ambition, popularity, trait aggressive/cautious/logistician); each side of a war has a commander whose skill and trait move attack, defence and supply by up to about 12%; victories raise popularity and heavy defeats can kill or sack a commander; corps retire and replenish. A popular, ambitious, disloyal general raises the coup chance (more when commanding) and becomes leader if a coup succeeds. Military panel has a Generals table, commander selector and Fire (costs political capital, angers the military); AI picks commanders by skill minus coup risk with logged reasons. Save schema v32. See docs/generals.md.
- 2026-12-14: Nuclear weapons and air/naval/nuclear tech branches built (placeholder numbers; Luka approved the plan and added rare nuclear disasters): research has eight branches (new air, naval and nuclear, 15 techs; air and naval raise air power and navy strength). A nation with fission can start a nuclear programme (political capital, then yearly money and uranium); the first weapon is tested publicly, programmes can be exposed by foreign knowledge, and the arsenal grows to 12. Nuclear powers deter attackers in the AI's war decision and their treaty partners give an umbrella. `launchStrike` (bomber, missile or submarine, cut by air and missile defence) devastates a province for decades, kills part of its people and brings world outrage and a home shock; the AI uses it very rarely. Reactor and test accidents are rare events that can contaminate a province. Military panel has a Nuclear section and launch with confirm; devastated provinces are tinted dark on the map. Save schema v33. See docs/nuclear.md.
- 2026-12-14: War appetite built (placeholder numbers): the AI war decision gains a "long peace in the world" reason (0.6 x years without any war / 10, capped) so quiet worlds get wars without raising the rate in busy ones. Stateless (no save schema change). Zero-war worlds in 16 seeds x 50 years fell from 7 to 2. See docs/war.md.
- 2026-12-14: Government bonds and credit ratings built (placeholder numbers; Luka asked for ratings A to D only): nations can borrow by selling bonds (`issueBonds`, `repayBonds`) up to a limit set by a credit rating from debt against a year of revenue, stability and war; the rating also sets the interest rate (3% to 15%), paid from the treasury before discretionary spending. Two years of unpaid interest is a default: half the debt is written off, trust and opinion fall with everyone, stability takes a shock, the bond market closes for 8 years. AI borrows when cash is thin and repays when comfortable. Debt section in the Budget panel. A choice event on default and bonds held by other nations are not built. Save schema v34. See docs/debt.md.
- 2026-12-15: Debt-crisis choice event built (placeholder numbers; Luka asked for austerity etc.): a year of unpaid bond interest now raises a major `debt_crisis` event instead of an automatic default. Options: austerity (resets the clock, small tax rise, stability and worker anger), a bailout from a friendly nation that takes over half the debt as a loan (disabled if no nation trusts and likes you enough and has the cash), repudiating half the debt, or doing nothing (default after a year). The AI picks with logged reasons. Bailouts from rivals with a harsh price are not built. Save schema v35. See docs/debt.md.
- 2026-12-15: Opposition fixes (placeholder numbers; from Luka's playtest): while the player leads the opposition, their old nation's events, treaty offers, caught agents and resignations no longer pause the game or land in the inbox as decisions (scandals still do, so they can be exposed). The election win chance no longer compares support to the raw mandate (support only settles at 1 - mandate, so a mandate above 0.5 made winning back power nearly impossible, 3% from year 5 in most test worlds): chance = 0.35 + 2 x (support - (1 - mandate)) - 1.0 x max(0, mandate - 0.5) + deals, and a lost election cuts support by 10% instead of 20%. The no-confidence vote uses the same formula. No save schema change. See docs/opposition.md.
- 2026-12-15: Monthly pulse built (placeholder numbers): 17 small minor events in data/events.json (11 everyday, 6 minister proposals per ministry, free to decline) add roughly one thing to read or decide per nation per month; the domestic paper reacts to recent events (`recentEvent`), varies its order and adds an ordinary-life filler. No save schema change. See docs/events.md, docs/newspaper.md.
- 2026-12-15: Coup rework built (placeholder numbers; Luka asked that coups stop coming out of nowhere and confirmed a failed attempt is survivable): the yearly risk (stability, unhappy military, tenure, fatigue, generals, interior minister) now starts a visible conspiracy that grumbles (rumours in the domestic paper) for at least 3 months, then plots (inbox warning, naming the plotter if the interior minister or intelligence chief is good enough) for at least 3 more, and only then attempts. A failed attempt is survived at a stability and military-approval cost; a successful one still ends the game for the player. Counter-measures `counterCoup`: arrest, appease, sweep. Risk meter with hover breakdown in the Cabinet and Military panels. AI nations use the same model with newspaper build-up. Save schema v36. See docs/coups.md.
- 2026-12-15: LAN multiplayer built (the owner decided the rules; multiplayer moves out of "maybe much later" in practice, the brief is not rewritten yet): an authoritative host (`pnpm host`, new `server/` package, Node + WebSocket on port 5174) runs the sim and serves the web app; players join from their browsers with `?join=ROOM`, each claims one nation and the AI runs the rest. The run loop, inbox, auto-pause and autosave moved into an environment-free `GameSession` (new `session/` package) shared by the web worker and the host. Rules: anyone can pause, unpausing needs every connected player Ready and a 10 s countdown; the game runs at the slowest speed asked for; no auto-pause in multiplayer; a disconnected nation runs untouched for 60 s, then the AI covers until the player reconnects; an overthrown player spectates or takes a free AI nation; host-side saves keep the seats; no ironman. Game over and opposition are now per nation (save schema v38 after merging the coup rework and construction's v36, older saves rejected). Coup warnings and failed attempts reach only the player whose nation is affected; an AI-covered nation's conspiracy is still that absent player's, and a successful coup against it is their fall. Every client still receives the full state (fine on a LAN); per-player filtering and chat are follow-ups. See docs/multiplayer.md.
- 2026-12-15: Map look part A built (web only, no sim change): the land is drawn by a WebGL2 shader (rugged crisp outlines, hairline province borders dashed when occupied, flag-filled nations on the Political layer, hatched border band, relief and grain, hover = full hatch, darker band and a big italic nation name). City dot sizes and the capital star, province names in the hover card, sharp text at any zoom, sea names and waves, legends and rivers follow in part B. See docs/web.md.
- 2026-12-15: Construction takes time and gets a map tool (placeholder numbers; Luka approved the plan): building a farm, mine or factory level is paid up front and then takes time depending on the level (about 1 month, half a year, a year for levels 1 to 3), one project per province and a few at once (slots grow with civilian industry), a little faster with infrastructure spending; projects pause under occupation or rebels, can be cancelled for half the price, and the AI uses the same queue. The bottom bar's Construction button opens a map tool: provinces shaded by expected return, progress rings, hover-card cost and build time, click to build, a tool bar with the queue; the old table is one click away. Save schema v37. See docs/economy-depth.md.
- 2026-12-15: Map look part B built (web only, no sim change): city dots in three sizes by population with a star on each capital (they stay small when zooming), province names only in the hover card, generated sea and ocean names in faint italic serif, faint wave lines in the sea, thin rivers derived from elevation, and a per-layer legend bottom left. See docs/web.md.
- 2026-12-15: Pacing built (Luka decided; web and session only, no sim or schema change): five speeds of 1, 3, 7, 15 and 30 game days a second (a year is about 6 minutes down to 12 seconds; day ticks stay, fractions carry between beats), tooltips give the figure, Space resumes at the last speed used, opposition fast-forward starts at the top speed. In multiplayer the game still runs at the slowest speed anyone asks for, and a major event for any human drops everyone to 1x instead of pausing. See docs/web.md, docs/multiplayer.md.
- 2026-12-15: Helper built (Luka approved the plan; web only, no sim or save change, never pauses): first-time tips per panel, a first-steps checklist that ticks off by itself, problem alerts (`advisorNotes`: treasury, food, stability, war support, coup plot, idle research, unpaid bond interest, rebels; once a month, not repeated within 6 months) as memos from a chief of staff in a new Advisor side tab, a glossary "?" in every panel header, and a Helper on/off plus Reset tips in settings. Texts in web/src/help/tips.json. See docs/web.md.
- 2026-12-15: Authoritarianism part A built (placeholder numbers; Luka approved the plan: hybrid model of constitution laws plus a meter): four constitution laws (elections, executive power, courts, security services; level 0 most authoritarian) need 60% of votes cast in a democracy; an authoritarianism meter (0 to 100, derived from six laws, hover breakdown) lowers opinion between nations with different meters and builds hidden unrest above 50; suspending elections turns a democracy authoritarian, free elections turn an authoritarian state democratic (shock, election within a year), managed elections lean the vote to the government; coups close the constitution (junta); a shadowed democracy that stops being one sends the player's opposition underground. AI scores constitution steps with logged reasons. Government label shows the sub-type. Save schema v39. See docs/authoritarianism.md.
- 2026-12-15: Authoritarianism parts B and C built (placeholder numbers; Luka decided: keep the 60% supermajority and add a crisis route that skips the vote, high capital cost, impeachment risk): emergency powers in a war, unrest, rebellion or coup plot (rule by decree for a year, constitution changes without a vote, extensions cost more, the human ruler can be impeached) and a self-coup (military approval needed, chance shown before confirming; failure impeaches a democratic ruler or starts a plot against a monarch); authoritarian sub-types (one-party, junta, personal rule) with their own capital and coup-risk profiles, switchable freely in the first year then for capital; staged revolutions in authoritarian states (protests, mass movement, attempt; counters concede, crack down, reform; success gives a democracy or a new one-party state, game over for the player unless they lead the underground opposition, who return to power); suspending elections or a self-coup costs trust with democracies. The AI uses all of it with logged reasons. Regime card in the Laws panel. See docs/authoritarianism.md.
- 2026-12-15: Full annexation built (placeholder numbers; Luka approved the plan): a winner with a war score of 0.8 and the loser's capital occupied picks peace terms (land, puppet or annex); puppets can be absorbed at any time; both cost political capital by the target's population. An annexed nation stays in the list as defunct (no provinces, out of the tick, AI, market and UI lists), its treaties, deals and agents end, annexed provinces start with rebels, the annexer pays integration costs for 10 years and the world's opinion of it falls. Annexing a human ends their game (conquered). AI winners choose terms with logged reasons. Save schema v40. See docs/annexation.md.
- 2026-12-15: Money rebalance built (placeholder numbers; Luka approved the plan after testers found no way to make money): the budget is explicit (each of five lines, intelligence now one of them, is a share of revenue spent exactly; under 100% saves, over runs a deficit; no automatic spending of surplus), a cash ledger gives a full income/expense table in the Budget panel and a treasury hover with net per year and months until empty, a dry treasury sells bonds then cuts lines in proportion, start cash is a year of revenue, every building shows cost, time, upkeep, return and payback before it is built (factory cost raised for about 3-year payback), the AI plays the explicit model, and the advisor warns of deficits. New `cash-yrs` balance metric. Save schema v41. See docs/money.md.
- 2026-12-16: PR 57 follow-ups (Luka): the construction map shows an icon (barn, mine, factory) with the built level as x/3 on every province of yours, and its hover card is exclusive to the tool (province, level, cost, time, upkeep, return, payback) and appears instantly; events are rarer (base rate x0.7) and calm down with a backlog (full rate up to 3 waiting, then 1 / (1 + extra), `eventCalm`). No schema change. See docs/money.md, docs/events.md.
