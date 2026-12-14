# International market and trade (Milestone 3b)

All numbers are PLACEHOLDERS in `data/balance.json` under `market` and `interactions`. Code is in `sim/src/systems/market.ts`, actions in `sim/src/actions/apply.ts`, AI in `sim/src/ai/decide.ts`.

## Tick order

actions -> interactions (tension) -> every nation **produces** -> **world market** -> every nation **consumes** -> economy and politics. Trading between production and consumption means imports can fix a shortage in the same tick.

## What is traded

Food, timber, ore and fuel, each with one **world price** (`GameState.market.price`). Uranium and rare metals are not traded yet because nothing consumes them. Trade runs over **relations**: one per pair of nations that touch (land border or strait), plus one per pair of non-touching nations that both own a coastal province (a **sea route**). Inland nations only trade by land. There is no transit through third countries.

## Each tick, per resource

1. **Want and offer.** A nation wants to refill a buffer of 0.25 years of demand and offers what it holds above 2 such buffers, each at 12 times the gap per year (so a tick-length independent speed). Dear goods are offered more and bought less (price relative to base, clamped).
2. **Matching.** Relations are walked in fixed order, matching sellers to buyers. The trade share of a pair is `(1 if a deal, else 0.4) x (1 - 0.8 x tension)`. An **embargo** blocks the pair completely. Sea-route pairs also get their share multiplied by how close they are (1 at distance 0 down to 0.15 at 0.7 map widths or more). Buyers pay price plus shipping (5% by land; by sea 10% plus 40% of the distance in map widths, capped at 50%); shipping is lost. A buyer cannot spend more than its treasury. Earlier relations in the list get first pick (a known bias).
3. **Price.** Unmet buying versus unsold supply pushes the price (`(unmet - unsold) / (unmet + unsold)`, at 2 x per year), which also drifts back to its base (50% of the gap per year). Bounded at 0.4 to 4 times base.
4. **Dependence.** Per nation and resource, the share of demand met by imports, smoothed over about a year (`lastTick.trade.dependence`).

## Actions (same for player and AI)

- `proposeTradeDeal(nation, target)`: costs political capital; PLACEHOLDER rule: accepted automatically if tension is at most 0.6. A deal lifts the trade share to 1, eases tension slightly and breaks if tension passes 0.8.
- `setEmbargo(nation, target, on)`: costs political capital to impose; only the imposer can lift it. An embargo adds tension every year and cancels a deal.

Real negotiation, opinion and trust come with the diplomacy milestone.

## Sea routes

`Relation.distance` is the length of the shortest **water route** between the closest coastal provinces of the two nations, as a fraction of the map width (0 for land neighbours). Routes come from the sea graph built at worldgen (`docs/worldgen.md`), follow open water and never cross land. Pairs with no connecting water get no sea relation. Distant pairs also feel less rivalry from arms and aggressive leaders, and start with lower tension, so far nations are not enemies just because they can trade.

## AI

A third monthly decision (with a 'distant partner' penalty for sea-route pairs), `trade`: hold, propose a deal (import-dependent nations with input shortages, low tension), impose an embargo (high tension, aggressive leader, rival depends on imports, minus our own dependence and a flat "international disapproval"), or lift one of ours. Reasons are logged like all others.

## World balance (so there is something to trade)

- **Clustering** (`worldgen/resources.ts`): ore and fuel use large-scale noise (about 16 and 20 cells) with a high threshold and a cubic ramp, so deposits form a few rich belts and fields instead of many small ones. Thresholds are in `data/worldgen.json`.
- **Calibration** (`calibrateResources`, run in `createWorld`): after nations exist, each of food, timber, ore and fuel is scaled by one world-wide factor so that world potential output is `calibration` times world demand at the start (1.3 food, 1.5 timber, 1.3 ore, 1.3 fuel; `data/balance.json`). Shortages are then local, not global. The map is copied, never modified. Uranium and rare metals are left as generated.

## Behaviour to expect

- Most nations end up with deals with all neighbours and no embargoes. Embargoes appear in some seeds when tension runs high.
- Some nations export ore or fuel and others import it (import dependence 0.1 to 0.3 on some nations). Food runs short world-wide in the late game because population grows (price at its cap), while timber stays cheap. Both are balance placeholders.
- Trade value over the first 20 years rose from 262 to 971 (seed 42) and from 470 to 528 (seed 7).
- Sea routes let coastal exporters sell to far partners. Trade value over the first 20 years, seeds 42 and 7: 1066 and 503 with neighbours only, 1300 and 1078 with straight-line sea routes, 1299 and 1102 with real water routes.
- The market does not close the structural drift of finite reserves; it only moves what exists.

## Richer market (credit, tariffs, transit)

Placeholder numbers in `data/balance.json` under `market`. Save schema v23 (`GameState.loans`, `Nation.tariff`).

- **Credit.** A buyer short of cash buys on credit from a seller whose pair has trust >= 0.4 and opinion >= 0.3, up to 25% of the buyer's yearly revenue in total debt. The seller is paid its cash share now; the rest is a `Loan` (lender, borrower, balance, missedYears). Each tick the balance grows by 6% a year interest and the borrower repays 25% of the balance a year from its treasury. A borrower that pays under half of what is due for 2 years defaults: the loan is written off, the pair loses trust (0.25) and opinion (0.2) and the borrower's world betrayal score rises 0.1. `debtOf` and `creditOf` sum a nation's debts and claims. Credit is not used on transit trade.
- **Tariffs.** `setTariff { nationId, rate }` sets the import tariff (0 to 0.4). Raising costs 2 political capital, lowering is free. A tariff cuts the traded volume by its rate, pays rate x price x quantity into the buyer's treasury, and slowly lowers the exporter's opinion of the pair. The AI raises it when its treasury is thin and it imports little, and lowers it when it depends on imports.
- **Transit.** Two nations with no relation of their own trade through the third nation that links them best (both legs open: no embargo or war), at half the share, with both legs' shipping costs plus an 8% cut paid to the middleman.
- **Trade panel** in the web UI: world prices, our imports and exports, tariff buttons, loans owed and owed to us.

Not built: uranium, rare metals and manufactured goods as traded goods (nothing consumes them yet; they come with era-dependent resource value), calling in loans as leverage, sanctions.

## Not included

Ports as buildings, naval costs, blockable straits, blockades (war layer), sanctions beyond embargoes, tariffs, transit trade through third countries, trade with uranium/rare metals, player-facing negotiation.
