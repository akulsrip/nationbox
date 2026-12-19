# Events

All numbers are placeholders (`data/events.json`, `balance.events` in `data/balance.json`).

## How it works

- A template has trigger conditions (`when`), a yearly chance, a cooldown, an optional target minister and 2 to 3 options. Each option costs political capital and applies one-off effects: stability, war support, treasury (in years of revenue), population, civilian industry, faction approval (`minister` means the target minister's faction), firing the target minister for free, a temporary modifier on output and stability, and scheduled follow-ups.
- Each tick every nation rolls once per eligible template with chance `chancePerYear x pressure x years per tick`. **Pressure** = 1 + 0.5 x how much larger than the average nation it is + 0.5 x its government's unrest suppression + incumbency (up to +1 over 100 years), so big, repressive, long-ruling nations get more trouble.
- A new event becomes **pending** (`nation.events.pending`). The player chooses with `resolveEvent`; the AI decides in its monthly turn (`event` decisions with logged reasons, scored from the option's effects). An event nobody decides on in a year takes its `default` option, at no cost.
- **Chains:** `schedule` rolls a chance at decision time and, if it hits, queues a follow-up after a delay. Covering up or defending a scandal can leak later (`corruptionLeak`); blaming a minister for a disaster can cause a `scapegoatBacklash` three years on (scapegoating, as in the brief).
- **Scandals:** firing a scandalous minister costs 1 political capital instead of the normal 8. Blaming a minister for a disaster is free of the scandal discount and carries the delayed risk.
- Active modifiers are folded into the law-effects total (`lawEffects.output`, `lawEffects.stability`) until they expire.

## Starter set (12, plus the monthly pulse below)

strike, flood, earthquake, famine, minister scandal, minister affair, corruption leak, scapegoat backlash, student protests, bumper harvest, officers grumble, regional rallies.

## Monthly pulse (placeholder numbers)

So that something happens every in-game month, 17 small minor events were added: 11 everyday ones (trade fair, mayors' dispute, hostile editorial, union drive, bridge opening, university and rural petitions, border incident, anniversary parade, charity drive, factory fire, hard winter) and 6 **minister proposals** (`proposalFinance`, `...Interior`, `...Foreign`, `...Defence`, `...Industry`, `...Intelligence`, each targeting that ministry's minister). All wait in the inbox without pausing, cost 0 to 1 political capital, and have small effects (about 1 to 5 points of faction approval, up to 4% of a year's revenue); the default (decline or do the cheap thing) is free. Across a nation the new templates add roughly one event a month. The domestic paper reacts too: `recentEvent` story conditions (an event came up or was resolved within two issues), shuffled order, and one ordinary-life filler story per page when there is room (see docs/newspaper.md).

## Web

Events panel (pending decisions with option effects, active effects, history). A major event pauses the game and opens the panel; minor ones wait in the inbox and the bottom-bar count.

## Not built

Assassination and coup events (they need leaders as characters), province-specific disasters, newspaper stories, events for AI-AI diplomacy, event chains longer than two steps.

## Backlog calming

Every yearly chance is first scaled by `rateScale` (0.7). New events then arrive at the full scaled rate while up to `calmAfter` (3) events wait unanswered, and at `1 / (1 + calmSlope x (waiting - 3))` of it beyond that (`eventCalm`, data/balance.json `events`): 5 waiting is a third, 10 waiting about an eighth. Answering events brings the rate back. No save schema change.
