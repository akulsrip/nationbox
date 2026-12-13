# Parliament and laws

All numbers are placeholders (`data/laws.json`, `balance.laws` in `data/balance.json`, `parliament` per government in `data/governments.json`).

## Parliament

- The parties are the five factions. Each nation has seat shares (`nation.parliament.seats`, summing to 1).
- **Democracy** (`parliament: vote`): an election every 4 years (first one staggered at random within the first term). Seats are re-split from faction power x (0.5 + approval) with some noise. The **mandate** (approval-weighted seat share) adds `perMandate x mandate` political capital a year.
- **Authoritarian** (`veto`) and **monarchy** (`advisory`): no elections; seats drift toward faction power.
- Voted-out / opposition play is not built.

## Laws

Seven categories (economy, labour, civil rights, press freedom, conscription, welfare, education), three levels each. Level 1 is neutral. Start levels follow the government type.

- Effects: output, tax revenue, manpower, welfare effect, research speed, stability, hidden unrest. They blend from the old level to the new over 3 years; a transition shock to stability fades over the same time ("reforms hurt before they help").
- Faction approval shifts by `approvalPerStance x stance` of the level in force, at once.
- `proposeLaw` costs the level's political capital. A law can change once a year. A failed vote still costs 50%.
- **Vote rules:** democracy needs more seats for than against (and at least 25%); a faction is for/against when the level moves its stance by more than 0.15. Authoritarian: military or business with power of at least 0.2 block a change that lowers their stance by more than 0.5 while their approval is below 0.5. Monarchy: the two strongest factions must not oppose. Elites who are overruled lose 0.1 approval.
- **Concession:** `concession: <faction>` adds 3 PC, counts that faction as in favour (or lifts its veto) and gives it +0.1 approval.
- **AI:** a monthly `law` decision scores reforms that would pass: power-weighted faction support, stability need, political cost, reform inertia and noise. It holds when a minister was changed the same turn.

## Web

Parliament panel (seat bar, parties, mandate, next election) and Laws panel (per category, formal document look, projected vote computed from the snapshot with `evaluateLaw`, concession picker). Elections go to the inbox.

## Known

- The zero-treasury snapshot in `pnpm balance` is noisier with laws (some seeds 50 to 67%); it is a six-nation year-50 snapshot, so one nation is 17 points.
