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

## Not built

Military access (needs multi-party fronts), ultimatums, sanctions, puppets, recognition, loans, UN-like bodies, joining or leaving a bloc directly, consequences of ignoring a call to arms. Joining a war opens a separate war with the enemy; there is no shared front yet. Wars are somewhat rarer with treaties in place (see `pnpm balance`).
