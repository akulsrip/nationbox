# Rebellions, secession and incumbency fatigue

All numbers are placeholders in `data/balance.json` under `rebels`. Code: `sim/src/systems/rebels.ts`.

## Rebels

A province builds separatist unrest when its culture differs from its owner's (see `culture-effects.md`).
When a province's unrest is above `unrestThreshold` (0.8) while the nation's stability is below
`stabilityThreshold` (0.36), rebels grow there (`ProvinceState.rebels`, 0..1); otherwise they fade.
From `holdAt` (0.5) the rebels hold the province: it yields nothing, the share of population under rebel
control lowers the stability target, and supply thins. This is an area-control map, not a normal front.

## The government's answer (`setRebelPolicy`, free to change)

- **tolerate**: nothing happens.
- **suppress**: cuts rebels by 0.5 a year but rebuilds unrest by 0.25 a year, and costs 5% of revenue a year.
- **concede**: cuts rebels by 0.4 and unrest by 0.3 a year, adds a small stability bonus (appeasement), and
  costs 8% of revenue a year.

Costs run only while rebels are present. The AI picks inside its war decision: concede in democracies and
very unstable nations, suppress otherwise, tolerate when no rebels are left (logged reasons).

## Secession

Rebels at 0.9 or more for 5 years while stability is below 0.25 break the province away to a bordering
nation of the same culture (the largest one). Never the capital, never below 3 provinces, never while the
province is occupied, and at most one loss per 3 years per nation. The loser loses 0.05 stability; relations
are refreshed. If no neighbour shares the province's culture, the rebels simply stay. Brand-new breakaway
nations are not built (a bigger job; later).

## Incumbency fatigue

`fatigue = (years in office - relief) / 25`, capped at 1, for every nation including the player. It lowers
the stability target (up to -0.1) and adds up to +0.01 to the yearly coup chance. A new leader resets it.
The `rally` and `electionCampaign` decrees add 2 and 3 years of relief (`fatigue` effect, capped at 30).

## News and UI

Stories `rebellion` (first province held) and `secession`, with state-press spin. The Military panel shows
the rebel provinces, the held share, leader fatigue and the policy selector. Save schema v26.

## Known limits

- Rebel pressure is bimodal in headless runs: most worlds see none, a few nations fall into a spiral
  (low stability, rebels, secession), which lowers the lowest-ever stability metric in those seeds.
- No breakaway nations, no rebel armies or fronts, no civil war between factions, no map overlay.
