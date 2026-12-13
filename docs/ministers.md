# Monarchy and ministers

All numbers are PLACEHOLDERS (`data/governments.json`, `data/balance.json` under `ministers`).
Code: `sim/src/systems/ministers.ts`. Save schema v10.

## Monarchy government type

Third `GovernmentType`. Between the other two: political capital 9 + 6 per stability (democracy
6 + 12, authoritarian flat 12), stability modifier 0.03, unrest suppression 0.25 (democracy 0,
authoritarian 0.5). The "Monarchy" title preset fits it. AI nations: a non-democracy has a 40%
chance to be a monarchy (separate `government` random stream, so older draws are unchanged).
Not included: succession, constitutional change, changing government type in play.

## Cabinet

`Nation.cabinet` holds one `Minister` per ministry (finance, interior, foreign, defence,
industry; intelligence comes with the intelligence system): name from the nation's culture sound
set, skill, loyalty, ambition (all 0..1) and a faction tie (50% the ministry's natural faction).
Titles come from the title preset (`ministerFinance` etc.).

Skill effects (balance of -1..+1 around 0.5, times a small max swing):

- finance: revenue, industry: civilian output, defence: military growth (all up to 8%);
- interior: stability target (up to 0.04);
- foreign: trade-deal tension limit (up to 0.08, mean of both nations' foreign ministers).
  A serving minister raises the approval target of their faction by 0.05.

## Changing ministers

- `setMinister {nationId, ministry}` replaces the minister with a newly generated candidate
  (random stream from seed, tick, nation and ministry). Costs 8 political capital and cuts the
  dismissed minister's faction approval by 0.1. Same action for player and AI.
- Resignation: each tick every minister quits with probability
  `0.3 * ambition * (1 - loyalty)` per year; a `ministerResigned` tick event is emitted and a
  replacement appears at once.
- AI: a monthly `cabinet` decision with logged reasons (weak minister, disloyal minister,
  faction anger, political cost).

## Not included

Minister proposals and decisions as events, scandals, scapegoating with delayed consequences,
plots and coups, the player as leader character, AI leaders ageing, loyalty drift.
