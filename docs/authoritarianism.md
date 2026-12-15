# Authoritarianism: constitution, meter, emergency powers, regimes and revolutions (parts A, B, C)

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
- `nation.regime` (`oneParty`, `junta`, `personal`; null for democracies and monarchies) is the sub-type shown in the government label. See part C below.

## Opposition play

If the shadowed democracy stops being a democracy, there are no elections to win: the player's support decays (`undergroundDecayPerYear`) and the Opposition panel says so. The way back is a revolution (part C): if one succeeds in the shadowed nation, the underground opposition returns to power.

## AI

The monthly law decision includes the constitution, one step at a time. Moving towards control gets reasons from an aggressive and incautious leader, a hardline ideology (nationalist, communist, fascist), unrest, war and a strong military against a flat respect for the constitution; opening up gets reasons from a liberal ideology, a strong ideological bloc and good stability. Votes still apply, so backsliding in a democracy needs a 60% majority: in 16 worlds x 50 years no democracy suspended its elections by vote (`pnpm balance` now prints `slide` and `demo` columns). The AI's route to dictatorship is the coup (which closes the constitution) until emergency powers and the self-coup (part B); with them the AI backslides rarely too.

## News and interface

World paper: "suspends elections" and "opens its elections" stories; domestic paper: a heavy-hand story above meter 70. Laws panel: Constitution group with the meter and its terms; Nation tab shows the meter (hover for the breakdown) and the government label with its sub-type.

Save schema 39 (new `nation.regime`, new law categories).

## Part B: emergency powers and the self-coup (`systems/powers.ts`)

`balance.powers`.

- **Emergency powers** (`declareEmergency`, democracy or monarchy only): need a crisis (war, stability below 0.3, a rebel-held province or a coup plot). Costs 15 political capital, +50% for each yearly extension (declaring again while active extends). For a year the executive is set to rule by decree and a democracy can change constitution laws without the 60% vote (the law vote shows "no vote needed"), so elections can be suspended in one step. Costs ideological-bloc approval; a human ruler in a democracy can be impeached on declaring (25% x (1 - military approval)): the nation goes to the AI and the player to opposition play. They end by themselves (the previous executive level comes back) or by `endEmergency`; suspending elections ends them with the flip.
- **Self-coup** (`selfCoup`, democracy or monarchy, 20 capital, military approval at least 50%): chance from military power x approval, interior minister, intelligence chief and general loyalty (hover breakdown, `selfCoupTerms`), clamped 5% to 85%. The Laws panel shows it and asks for a confirm with the regime to build (personal rule or one-party). Success: constitution closed, authoritarian, parliament dissolved, a stability shock, ideological bloc anger, opinion and trust lost with every democracy. Failure: a democracy impeaches its ruler (player to opposition play), a monarchy's officers start a revealed plot.
- AI: the monthly law decision gains options to declare or extend emergency powers and to seize power, scored by crisis, aggressive and incautious leader, hardline ideology, chance of success, against respect for the constitution and cost. Constitution steps under an emergency then pass without a vote, which is how AI democracies can slide.
- Saving: a democracy or monarchy led by an aggressive leader (0.5 or more) in a crisis keeps its political capital (routine budget, tax, trade, research and decree decisions see none) until it can afford emergency powers; the AI also reconsiders its budget only every third month (it used to shift it nearly every month and spent about all its capital on 1-point changes). Headless 16 worlds x 50 years: about 25 emergencies, 8 self-coups, 4 democracies that turned authoritarian by their own hand, no rejected actions.
- News: "declares a state of emergency", "leader dissolves the old order".

## Part C: regimes, revolutions, foreign reaction

- **Sub-types** (`nation.regime`, `balance.authoritarianism.regimes`): one-party (no extra capital, coup risk -20%, ideological bloc likes it), military junta (+3 capital, coup risk +25%, military likes it, business wary), personal rule (+1 capital). A coup makes a junta; suspending elections or a self-coup makes personal rule (the AI picks one-party for communist and fascist leaders); a junta run by the AI hands over to one-party or personal rule after `juntaYears`. `setRegime` switches personal and one-party: free within a year of the regime starting (the choice at the flip), then 15 capital. When an AI personal ruler dies there is a 30% succession crisis (stability loss and a plot by rival claimants).
- **Revolutions** (`systems/revolution.ts`, authoritarian states only): a staged movement like coups: protests (inbox note, world and domestic stories), a mass movement after 3 months, an attempt after 4 more. The yearly risk is made of hidden dissent, low stability, angry workers and ideological bloc, years of the same rule, less secret-police and recent reforms (hover in the Laws panel). Counters (`counterRevolution`): concede (free elections: peaceful democratisation), crack down (backfires 35% of the time, angers workers), reform (money, lowers the risk for two years). Success: a democracy, or with 25% a new one-party state; the leader is replaced. Against the player it is game over ("Toppled"), unless the player leads the underground opposition, who then returns to power as leader. The AI answers a movement with logged reasons.
- **Foreign reaction:** suspending elections costs opinion and trust with every democracy (a self-coup costs more); opening up earns a little back.
- Interface: Regime card at the bottom of the Laws panel (emergency, seize power with confirm, regime switch, revolution risk and counters).
- Saves: still schema 39 (this PR's version): new `regimeSince`, `lastSelfCoup`, `emergency`, `revolution` on nations.
