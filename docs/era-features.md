# Era features: ideologies, era demand, memos, law documents (schema v30)

PLACEHOLDER numbers in `data/balance.json` ("ideology", "resources.era"), content in `data/ideologies.json`.

## Ideologies (`systems/ideology.ts`)

- Seven ideologies: liberal, conservative, socialist, nationalist, religious, plus communist and fascist (radical, mostly early eras; fascist is off after the postwar era). Each lists era weights, government-type weights, and close and opposed ideologies (either side listing the other counts).
- Each nation draws one at world creation from the start era and its government type (`Nation.ideology`).
- **Opinion:** affinity (+1 same, +0.5 close, -1 opposed) shifts the opinion target between two nations (0.12 per point). **Treaties:** acceptance score gets +0.15 per point. An alliance-grade treaty across opposed ideologies angers the ideological bloc (as does a different government type).
- **Fit:** the ideological bloc's approval target shifts by (fit of ideology with government type - 0.5) x 0.2.
- **Change:** a new leader brings another ideology with 25% chance (drawn for the current year and government); a nation adopts the ideology of a well-liked neighbour (opinion above 0.65) at about 3% a year if it fits its government; the bloc loses approval on any change.
- Web: Ideology map mode, ideology line on the Nation tab.
- Not built: ideology-based blocs, ideology in AI war or treaty targeting beyond the acceptance score, player action to change it.

## Era-dependent resource value

Demand for timber falls by 3% per tech (floor 55%), fuel demand rises 1.2% per industry-branch tech, ore demand 0.8% per tech. Goods, rare metals and uranium already grow with techs. No new resources.

## Era memos and law documents

Inbox notes and event cards are typed (Courier, cream paper) until 1985 and computer messages (sans-serif, blue note) after. Law panels keep the formal "official document" look in every era and now carry an "Official document" stamp. Pamphlets and the newspapers keep their typewritten look (brief).

## Also fixed

The AI no longer issues an ultimatum to a neighbour it proposed a treaty to in the same tick (a treaty forbids ultimatums).

## Balance

8 seeds, 50 years: 0 rejected actions; the same known misses as before (zero-treasury, some seeds with price caps, reserves/techs/trade in one or two seeds). Fuel growth was cut from 2.5% to 1.2% per tech after the first run pushed prices to the cap.

## Browser check (headless Chromium, 1946 and 1995 starts)

Ideology map mode (with a legend), typed and computer memo styles, the official stamp on law documents and the Events panel were checked in screenshots. This found and fixed: the top bar and bottom bar overflowed at 1400 px wide after the new buttons (they now wrap). `?year=1995` in the page address picks the start year (used for the check; a proper start-year setting is part of UI polish).
