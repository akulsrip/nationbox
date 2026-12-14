# Decrees and campaigns

Placeholder numbers. Decrees are a way to spend political capital (and sometimes money) on a one-off boost, defined in `data/decrees.json`.

- Each decree has a political capital cost (optionally per government type), an optional money cost (share of yearly revenue), a cooldown in years, an optional government limit, and effects.
- Effects reuse the event effect model (`EventEffects`, applied by `applyEffects` in `sim/src/systems/events.ts`): stability, war support, faction approval, treasury, modifiers lasting years, scheduled follow-ups, and a new `mandate` effect.
- 10 decrees: rally, public works, crackdown, military pay, tax holiday, regional fund, austerity, national project, election campaign (democracies), propaganda drive.
- Propaganda drive gives a two-year stability bonus and turns the domestic paper into the official line while running, but has a 60% chance of a `propagandaBacklash` event 2.5 years later.
- Action: `issueDecree { nationId, decree }`. Validation in `cannotIssue` (unknown, government limit, cooldown, political capital, money).
- Cooldowns live in `nation.events.lastFired['decree:<id>']`, so there is no save schema change (still v22).
- AI: a monthly `decree` decision scores decrees by stability, war support, faction approval, treasury, mandate and political capital spent, with logged reasons.
- Web: Decrees panel in the bottom bar with cost, effects, cooldown and running campaigns.
