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

## Deferred

Generals and coup risk, encirclement, air and sea war, blockades and naval invasions,
partisans and rebellions as fronts, nukes, nuclear techs, alliances
and blocs (wars are one nation against one), full elimination of a nation (a rump of
`minProvincesLeft` provinces always survives), peace terms other than territory, and reparations.
