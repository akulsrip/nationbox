# International market and trade (Milestone 3b)

All numbers are PLACEHOLDERS in `data/balance.json` under `market` and `interactions`. Code is in `sim/src/systems/market.ts`, actions in `sim/src/actions/apply.ts`, AI in `sim/src/ai/decide.ts`.

## Tick order

actions -> interactions (tension) -> every nation **produces** -> **world market** -> every nation **consumes** -> economy and politics. Trading between production and consumption means imports can fix a shortage in the same tick.

## What is traded

Food, timber, ore and fuel, each with one **world price** (`GameState.market.price`). Uranium and rare metals are not traded yet because nothing consumes them. Only **neighbours** trade (a relation exists only between nations that touch by land or sea). There is no transit through third countries.

## Each tick, per resource

1. **Want and offer.** A nation wants to refill a buffer of 0.25 years of demand and offers what it holds above 2 such buffers, each at 12 times the gap per year (so a tick-length independent speed). Dear goods are offered more and bought less (price relative to base, clamped).
2. **Matching.** Relations are walked in fixed order, matching sellers to buyers. The trade share of a pair is `(1 if a deal, else 0.4) x (1 - 0.8 x tension)`. An **embargo** blocks the pair completely. Buyers pay price plus shipping (5% by land, 20% when only a sea link exists); shipping is lost. A buyer cannot spend more than its treasury. Earlier relations in the list get first pick (a known bias).
3. **Price.** Unmet buying versus unsold supply pushes the price (`(unmet - unsold) / (unmet + unsold)`, at 2 x per year), which also drifts back to its base (50% of the gap per year). Bounded at 0.4 to 4 times base.
4. **Dependence.** Per nation and resource, the share of demand met by imports, smoothed over about a year (`lastTick.trade.dependence`).

## Actions (same for player and AI)

- `proposeTradeDeal(nation, target)`: costs political capital; PLACEHOLDER rule: accepted automatically if tension is at most 0.6. A deal lifts the trade share to 1, eases tension slightly and breaks if tension passes 0.8.
- `setEmbargo(nation, target, on)`: costs political capital to impose; only the imposer can lift it. An embargo adds tension every year and cancels a deal.

Real negotiation, opinion and trust come with the diplomacy milestone.

## AI

A third monthly decision, `trade`: hold, propose a deal (import-dependent nations with input shortages, low tension), impose an embargo (high tension, aggressive leader, rival depends on imports, minus our own dependence and a flat "international disapproval"), or lift one of ours. Reasons are logged like all others.

## Behaviour to expect

- Most nations end up with deals with all neighbours and no embargoes. Embargoes appear in some seeds when tension runs high.
- Trade is thin: food and timber are in surplus nearly everywhere (their prices sit at the floor), and ore and fuel are short everywhere (prices at the cap), so there is little to move between neighbours. More trade needs nations that differ more (era-dependent resource value, uneven geology, tech).
- The market does not yet close the structural drift of finite reserves; it only moves what exists.

## Not included

Blockades (war layer), sanctions beyond embargoes, tariffs, transit trade, trade with uranium/rare metals, player-facing negotiation.
