# Authoritarianism: constitution laws and the meter (part A)

All numbers are placeholders in `data/laws.json` and `data/balance.json` (`laws.constitutionMajority`, `authoritarianism`).

## Constitution laws

Four more law categories, grouped "Constitution" (level 0 is the most authoritarian):

| Law               | 0              | 1                | 2                   |
| ----------------- | -------------- | ---------------- | ------------------- |
| Elections         | suspended      | managed          | free and fair       |
| Executive power   | rule by decree | strong executive | checks and balances |
| Courts            | pliant         | deferential      | independent         |
| Security services | secret police  | broad powers     | limited powers      |

Start levels: democracy all 2, authoritarian all 0, monarchy all 1. Moving towards 0 pleases the military and angers the ideological bloc, workers and regional groups. Effects reuse the law model: hidden-unrest suppression, plus two new keys: `politicalCapital` (a year, repression and decrees are a cheap way to govern) and `coupRisk` (security services make a coup harder; shown as a "Security services" term in the coup risk breakdown). The authoritarian and monarchy government types had their base political capital and suppression lowered by the same amounts so existing balance holds.

A democracy needs `constitutionMajority` (60%) of the votes cast to change a constitution law; other governments keep their veto or advisory rule.

## The meter

`authoritarianism(nation)` is derived, never stored: 0 to 100 from elections, executive, courts, security, civil rights and press freedom (weights in balance.json, elections heaviest). `authoritarianismTerms` gives the breakdown for the hover. Effects:

- Opinion between two nations falls by `opinionPerGap` per 100 points of meter difference (added to the opinion target in `updateDiplomacy`).
- Above 50, every nation builds extra hidden unrest (`unrestPerMeter` at 100), added to `lastTick.unrest`; suppression hides it, the pressure stays.

## Flipping the government type (`systems/regime.ts`, run before the laws each tick)

- Elections suspended in a democracy: the government becomes authoritarian (`nation.regime = 'personal'`), no more elections, news story.
- Elections made free in an authoritarian state: it becomes a democracy with a stability shock (`democratisationShock`), the first election within a year, news story.
- Managed elections in a democracy stay a democracy, but the mandate gets `managedMandateBonus` at each election (so the ruler is harder to vote out).
- A monarchy keeps its type whatever the elections law says.
- A successful coup sets the constitution to level 0 and the regime to `junta`.
- `nation.regime` (`oneParty`, `junta`, `personal`; null for democracies and monarchies) is the sub-type shown in the government label. Only `personal` and `junta` are set so far; one-party states and revolutions come in part C.

## Opposition play

If the shadowed democracy stops being a democracy, there are no elections to win: the player's support decays (`undergroundDecayPerYear`) and the Opposition panel says so. The way back (a revolution) is part C.

## AI

The monthly law decision includes the constitution, one step at a time. Moving towards control gets reasons from an aggressive and incautious leader, a hardline ideology (nationalist, communist, fascist), unrest, war and a strong military against a flat respect for the constitution; opening up gets reasons from a liberal ideology, a strong ideological bloc and good stability. Votes still apply, so backsliding in a democracy needs a 60% majority: in 16 worlds x 50 years no democracy suspended its elections by vote (`pnpm balance` now prints `slide` and `demo` columns). The AI's route to dictatorship is the coup (which closes the constitution) until part B adds emergency powers and the self-coup.

## News and interface

World paper: "suspends elections" and "opens its elections" stories; domestic paper: a heavy-hand story above meter 70. Laws panel: Constitution group with the meter and its terms; Nation tab shows the meter (hover for the breakdown) and the government label with its sub-type.

Save schema 39 (new `nation.regime`, new law categories).
