# Nuclear weapons, air and naval techs (placeholder numbers)

Numbers live in `data/balance.json` (`nuclear`) and `data/techs.json`.

## Tech branches

Research now has eight branches (default split 20/20/20/20 on the first four, military 10%, air
4%, naval 3%, nuclear 3%).

- **Air** (5 techs): raise air strength and air superiority (`airPower`). `strategic_bombers`
  unlocks bomber delivery.
- **Naval** (5 techs): raise navy strength and blockade power (`navyPower`). `ballistic_submarines`
  unlocks submarine delivery.
- **Nuclear** (5 techs): `nuclear_fission` (can start a programme), `atomic_weapons` (first weapon),
  `thermonuclear_weapons`, `ballistic_missiles` (missile delivery), `missile_defence` (blunts
  incoming missiles). Small attack, defence or output effects.
- The AI shifts research toward air or naval at war and toward nuclear under tension.

## Programme and arsenal (`systems/nuclear.ts`)

- `startNuclearProgramme` (needs fission, costs 4 political capital) starts it. Each year it costs
  12% of revenue and 0.04 uranium (progress scales with how much uranium is on hand, so nations
  without uranium must import it) and fills in about 6 years, faster with research speed.
- When complete and `atomic_weapons` is known, the first weapon is tested publicly (news story,
  opinion hit with neighbours). Then 0.6 warheads a year are added, up to 12.
- Before a test, others find the programme out at 0.8 x their knowledge of the nation per year
  (news story, smaller opinion hit). Stockpile size is never shown for foreign nations.

## Deterrence

The AI's war decision subtracts 2.5 for a publicly nuclear-armed target and 1.2 for each nuclear
treaty partner (alliance or defensive pact) of the target (an umbrella).

## Strikes

`launchStrike` (in a war, 30 days apart) picks the best delivery: bomber 60%, missile 85%,
submarine 90%; bombers are cut by the target's air share, missiles by the target's
`missile_defence`. A hit devastates the province (yields drop in proportion, heals 2% a year), kills
half the province's share of the population, cuts the enemy's forces by 8% and shocks its stability
and war support. The user suffers world outrage (opinion and trust with partners, betrayal
score), a stability and war support drop and angry ideological and workers factions. A failed
strike still costs the warhead and 40% of the outrage.

The AI launches only when losing badly, with an aggressive leader, against an enemy that cannot
retaliate; it logs the reasons.

## Disasters

Two rare events in `data/events.json`: a reactor accident (any nation with fission) and a test
accident (a nation with a programme). Both can contaminate a province (the same devastation
effect) and be played down or blamed on a minister.

## Not built

Non-proliferation treaties, nuclear winter, missile defence beyond a delivery penalty, bluffing
and nuclear threats, allied retaliation (the outrage is the only reaction), naval invasions.

## Follow-up tuning (Luka)

Uranium deposits are a little commoner (noise threshold 0.72 to 0.68). Nations that know fission
keep 0.2 uranium out of reach of power use, so a programme can draw on it. The programme costs
4 political capital (6 was never affordable for the AI, which spends capital as it comes). The AI
never lets agriculture fall under 15% of research (target 26%).
