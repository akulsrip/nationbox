# Intelligence (first slice)

All numbers are PLACEHOLDERS in `data/intel.json` and `balance.intel` in `data/balance.json`.
Code: `sim/src/systems/intel.ts`. Web: Intelligence panel, fogged Nation and AI tabs, Intel map mode.

## What is built

- **Agency funding.** Each nation spends a share of yearly revenue (`nation.intel.share`, default 1%,
  max 10%) on its agency, set with `setIntel` (changing the share costs 1 political capital). This is
  a separate line, not a fifth budget category, so the existing budget balance stays untouched.
- **Intelligence chief.** A sixth minister (`intelligence`, natural faction: military). Skill swings
  network growth and operation success by about 30% of its -1..+1 balance.
- **Agent networks.** `intel.network[target]` (0..1) grows with funding, faster in the focus nation
  (60% of growth), and decays 20% a year. AI nations focus on their highest-tension neighbour.
- **Knowledge** (`knowledgeOf`). Your own nation is fully known. Neighbours always show a little
  (15%), treaty partners of alliance rank or higher share a lot (60%), the rest comes from the network
  (70% weight) and how fresh the last gathered intel is (30%, fades within a year).
- **Fog in the UI.** The Nation tab shows treasury, divisions, techs and stability as exact values
  (knowledge >= 90%), as a range around a stable wrong value (10% to 90%) or "unknown". Cabinet,
  factions and AI decision reasons need 50% knowledge. Map, rough size, output and war status stay visible.
- **Operations** (`runOperation`): gather intel, steal technology (adds half a tech's cost to your
  matching research branch), sabotage industry (-3% civilian industry), fund opposition (-4% stability,
  -5% regional approval), counter-intelligence (no target; lowers others' success for a while). Each costs
  political capital and a share of revenue, needs a minimum network, and has a 3-month cooldown.
  Success = base + 0.3 x network + chief skill - 0.5 x the target's counter-intelligence.
- **Exposure.** A failed operation is exposed with 60% chance, a successful hostile one with 15%
  (both scaled up by the target's counter-intelligence). An exposure raises tension, lowers opinion and
  trust between the pair and logs an incident for the target (shown in the panel and the inbox).
- **Secret police.** In authoritarian states the agency share also suppresses visible unrest (monarchy
  half, democracy none). The real unrest keeps building.
- **AI.** A monthly `intel` decision with logged reasons: gather intel on rivals, steal a lead in tech,
  sabotage or fund rebels against enemies (at war or high tension, aggressive leaders more often), hunt
  agents after incidents, fund the agency after incidents.

## The AI sees through its own fog

- `believedView(state, observer, target)` (`systems/intel.ts`) returns what a nation believes about
  another: army strength, tech level and stability. It is exact for the nation itself and at 90%
  knowledge or more; otherwise the true value moves by a standing error scaled by `(1 - knowledge)`.
  Rough army strength is always visible, so its band is narrower (half width).
- The standing error is stored per observer and target (`intel.error`, schema v20). It random-walks,
  fades slowly, and shrinks to 20% after a successful gather-intel operation. It does not flicker.
- The AI reads other nations' armies through it in the war decision (declare, orders, peace), call
  to arms, treaty threat sharing (`sharedThreat`), and tech gap for stealing. The war decision also has
  reasons "they look unstable (estimated)" and "poor picture of them", so an AI nation with little
  knowledge of a neighbour is slower to attack it. The gather-intel decision gets "blind to a likely
  target". All placeholder numbers are in `balance.intel` (belief*, scoutBeforeWar).

## Not built yet

- AI bluffing, and the AI reacting to the newspaper or planted rumours.
- Fog on economic detail for the AI (treasuries, stockpiles): only army strength, tech and stability are estimated.
- Intel-sharing as a diplomatic agreement (allies only share automatically).
- Propaganda and the newspaper (next PR), coups, assassinations, tracking nuclear programmes.
- Domestic effects of exposure (parliament or factions reacting to a scandal).
- Targets are any nation; there is no distance or border requirement.

Save schema v18 (`Nation.intel`, sixth minister).
