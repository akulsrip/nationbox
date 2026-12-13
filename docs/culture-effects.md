# Culture effects (separatism, claims, deal acceptance)

Cultures cross nation borders (see `docs/worldgen.md`). This step gives that a first gameplay
effect. All numbers are PLACEHOLDERS in `data/balance.json` under `cultures`. Code:
`sim/src/systems/cultures.ts`. Save schema v9.

## Separatist unrest

- `ProvinceState.unrest` (0..1) per province. Only provinces whose culture differs from the
  owner's nation culture build it; others stay at 0.
- Each tick it drifts toward `unrestBase + unrestPerKin (if a related nation holds provinces of
that culture) + unrestPerInstability * (1 - stability)`.
- `Nation.lastTick.unrest` is the population-weighted mean over the nation's provinces.
- Government `unrestSuppression` (democracy 0, authoritarian 0.5) hides that share from stability
  and from the Regional groups faction. The real value still builds, matching the brief's rule
  that repression hides dissent instead of removing it. Nothing erupts yet (no rebellion,
  secession or civil war: those need the war layer).
- Visible unrest lowers stability (`stabilityPerUnrest`) and the Regional groups faction's
  approval (`minorityUnrest` driver in `data/factions.json`).

## Claims

- A claim is derived, not stored: nation A claims every province held by a related nation B
  that has A's own culture (none when A and B share a culture). `claimedShare` is the claimed
  share of the holder's population.
- Claims in either direction raise tension on the pair by `claimTensionPerYear * claim pressure`.
  They never start a war. There is no separate opinion value yet, so tension is the only effect.

## Deal acceptance

Culture does not change trade directly (Luka's rule). It only eases treaties: nations of the
same culture accept trade deals up to `dealMaxTension + dealTensionBonus`, and such deals break
at a correspondingly higher tension. `dealMaxTension(a, b, content)` is the single lookup, so
future agreements (pacts, alliances) should use it or a similar culture-similarity check.
"Similar" is currently just "same culture"; a finer similarity measure is future work.

## AI

Logged reasons: `separatist unrest` (infrastructure budget), `shared culture eases the deal`
(trade deal), `claims between the two nations` (embargo).

## Not included

War and civil-war fronts, secession, occupation unrest, historical claims from a backstory
(worldgen step 9), province output effects.
