# Resource economy (Milestone 3a)

Links the map's raw resources to the nation economy. **Everything here is placeholder**; numbers are
in `data/balance.json` under `resources`. Trade and markets are the next milestone (3b), so for now a
nation lives on what its own provinces yield.

## State

- **Map (static):** each province has a yearly yield of food and timber (renewable) and reserves of ore, fuel, uranium and rare metals (finite). See `docs/worldgen.md`.
- **`GameState.provinceState[i]` (dynamic):** land `health` for food and timber (0..1) and the finite `reserves` left.
- **Per nation:** `stockpile` (all six resources) and `extraction` (capacity, one number).

## Each tick (`systems/resources.ts`, split in two by the world market, see `docs/trade.md`)

1. **Potential** output of the nation's provinces: renewables scale with land health (and a placeholder yield growth of 2% a year, roughly doubling yields over 50 years like the real Green Revolution, standing in for farming and forestry technology until a tech system exists); finite resources can yield up to 2% a year of the original reserve, never more than what is left.
2. **Coverage** = extraction capacity / capacity needed to work all of that potential (harder resources need more capacity per unit). Production = potential x coverage.
3. **Depletion:** finite reserves shrink by what is taken. Renewable land regrows 15% of its gap per year, but loses ground while coverage stays above 0.6 (overharvesting).
4. **Stockpile and demand:** production goes into the stockpile (food spoils 30% a year, timber 5%). People eat food; civilian industry uses timber, ore and fuel; military industry uses ore and fuel. Uranium and rare metals only accumulate for now.
5. **Satisfaction** is the share of demand met. Shortages scale civilian output and military industry growth through input factors, with a floor of 50%. A food shortage slows population growth (growth is multiplied by satisfaction squared) and lowers stability.

Extraction capacity grows from the infrastructure budget (40% of it; the rest still builds civilian industry) and depreciates. The AI sees low coverage, food shortages and overworked land as reasons to shift the budget towards or away from infrastructure, and logs them like any other reason.

## Deferred (decided with Luka)

- Harsher food shortage effects (population loss, unrest events).
- Discovery of new deposits.
- Real farming technology (mechanisation, fertiliser, irrigation) funded from the research budget, replacing the placeholder yield growth, for the tech milestone.
- Era-dependent resource value (oil rising, uranium becoming relevant) for the tech milestone.
- (Trade, prices and import dependence arrived in M3b: see `docs/trade.md`.)

## Behaviour to expect

Nations with no local ore or fuel are structurally weaker (their civilian factor sits near 0.8 or lower), and by the end of a 50-year run about 35-40% of the finite reserves remain. Without trade this is a one-way slope; it is meant to create the pressure that trade, diplomacy and war then answer.
