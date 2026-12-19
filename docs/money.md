# Money: explicit budget and cash flow

Placeholder numbers (data/balance.json `economy`, `ai`, `resources.construction`).

- **Explicit budget.** Military, welfare, infrastructure, research and intelligence are each a share of yearly revenue and are spent exactly. Shares adding up to under 100% are saved, over 100% runs a deficit (limit `maxBudgetTotal`). Nothing is spent automatically from a surplus. Military upkeep, building upkeep and bond interest come on top.
- **Cash ledger.** `nation.cash` (systems/cash.ts) records income (taxes, state profit, exports, tariffs, other) and expense (military upkeep, the five lines, building upkeep, imports, interest, construction, other) per tick, smoothed to a yearly figure (`cashMemoryYears`). `netPerYear` and `monthsUntilEmpty` read it. The Budget panel shows the table; the top-bar treasury hover shows the totals.
- **Running dry.** If the lines cannot be paid, bonds are sold automatically up to the credit-rating room, then all lines are cut in proportion (`cash.cut`, `cash.autoBond`). The advisor warns of deficits, a treasury running out within a year, cuts, and heavy imports.
- **Start cash** is one year of revenue (`startTreasuryYears`); random start budgets total `startBudgetTotal` (0.8).
- **Buildings** show cost, build time, yearly upkeep, estimated yearly return and payback before building (`buildQuote`; construction tool hover and table tooltip). Factory cost was raised so payback is about 3 years.
- **AI** moves budget totals in 5% steps (`budgetLevelStep`): aims for a small surplus in peace, accepts deficits at war, borrows when cash is thin.
- Balance: `pnpm balance` has a new `cash-yrs` column (median treasury in years of revenue, band 0.3 to 1.5). Save schema v41.

## Construction map (web)

With a building kind chosen, every province of yours shows that kind's icon (barn, mine, factory) with its level as x/3. The hover card is exclusive to the tool: province name, current level, cost, build time, upkeep, estimated return and payback (or the work in progress, or why it cannot be built). It appears instantly instead of after the usual delay.
