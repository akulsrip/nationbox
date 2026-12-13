# Events

All numbers are placeholders (`data/events.json`, `balance.events` in `data/balance.json`).

## How it works

- A template has trigger conditions (`when`), a yearly chance, a cooldown, an optional target minister and 2 to 3 options. Each option costs political capital and applies one-off effects: stability, war support, treasury (in years of revenue), population, civilian industry, faction approval (`minister` means the target minister's faction), firing the target minister for free, a temporary modifier on output and stability, and scheduled follow-ups.
- Each tick every nation rolls once per eligible template with chance `chancePerYear x pressure x years per tick`. **Pressure** = 1 + 0.5 x how much larger than the average nation it is + 0.5 x its government's unrest suppression + incumbency (up to +1 over 100 years), so big, repressive, long-ruling nations get more trouble.
- A new event becomes **pending** (`nation.events.pending`). The player chooses with `resolveEvent`; the AI decides in its monthly turn (`event` decisions with logged reasons, scored from the option's effects). An event nobody decides on in a year takes its `default` option, at no cost.
- **Chains:** `schedule` rolls a chance at decision time and, if it hits, queues a follow-up after a delay. Covering up or defending a scandal can leak later (`corruptionLeak`); blaming a minister for a disaster can cause a `scapegoatBacklash` three years on (scapegoating, as in the brief).
- **Scandals:** firing a scandalous minister costs 1 political capital instead of the normal 8. Blaming a minister for a disaster is free of the scandal discount and carries the delayed risk.
- Active modifiers are folded into the law-effects total (`lawEffects.output`, `lawEffects.stability`) until they expire.

## Starter set (12)

strike, flood, earthquake, famine, minister scandal, minister affair, corruption leak, scapegoat backlash, student protests, bumper harvest, officers grumble, regional rallies.

## Web

Events panel (pending decisions with option effects, active effects, history). A major event pauses the game and opens the panel; minor ones wait in the inbox and the bottom-bar count.

## Not built

Assassination and coup events (they need leaders as characters), province-specific disasters, newspaper stories, events for AI-AI diplomacy, event chains longer than two steps.
