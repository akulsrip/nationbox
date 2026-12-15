# Leaders, coups and succession

All numbers are PLACEHOLDERS (`data/balance.json` under `leaders`, `data/intel.json`,
`data/newspaper.json`). Code: `sim/src/systems/leaders.ts`. Save schema v22.

## Leaders

Each nation has a `leader` (name from its culture, birth year, year taking office, how they came to
power, traits). The nation's `traits` (aggressive, cautious) are a copy of the leader's, so the AI
changes behaviour when the leader changes. Starting leaders have already ruled up to 12 years.

- **AI leaders** die (chance a year = 0.004 x (age - 55) past 55). In a democracy the leader is
  replaced at an election with chance 0.8 x (1 - mandate), always after 12 years in office. A new
  leader gets fresh random traits; in a monarchy an heir keeps half of the old ruler's traits.
- **The player's leader** is ageless, has no term limit and is not voted out (opposition play is a
  later item).

## Coups and assassinations

- Yearly coup chance = (0.004 + 0.02 x (0.5 - stability) + 0.03 x military power x (1 - military
  approval) + 0.0003 x years in office) x (1 + 0.6 x (0.5 - interior minister skill)). A coup
  installs a more aggressive leader, makes the nation authoritarian, empties its political capital,
  and strengthens the military faction. It costs a little stability (0.04).
- A lone assassin strikes with 0.2% a year, more in unstable nations.
- New operation **assassinate** (needs a 60% agent network, 8 political capital, high exposure risk
  with a grave incident when caught). On success the target's leader is replaced.
  The AI considers it only at war, with a large diplomatic-risk penalty.
- The wartime rise in spy operations comes from the existing AI weighting (sabotage, rebels,
  propaganda and gather-intel all get a bonus "at war"), so no extra assassination modifier.
- A coup or assassination of the **player** appends to `gameOvers` (per nation since schema v36:
  `gameOverOf(state, nationId)`), ends their opposition if they led one and hands the nation to the
  AI. A nation the AI only covers for an absent multiplayer player (`aiCover`) counts as the
  player's for this, and its leader stays ageless. Other human players (multiplayer) are not affected: each stays open to coups, assassins and
  elections. The web UI shows a game-over card (start a new world or watch on) and removes a
  permanent save.

## News

Coups, assassinations and successions appear in the world paper (a state press spins them).

## Also fixed

A war stalemate rule (`war.stalemateYears` 3, `stalemateScore` 0.05): a war that old with a score
near zero ends in a white peace. A 21-year frozen war (both sides on hold, no political capital
to ask for peace) showed up in the balance run.

**Update (coup rework):** the yearly coup chance described above no longer rolls a coup directly; it starts a visible conspiracy with stages and counter-measures. See docs/coups.md.
