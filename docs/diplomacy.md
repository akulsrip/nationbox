# Diplomacy: treaties and blocs

All numbers are placeholders (`data/treaties.json`, `balance.diplomacy` in `data/balance.json`).

## Relations

Every relation (neighbours and sea-route pairs) now also holds **opinion** (0..1, drifts to a target from tension, trade deal, shared culture, treaty, grudges, embargo and shared bloc) and **trust** (0..1, grows while a treaty holds, resets to 0 when it is broken, recovers toward 0.6). A nation also has a **betrayal** score (fades 0.1 a year) that every partner holds against it, so breaking treaties is seen by everyone. Threat is not stored: it is the rivalry both nations share with a third nation, weighted by that nation's army.

## Treaties

Non-aggression pact, guarantee of independence (one-way), defensive pact, alliance. One treaty per pair, higher ranks replace lower ones. Each costs political capital (half when refused). A treaty is accepted when `opinion` + `trust minus betrayal` + `shared threat` (or wanting calm for a pact) + `common enemy` reach the treaty's score and opinion is above its minimum. A nation can hold at most 2 binding commitments (guarantees given, defensive pacts, alliances). Democracies must ratify (parliament vote by faction stance); signing shifts faction approval by stance, and allying with a different government type angers the ideological faction. Treaties relieve tension each year.

- **Player target:** an AI proposal becomes an offer (`answerTreaty`), expiring after a year. **AI target:** decides at once.
- **Breaking:** `breakTreaty`, or declaring war on a partner (bigger betrayal). Trust with that partner drops to 0.
- **Calls to arms:** a partner at war binds you: an alliance in any war, a defensive pact or a guarantee you gave when the partner is defended. `joinWar` declares war on the enemy (casus belli `ally`, 1 political capital, no support penalty) if you border it. AI decides with logged reasons; it is never forced.
- **AI:** a monthly `diplomacy` decision: propose a treaty, break one, or join a war. Declaring war on a treaty partner scores much worse.

## Blocs

Every year: 3 or more nations linked by defensive pacts or alliances form an alliance bloc, and 3 or more linked by trade deals with opinion of 0.6 or more form a trade bloc. Members get less tension and a bit more opinion. Blocs keep their id while at least half of the members persist.

## Web

Treaties panel: offers, calls to arms, opinion and trust per nation, propose with a projected answer, break, and blocs. Offers show in the inbox and the bottom-bar count.

## Diplomacy extras (placeholder numbers, `balance.pacts`)

Code in `sim/src/systems/pacts.ts`, AI in `pactOptions` (decision kind `pact`), web in the Agreements panel. Save schema v24 (`Relation.pacts`, `GameState.contracts`, `Nation.overlord`, `Nation.sanctions`).

- **Free trade** (`proposePact`): needs opinion 0.55 and a score from opinion and trust; sets the trade deal, removes tariffs between the pair and gives the full trade share. **Intel sharing**: needs opinion 0.65 and a treaty; each side's fresh intel on third nations is pooled (60%). `cancelPact` costs a little trust. An AI target decides at once; the AI does not offer pacts, contracts or ultimatums to a player nation.
- **Supply contracts** (`proposeContract`): `amount` units a year of one resource at today's world price for 2 to 10 years. The seller can commit at most 40% of its spare output. Each tick the seller delivers from its stockpile and the buyer pays from its treasury before the open market. After half a year of missed delivery or payment the party at fault breaks it (trust -0.25 with the partner, betrayal +0.05). `cancelContract` early counts as breaking.
- **Sanctions** (`setSanction`): no trade with the target (transit included), trade between the target and the sanctioner's treaty partners is halved, tension rises 0.05 a year, and a trade deal or free trade ends.
- **Ultimatums** (`issueUltimatum`): tribute (half a year of the target's revenue), a border province, or a puppet state, from a bordering nation with no treaty or truce. The target gives in when the issuer's army is at least 1.5, 2.2 or 3 times its own (cautious leaders need more). Refusal raises tension and lowers opinion; acceptance costs the target stability and opinion. The AI reads the target's army through its fogged view.
- **Puppets**: a nation becomes a puppet through an ultimatum, or when a peace ends with a war score of 0.6 or more for the winner (on top of the usual land taken). A puppet pays 20% of its revenue as tribute, cannot attack its overlord, only fights its overlord's wars (joined automatically where it borders the enemy), loses its treaties, and may break free (more likely when the overlord is unstable or it is unhappy). `releasePuppet` frees it.
- **Not built**: military access (wars only form between nations that touch, so it needs multi-party fronts), puppets deciding foreign policy beyond wars, annexing a puppet, recognition, UN-like bodies, news stories for these events.

## Not built (earlier)

Recognition, UN-like bodies, joining or leaving a bloc directly, consequences of ignoring a call to arms. Joining a war opens a separate war with the enemy; there is no shared front yet. Wars are somewhat rarer with treaties in place (see `pnpm balance`).
