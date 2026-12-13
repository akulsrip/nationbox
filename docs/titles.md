# Nation titles

Placeholder naming table (Milestone: titles). Data: `data/titles.json`. Code: `sim/src/systems/titles.ts`.

## Presets

Five presets from real-world equivalents (the brief): **Westminster**, **Presidential** (US-style), **Federal** (German-style), **Soviet-style** and **Monarchy**. Each names the state form (`Kingdom of {nation}`, `Federal Republic of {nation}`, ...) and ten roles: head of state, head of government, parliament, representative, and the ministers for finance, interior, foreign affairs, defence, intelligence and industry. Everything is data: adding a preset or a role means editing the JSON (and the role list in code, which a test keeps in step with the data).

## Per nation

- `Nation.titlePreset` holds the preset id. AI nations get one that fits their government type, picked from their own random stream by seed: Westminster, Presidential and Federal for democracies, Soviet-style and Monarchy for authoritarian states.
- **Monarchy counts as authoritarian for now.** A separate monarchy government type is a planned follow-up (agreed with Luka).
- `titleFor(nation, role, content)` and `stateName(nation, content)` are the only way game text should get these names. The CLI summary shows the state name.
- The player can switch preset with the `setTitlePreset` action. It is free (titles are cosmetic) and may pick any preset, whatever the government type, since this is a sandbox. Free-text custom names are still an open question in the brief.

## Not included

Culture-flavoured titles, separate titles per office holder (ministers as characters come with the cabinet system), and the customise-country screen that will call the action.
