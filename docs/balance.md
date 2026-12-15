# Balancing pass

All numbers are PLACEHOLDERS tuned against the target bands below. `pnpm balance` runs 8 seeds
(1 to 8, default 6 nations) for 50 years each and prints one row per seed; `*` marks a value
outside its band. Options: `--seeds 1,2,3`, `--years 30`, `--nations 6`. The metrics live in
`cli/src/balanceMetrics.ts`, and a light regression test (`cli/test/balance.test.ts`, 2 seeds,
30 years, loose bands) guards against big regressions.

## Target bands

| Column    | Meaning                                                                 | Band          |
| --------- | ----------------------------------------------------------------------- | ------------- |
| stab.mean | mean nation stability over monthly samples                              | 0.4 to 0.6    |
| stab.min  | lowest stability any nation ever had                                    | at least 0.25 |
| cap%      | share of time the worst traded price sat at its cap                     | under 5%      |
| reserves% | finite reserves left at year 50 (of the start total, finds not counted) | 20 to 50%     |
| techs     | techs unlocked per nation at year 50                                    | 15 to 22      |
| res.share | mean research share of the budget (information, no band)                | n/a           |
| trade%    | annualised value traded as a share of total output                      | 5 to 15%      |
| zero$%    | nations with an empty treasury at year 50                               | under 33%     |
| cash-yrs  | median treasury in years of revenue at year 50                          | 0.3 to 1.5    |
| growth    | biggest final-over-start output ratio of any nation                     | under 3       |
| rej       | rejected actions                                                        | 0             |

## Before (after PR 11, 50 years)

```
seed  stab.mean  stab.min   cap%  reserves%  techs  res.share  trade%  zero$%  growth  rej
----  ---------  --------  -----  ---------  -----  ---------  ------  ------  ------  ---
   1       0.45      0.30  61.3*         2*   11.3      0.038    3.6*     83*    2.00    0
   2       0.44      0.27  87.2*         1*    9.0      0.029    4.1*     50*    1.65    0
   3       0.49      0.27  74.8*         1*  13.7*      0.054    3.8*     83*    1.80    0
   4       0.45     0.23*  62.5*         4*   11.8      0.035     6.0     83*    1.70    0
   5       0.46      0.33  82.2*         1*   11.0      0.035     5.8     67*    1.32    0
   6       0.51      0.36  73.0*         1*  13.8*      0.053    2.9*     67*    1.91    0
   7       0.44     0.19*  85.2*         1*  13.2*      0.043     6.6     50*    1.53    0
   8       0.46      0.32  75.5*         1*  12.5*      0.045    3.0*     67*    1.58    0

* = outside target band. Metrics with misses: priceAtCapWorst, reservesLeft, tradeShare, zeroTreasuryShare, techsFinal, stabilityMinEver
```

## After

```
seed  stab.mean  stab.min   cap%  reserves%  techs  res.share  trade%  zero$%  growth  rej
----  ---------  --------  -----  ---------  -----  ---------  ------  ------  ------  ---
   1       0.45      0.36    0.0        53*  12.3*      0.191    1.5*       0    2.13    0
   2       0.48      0.35  10.2*         32   10.5      0.133    1.3*       0    1.98    0
   3       0.51      0.38    0.0        63*   11.8      0.177    0.8*       0    2.55    0
   4       0.47      0.40    0.0         50   11.5      0.199    2.7*       0    2.24    0
   5       0.49      0.39    0.0         41   11.0      0.167    1.4*      17    1.82    0
   6       0.51      0.43    0.0         41  12.5*      0.204    1.5*       0    2.21    0
   7       0.46      0.28    0.0         39   11.0      0.141    2.0*      17    1.85    0
   8       0.48      0.37   5.9*         24  12.5*      0.195    1.7*       0    2.64    0

* = outside target band. Metrics with misses: reservesLeft, techsFinal, tradeShare, priceAtCapWorst
```

## What changed

- **Deposit discovery** (save schema v13). Each nation has a yearly chance (`resources.discovery`,
  0.15 at the reference infrastructure share, up to 2x with more infrastructure spending, times
  the extraction-efficiency techs) of finding a new deposit in one of its provinces. A find is a
  random finite resource (weighted toward ore and fuel), sized as a share of the world's start
  total. It adds to the province's reserves and to the flow it can yield (`ProvinceState.found`),
  so a province with no deposit can gain one. See `sim/src/systems/discovery.ts`.
- **Depletion rate** 0.02 to 0.034 of a deposit per year at full coverage, so reserves last
  about the whole run instead of running dry around year 50 (finds make up part of the flow).
- **Research share.** The AI had no standing wish for research, so budgets sank to 1 to 4% within
  five years, farming techs came late and food prices pinned at the cap. Added a baseline need
  (`research.baselineNeed`), a stronger resistance above the reference share
  (`research.saturationSlope`) and a "food supply barely above demand" reason. `pointsPerMoney`
  lowered to 0.3 so techs stay near the 7 to 12 band despite the higher share.
- **Supply headroom.** Calibration of timber, ore and fuel raised (1.8, 1.7, 1.7; food 1.7),
  and farmland now only degrades above 0.85 coverage (was 0.6), so land health stays near 0.9.
- **Trade.** Sellers now offer everything above one buffer (was two) and trade without a deal
  at 0.6 of the deal rate (was 0.4).

## Known remaining issues

- **Trade is still thin** (about 1 to 3% of output, target 5 to 15%). Nations buy only to refill a
  small buffer, and with the added headroom most are nearly self-sufficient, so only the deficits
  trade. Closing this needs more uneven food and timber geography (worldgen clustering like ore
  and fuel already have) or more traded goods, not another round of price tuning.
- A few seeds have a short price spike (one resource at its cap under a tenth of the time) and
  research share drifts above the 12% reference. Both are inside what the regression test allows.
- Era-dependent resource value and harsher food-shortage effects stay deferred.

## Trade follow-up (food and timber clustering)

Food and timber now cluster like ore and fuel: yield follows a smoothed noise field
(`worldgen.resources.clustering`: scale 14, poorest land keeps 15% of the biome yield, transition
around noise 0.5, half-width 0.12) instead of 60 to 100% of the biome value. World totals are
unchanged because supply is still calibrated to demand at the start. Calibration became food 1.6,
timber 1.7, ore 1.7, fuel 1.7. Generated maps differ (pinned map hash updated); no save schema bump.

```
seed  stab.mean  stab.min   cap%  reserves%  techs  res.share  trade%  zero$%  growth  rej
----  ---------  --------  -----  ---------  -----  ---------  ------  ------  ------  ---
   1       0.46      0.36    0.0         30  12.5*      0.205    2.1*       0    2.34    0
   2       0.52      0.41  17.6*         27   11.8      0.156    2.6*      17    2.15    0
   3       0.46      0.37    0.0         41   11.7      0.203    2.8*      33    2.14    0
   4       0.46      0.31    0.0         30   11.7      0.185    5.0*      33    2.18    0
   5       0.48      0.41    0.0         36   11.0      0.175    1.8*       0    1.56    0
   6       0.46      0.34    3.6        53*  13.0*      0.206    3.6*     67*   3.07*    0
   7       0.49      0.34    2.5         47  12.5*      0.188    3.2*      17    2.02    0
   8       0.46      0.28    0.0         31   11.7      0.157    1.9*      17    1.86    0

* = outside target band. Metrics with misses: techsFinal, tradeShare, priceAtCapWorst, reservesLeft, zeroTreasuryShare, maxGrowth
```

Trade roughly doubled (mean about 3% of output, was 1.4%) but did not reach 5 to 15%. What I found:

- Only deficits trade, and food and timber sit at their floor price when the world has headroom,
  so even real flows are worth little. Lower calibration (1.3) lifted trade to 3 to 6% but brought
  price caps back to 12 to 35% of the time; stronger clustering (floor 0.05) did not help either.
- Trade value is capped by what nations can pay: most hold almost no treasury between ticks.
- A bigger lever would be a different market model (credit, transit trade, or more tradable goods),
  or accepting a lower band (about 2 to 8%) for this simple model.

Also fixed a backstory test that assumed a province changes hands only once.

**Decision (Luka):** the trade band is lowered to 2 to 8% for now. A richer market (credit, transit trade, more tradable goods) is a possible later follow-up.

## Political capital and tech count (after the military branch)

- **Political capital:** the AI spends its capital, the player may not, so it sat at the cap of 100. The cap is now 60 and capital above 20 bleeds 30% of the excess a year
  (`politics.maxPoliticalCapital`, `politicalCapitalComfort`, `politicalCapitalBleedPerYear`).
  With the 9 to 12 a year governments earn, an unspent stock settles near the cap, so the cap does
  most of the work and the bleed only softens the approach. Spending nations are unaffected.
- **Tech count:** the 7 to 12 band was set for 19 techs; the tree has 27 now. Raising all tech
  costs (`research.costScale`) barely moved the count (the AI just funds research harder) and
  pushed more nations to zero treasury (50 to 67% of runs vs 33%), so costScale stays at 1 and
  the band is now 12 to 18 techs at year 50 (start techs included). Nations land at 15.5 to 17.
- Other known misses are unchanged (price caps, trade share, reserves, zero treasuries: noisy).

## After the nuclear and air/naval branches (placeholder numbers)

Research has eight branches and 42 techs, so the tech-count band is now 15 to 22. Demand for
goods, rare metals, timber and ore counts only the civilian and military tech base (air, naval and
nuclear techs add none), and the AI's tech-lag signal ignores them too. Price caps came back in
2 of 8 seeds (about 12 to 14% of the time); the AI starts nuclear programmes rarely or never in
the default worlds (it needs uranium on hand, so uranium-poor nations stay out). See `docs/nuclear.md`.

## Money rebalance (2026-12-15)

16 seeds x 50 years after the explicit budget: median cash-yrs 0.4 to 0.75 in 13 of 16 worlds (band 0.3 to 1.5), zero-treasury share 0 to 33% in most worlds (seed 7: 67%), trade 1 to 10% (three worlds under the 4% floor). Stability minimums and tech counts are still near their old misses. See docs/money.md.
