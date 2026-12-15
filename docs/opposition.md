# Opposition play (placeholder numbers)

A player who rules a **democracy** can lose an election: at each election the same roll that replaces AI leaders
(`leaders.electionReplaceChance` x (1 - mandate)) applies to the player, with no term limit. Monarchies and
authoritarian states cannot vote the player out; a coup or assassination still ends the game.

## What happens

- `voteOut` (systems/opposition.ts): the nation goes back to AI control with a new leader, and
  an entry in `GameState.oppositions` (one per nation since schema v36, so several players can be in opposition at
  once in multiplayer; `oppositionOf(state, nationId)`) records the player's own leader, **support** (0..1, starts at 0.45), the opposition's own
  **political capital** (starts at 20, +8 a year, cap 40), deals, cooldowns and delayed backlashes. Save schema v31.
- Each tick `updateOpposition` regrows capital and moves support toward the government's disapproval
  (1 - mandate) by 50% of the gap a year, and applies backlashes that come due.
- At each election in that nation the player wins with chance
  `clamp(0.35 + 2 x (support - (1 - mandate)) - 1.0 x max(0, mandate - 0.5) + 0.05 x deals, 0.03, 0.95)`: support settles at 1 - mandate, so an idle opposition has about the base chance and a popular government keeps an incumbency edge. A lost election now cuts support by 10%. A win puts the player's saved leader back in office
  and returns control. A defeat costs 20% of support, clears the deals and keeps the player in opposition (no game over).
- A coup against the shadowed democracy ends the game (the new regime has no place for an opposition).

## Actions (`nationId` is the shadowed nation; all fail outside opposition)

| Action               | Cost (PC)                                                    | Effect                                                                                                                                                          |
| -------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `campaign`           | 5                                                            | support + 0.12 x (1 - support)                                                                                                                                  |
| `exposeScandal`      | 6 if a pending event from `scandalTemplates` exists, else 10 | real: support up, every government faction's approval -0.05; false: 50% backfire (support -0.08 now and again after a year), else a small gain. Cooldown 1 year |
| `opposeLaw`          | 4                                                            | only for a law the government changed within 2 years, once per change: support up, factions that lost by the change -0.05 approval                              |
| `strikeDeal`         | 6                                                            | a faction's seats help at the next election: +0.05 chance each, max 3, used up at the election                                                                  |
| `callConfidenceVote` | 10                                                           | democracy only, cooldown 2 years; success chance is the same formula (limited to 5% to 90%): success calls an election now, failure costs 0.08 support          |

## Deviation from the plan

Laws pass at once in this game (there is no pending vote to block), so "oppose a law" cannot stop or delay one; it
costs the government approval among the factions that lost out and gains the opposition support instead.

## Web

- Bottom bar shows only Opposition, Parliament, Population and Save/Load while in opposition (so the player cannot
  act on the AI's nation); the Opposition panel has the actions above, the win chance with a breakdown tooltip and
  the next election date. The top bar shows capital, your support and the government's mandate.
- The clock jumps to the fastest speed when the player is voted out. It auto-pauses when you lose or win an election
  and when a scandal appears in the government (so it can be exposed).
