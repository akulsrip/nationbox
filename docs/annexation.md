# Annexation

Full annexation is the most extreme peace outcome in the brief. All numbers are PLACEHOLDERS in
`data/balance.json` under `annex`. Code: `sim/src/systems/annex.ts`.

## Getting there

- **Peace terms.** A winner (war score at least `war.peace.winScore`) picks the terms: take the
  occupied provinces, make the loser a puppet (score at least `pacts.puppetWinScore`), or annex.
  `proposePeace` takes an optional `terms`. Without it the old behaviour applies (provinces, plus a
  puppet at a high score).
- **Annex needs** a war score of `annex.winScore` (0.8) and the loser's capital occupied by the
  winner. It costs political capital: `costBase + costPerMillion * population`, capped, and half for
  the same culture.
- **Puppets** can be absorbed at any time with `annexPuppet`, for the same cost.
- **Human winners** who qualify get `annex.waitYears` (1) before the war ends by itself at the
  auto-surrender score, so they can choose the terms. AI winners choose with logged reasons
  (`aiPeaceTerms`): aggressive and nationalist leaders and same culture lean to annex; the loser's
  size and the annexer's share of the world push against. AI rulers also absorb puppets (a choice
  in the pact decision).

## What happens

- The annexed nation stays in `state.nations` with `defunct = { tick, by }` and no provinces, so
  news, history and saves still resolve. `liveNations(state)` skips it; the tick, the AI, the
  market, diplomacy and the UI lists use that. Relations, treaties, loans, supply contracts, bloc
  membership, sanctions, agent networks and other wars of the loser end.
- All provinces (capital included), people and buildings pass over. The annexer gets half the
  treasury and stockpile. The loser's leader, cabinet and generals are gone.
- Annexed provinces start with rebels (less for the same culture, more with a strict occupation
  policy or low opinion of the annexer) and extra separatist unrest for other cultures.
- **Integration:** for `integrationYears` (10) the annexer pays political capital per million
  annexed people a year and loses a little stability, in proportion to their share of the nation.
- **The world reacts:** every nation with a relation to the annexer likes it less (more for
  neighbours and when the annexer is already big; much less for same-culture unification), tension
  rises, and nations of the annexed culture gain a grudge.

## Players

- Annexing a human-ruled nation ends their game (`GameOver` cause `conquered`), also while they
  lead its opposition. In multiplayer the fallen player spectates or claims a free AI nation, and a
  human may annex another human under the same rules.
- Military panel: when you are winning, peace buttons for the three terms. Agreements panel:
  an Annex button on each puppet.

## Not built

Restoring an annexed nation through rebellion (needs breakaway nations); a "formerly" line in the
hover card; the annexed nation's claims being passed on to its allies.
