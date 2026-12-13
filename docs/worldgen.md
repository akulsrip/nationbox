# World generation (Milestone 2)

`sim/src/worldgen/` turns a seed into a static **province-graph map**. Everything is seeded, pure
and deterministic. Parameters are in `data/worldgen.json`, `data/biomes.json` and
`data/resources.json`; **all numbers are placeholders**.

```
pnpm world -- --seed 42 [--nations 6] [--provinces 75] [--land 0.35] [--continents 3] [--colour biome|province|nation]
```

prints stats and writes `runs/world-seed-<seed>.svg`.

## Pipeline

Each stage uses its own RNG stream derived from `(seed, attempt, stage)`, and noise is built from
integer hashing only (no trig/pow), so results are identical across engines.

1. **Terrain** (`terrain.ts`): grid size from the province target; heightmap from continent blobs,
   fractal and ridged noise with domain warp; sea level chosen to hit the land ratio; islands under
   10 cells sunk. Elevation is stored as the rank among land cells (0..1).
2. **Climate and biomes** (`climate.ts`, `data/biomes.json`): temperature from latitude and height,
   rainfall from distance to sea plus noise; first matching rule in the biome table wins.
3. **Raw resources** (`resources.ts`): food and timber from biome fertility (renewable yields); ore
   in high ground, fuel in low basins, uranium and rare metals sparse (finite reserves). Finite
   resources come from thresholded noise, so many provinces have none.
4. **Cities** (`cities.ts`): greedy placement on the best land (fertile, coastal); spacing is wider
   on poor land, so rich regions get small provinces. Every landmass gets a city.
5. **Provinces** (`provinces.ts`): multi-source Dijkstra from the cities over land, with a cost
   for high ground (borders drift towards mountains) and per-cell jitter. Slivers under 8 cells are
   merged into the neighbour sharing the longest border. Ids are renumbered in raster order.
   Stats: cells, centre, city, population, dominant biome, resources, land neighbours with
   border lengths. **Sea links** join provinces on different landmasses within 5 cells, and a
   minimum spanning tree over landmasses guarantees the whole graph is connected.
6. **Validation** (`validate.ts`): land ratio, province count, minimum size, every province one
   connected piece, no isolated or unpopulated provinces, graph connected. A failed world is
   regenerated from the next attempt (up to 12), and attempts used are reported.

7. **Nations** (`nations.ts`): capitals go to the most populated provinces, at least 3 hops apart on
   the land and sea graph. Nations get a tier (great, medium, minor, roughly 17% / 33% / 50%) and a
   target size. Each step the nation furthest below its target claims the best neighbouring free
   province (more enclosed by its own land, more populated); it crosses the sea only when no free
   land neighbour is left. Nations are numbered by capital position, so ids do not reveal size.
   Validation: every province owned, at least 3 provinces per nation, each territory connected
   over land and sea, every nation touches another. Failures retry with new randomness.

## Output

`WorldMap` (see `types.ts`): raster (`cellProvince`, `elevation`, `biome`) plus `provinces[]`.
`createWorld` generates a map, assigns nations, and stores the map in `GameState.map`. The map is
static, so ticks share it by reference instead of cloning it. Ownership lives on the nations
(`nation.provinces`), so conquest can change it later without touching the map.

## Known limits (placeholders)

- Mountains come out as rounded blocks rather than chains; no rivers, lakes or rain shadows.
- Province names are `Province N`; cultures and name generation are a later milestone.
- Population is a simple function of fertility plus a city bonus.

## Cultures and names (step 8)

All numbers and sound sets are PLACEHOLDERS (`data/cultures.json`, `cultures` in `data/worldgen.json`). Code: `sim/src/worldgen/cultures.ts` and `names.ts`.

- **Sound sets:** six hand-written, invented sets (open and vowel-heavy, consonant clusters, liquids and glides, short and sharp, rolling round vowels, airy fricatives). Each is a phoneme inventory plus syllable shapes: onsets, vowels, codas, how often a syllable closes, place suffixes, and country and demonym endings. They are shaped by broad patterns only and are not copied from real languages.
- **Cultures:** 4 by default, each using a different sound set (chosen by the seed). Seeds are placed far apart over the province graph, then spread by cheapest path (land border 1, sea link 3, plus per-province noise). Cultures therefore form regions that ignore nation borders, so a nation can hold several cultures and a culture can span nations. A culture can be tiny; that is deliberate (minorities).
- **Names:** provinces are named (the name of their main city), then cultures (a demonym-style name like "Cherese"), then nations in `createWorld` from the capital's culture, with a country ending. Names are unique, capitalised, at least four letters, and deterministic in the seed. Naming uses its own random streams, so the map itself is unchanged by it.
- **Not built yet:** separate city names inside a province, naming-style regeneration for the player's nation, titles ("Republic of ..."), and any gameplay effect of culture (separatism, claims, unrest). The data is there for those.
- `pnpm world -- --seed 42 --colour culture` shows the culture map and prints the cultures with sample names.

## Sea graph

Code: `sim/src/worldgen/seaRoutes.ts`, run at the end of province building (and again for `--lanes` in the CLI).

- Every coastal province counts as a port. Its "port waters" are the water cells next to its land (8 directions).
- From those cells a Dijkstra search runs over water cells only, 8 directions, with integer costs (10 straight, 14 diagonal, about sqrt 2), so it is deterministic and exact. It takes the shortest route to the port waters of every other coastal province.
- The result is `Province.seaRoutes`: `{ id, distance }` in cells, symmetric, sorted by id; empty for inland provinces. Routes never cross land; provinces with no connecting water (an enclosed lake) get no route to each other.
- `nationSeaRoutes` takes the shortest route over all province pairs of two nations. `seaRoutePath` returns the actual cells of a route.
- `pnpm world -- --seed 42 --colour nation --lanes` draws the shortest sea route between each pair of nations that share no land border as dashed lines.
- Not included: ships, ports as buildings, blockable straits, canals and rivers (war layer and later).
