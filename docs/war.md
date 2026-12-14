# War layer (first slice)

All numbers are PLACEHOLDERS in `data/balance.json` (`war`) and `data/units.json`. Code is in
`sim/src/systems/war.ts`; the AI side is `warOptions` in `sim/src/ai/decide.ts`. Save schema v14.

## What exists

- **Forces.** Each nation keeps divisions of three types (infantry, armour, artillery, in
  `data/units.json`). The army follows military industry: it grows toward
  `divisionsPerMilitaryIndustry` x industry, paid in manpower, ore and fuel from the nation's pool
  and stockpile, and is disbanded slowly when industry shrinks. Existing military upkeep still
  applies, so there is no new currency.
- **Declaring war** (`declareWar`). Only on a neighbour (land border or strait), at most one war
  per pair, not during a truce. Costs political capital (`declareCost`), more without a casus
  belli (a grudge or a claim of at least `casusBelliThreshold`), which also costs war support.
- **Fronts.** Formed automatically: every pair of adjacent provinces held by opposite sides
  (land borders weighted by length, straits at `straitWeight` and half attack). Each side's forces
  in the war are spread over its fronts, favouring pairs that lead to its objective province.
- **Orders** (`setFrontOrders`): a stance per side (`hold`, `defend`, `advance`) and an optional
  objective province on the front. Attackers advance, the others defend with a stance bonus.
- **Combat** every `combatEveryDays` (7): attack versus defence per front pair, where defence
  counts stance, terrain (province elevation), entrenchment (builds on quiet fronts) and the
  supply of the side (ore and fuel satisfaction, hurt by lost territory and thinned by every
  province held abroad, `advanceSupplyPenalty`). Both sides lose divisions in proportion to the
  strength engaged. A province falls when its progress reaches 1; progress per week is low and
  capped (`advancePerWeek`, `maxAdvancePerWeek`), and entrenchment can nearly double defence
  (`maxEntrenchBonus` 1.5), so wars last months, not days.
- **Mobilisation.** A nation at war raises its force target by `mobilisationTargetBonus` (50%) and
  rebuilds divisions `mobilisationBuildFactor` (3x) faster, still limited by manpower, ore and
  fuel on hand. Reinforcement therefore drains manpower during a long war.
- **Occupation.** A fallen province keeps its owner but is held by the enemy: it yields nothing
  to its owner, shrinks the owner's supply, lowers its stability, and drains the occupier's
  political capital every year.
- **Links to the nation layer.** Casualties and war weariness lower war support; low war support
  lowers stability; war raises the military faction's power; trade between nations at war stops
  and their tension stays high.
- **Peace** (`proposePeace`, costs `peaceCost`). A winner can only impose terms on an enemy whose
  will or means are broken: war support under `surrenderWarSupport`, manpower under
  `exhaustedManpowerShare` of the conscriptable pool, or forces under `exhaustedForcesShare` of
  what its industry supports (`brokenWill`). A loser is heard once the winner is war-weary
  (`winnerWarSupport`). A war without a clear winner can end after `stalemateYears`. The AI only
  asks when it would be accepted, and never starts a war it would plainly lose (`outgunned`). The side with a war score above
  `winScore` takes the provinces it holds, except the loser's capital, and the loser keeps at
  least `minProvincesLeft` provinces. War score is the population-weighted share of enemy
  provinces held minus own provinces lost. At `autoSurrenderScore` the loser surrenders. After
  peace: all occupation between the pair is lifted, a truce (`truceYears`) blocks a new war, the
  loser's grudge grows, and relations are recomputed for the new borders.
- **AI.** One `war` decision a month, scored from named reasons and logged like the others: start
  a war (tension, grudge, claims, army edge, war support, leader traits, stability, casus belli),
  save political capital for one (other spending waits), change a war's orders from the army
  ratio, or ask for peace (losing, war-weary, or imposing terms). War comes first in the monthly
  turn because nations normally spend their political capital down to about zero.

## Measured (8 seeds, 50 years, default settings)

0 to 4 wars per world; each lasts about one to eleven months (before the longer-war changes:
days to weeks), typically a small neighbour that is overrun slowly; no rejected actions; stability,
treasuries, trade and prices stay where the balancing pass left them (`pnpm balance`, which now
also prints wars started and war-years).

## Military techs and the motorised division

See the military branch in docs/tech.md. Techs raise attack, defence, supply and the speed of
mobilisation; motorised divisions are unlocked by a tech. Armour and artillery do not get their
own tech effects, only the general attack and defence multipliers.

## Air, navy and occupation (placeholder numbers, `balance.war.air`, `.navy`, `.occupation`)

Code in `sim/src/systems/fleets.ts`. Save schema v25 (`Nation.air`, `.navy`, `.bombed`, `.blockade`, `.occupationPolicy`, `WarOrders.airMission`, `ProvinceState.resistance`).

- **Air.** Air strength follows military industry (0.25 per point, higher at war), costing ore and fuel, and is raised by the attack techs. Per war you set an air mission (`setAirMission`): `support` gives the side holding the sky up to +-15% on attack and defence in front combat, `bomb` makes the side with the larger air force (above 50%) cut the enemy's industrial output by up to 4% a week (capped at 40%, healing 50% a year). Air forces wear each other down every round, bombing missions twice as fast. No separate air techs yet.
- **Navy and blockades.** Coastal nations build a navy (0.12 per point of military industry). An enemy navy with the larger share (and at least 0.5 strength) blockades a coastal nation: sea-route trade is cut by up to 80% (`Nation.blockade`, recomputed every tick), land trade is not. Fleets wear each other down in proportion to the enemy's share. A `blockade` news story appears when it passes 30%. Naval invasions are not built: wars still only form between nations that touch.
- **Occupation policy** (`setOccupationPolicy`, 1 political capital to change): lenient (+30% resistance, 30% cheaper to hold), standard, strict (-40% resistance, 50% more political capital to hold and a small stability drain). The task wording "strict brings more yield" was not built: occupied provinces yield nothing in this model.
- **Partisans.** Each occupied province builds resistance (0.5 a year, +0.5 against an alien culture, times the policy), which fades when the owner holds it again. The occupier's front supply drops by up to 30% with the mean resistance, and its stability by 6% a year at full resistance. Peace and province transfers reset resistance.
- **AI.** The monthly war decision also chooses the air mission (bomb when the sky is 60% ours) and the occupation policy (strict above 50% resistance, lenient below 20%), with logged reasons.
- **Web.** The Military panel shows air, navy, bombing and blockade, the policy selector, an air mission selector per war and the partisan summary. Map overlays for blockade and resistance are not built.

## Generals

Each side has a commander that moves attack, defence and supply; see `docs/generals.md`.

## Nuclear weapons

See `docs/nuclear.md`.

## Deferred

Generals and coup risk, encirclement, naval invasions, partisan fronts and rebellions, nukes,
nuclear techs, air techs, alliances and blocs (wars are one nation against one), full elimination
of a nation (a rump of `minProvincesLeft` provinces always survives), peace terms other than
territory and puppets, and reparations.

## War appetite in long peace

The AI war decision has a "long peace in the world" reason: `war.ai.peaceRestlessness` (0.6) times the share of `peaceRestYears` (10) the world has been without any war (`calmYears`, derived from relation truces, so no saved state). It self-regulates: any war resets it. In a 16-seed run, worlds with zero wars in 50 years fell from 7 to 2; wars per world stay 0 to 8.
