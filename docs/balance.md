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
| techs     | techs unlocked per nation at year 50                                    | 7 to 12       |
| res.share | mean research share of the budget (information, no band)                | n/a           |
| trade%    | annualised value traded as a share of total output                      | 5 to 15%      |
| zero$%    | nations with an empty treasury at year 50                               | under 33%     |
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
