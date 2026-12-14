# Government bonds and credit ratings

PLACEHOLDER numbers, all in `data/balance.json` under `debt`.

## Model

- Each nation has `debt` (principal, missedYears, closedUntil, defaults), saved since schema v34.
- **Rating A to D** (`creditRating`): debt over a year of revenue below 0.4 is A, below 0.9 B, below 1.6 C, else D. Stability under 0.4 lowers A to B; being at war lowers it one step; a nation that has ever defaulted is at best C; the bond market being closed after a default shows as D.
- **Interest rate** by rating: A 3%, B 6%, C 10%, D 15% a year. **Borrowing limit** in years of revenue: A 1.0, B 0.7, C 0.3, D 0.
- Interest is paid from the treasury right after revenue and upkeep, before discretionary spending (it also counts against the surplus). Interest that cannot be paid is added to the debt.
- **Default**: two years of mostly unpaid interest cuts the debt by 50%, lowers trust (0.15) and opinion (0.1) with everyone, adds betrayal, shocks stability (-0.08), closes the bond market for 8 years and prints a news story.

## Actions

`issueBonds` (amount, within the rating's room) and `repayBonds` (amount, from the treasury). Budget panel has a Debt section with rating, rate, room and two buttons.

## AI

A monthly `debt` decision: borrow a quarter of a year's revenue when the treasury is thin (and more eagerly at war), repay when cash is comfortable. It keeps a margin under the limit so the order is still valid when applied.

## Not built

A choice event on default (austerity, bailout from a friendly nation, repudiation), bonds held by other nations, debt in election politics.
