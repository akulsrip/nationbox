# Newspaper (first slice)

All numbers are PLACEHOLDERS (`balance.newspaper` in `data/balance.json`, story text in `data/newspaper.json`).
Code: `sim/src/systems/news.ts`. Web: News tab in the side panel (`web/src/ui/NewsTab.tsx`).

## What is built

- **News log** (`state.news`): every tick, `recordNews` compares the state before and after the tick and
  records notable things: wars declared and ended, treaties signed and broken, elections, events
  (strikes, scandals, floods and so on, via `data/newspaper.json` `events`), tech unlocks, exposed
  intelligence operations and minister resignations. Capped at 300 entries and 6 issues of age.
  Nothing else in the sim writes to it, except propaganda (below).
- **World paper** (`worldPaper`): one issue about every 30 days, up to 5 stories (at most 2 per nation),
  most important first; a quiet month prints a filler. Pure and deterministic: the same state gives the
  same paper.
- **Bias.** A story about a nation comes through that nation's press (law `pressFreedom`: 0 state, 1
  licensed, 2 free). Bad news about a state-press nation is dropped 60% of the time and otherwise spun
  30% of the time (licensed: 15% and 30%; free press: never). Spun stories are tagged "state press".
  An observer whose knowledge of that nation is at least 50% (agent network or an alliance) sees the
  true story tagged "our sources". Your own nation's news is never biased for you.
- **Propaganda** (new intelligence operation): plants a false rumour about the target in the world
  paper (tag "unconfirmed") and costs the target a little stability and ideological approval. Agents
  who know the target well see through it. If the operation is exposed, the rumour is retracted
  ("retracted") and an incident is logged like any other.
- **Domestic paper** (`domesticPaper`): up to 4 stories from a citizen's point of view (food, war
  weariness, stability, taxes, wages, or an ordinary week). A state press prints the official version;
  a licensed press does so half the time. Under censorship, angry factions (approval below 30%) and
  hidden regional unrest leak underground pamphlets, a hint of pressure building. A free press has none.
- **Web.** Typewritten-look tab with a world/domestic switch and Earlier/Later issue buttons.

## Not built yet

- Era-changing memo looks (hand or typewritten, then computer messages) and law proposals as formal
  documents.
- Propaganda that boosts your own image; stories planted that are about true events.
- Alerts when a new issue is out, a volume setting, and many more story templates (this is a small set).
- The AI does not read the papers or react to rumours.

Save schema v19 (`GameState.news`).

## Livelier domestic paper (monthly pulse)

Domestic stories can have a `recentEvent` condition (that event template came up or was resolved within the last two issues), so the paper reacts to strikes, fires, hard winters, parades and the like. Specific stories now appear in a varying order each issue, and one of seven ordinary-life filler stories rounds off the page when there is room (it still carries the page alone when nothing else fits).
