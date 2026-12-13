# World generation (Milestone 2, part A)

`sim/src/worldgen/` turns a seed into a static **province-graph map**. Everything is seeded, pure
and deterministic. Parameters are in `data/worldgen.json`, `data/biomes.json` and
`data/resources.json`; **all numbers are placeholders**.

```
pnpm world -- --seed 42 [--provinces 75] [--land 0.35] [--continents 3] [--colour biome|province]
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

## Output

`WorldMap` (see `types.ts`): raster (`cellProvince`, `elevation`, `biome`) plus `provinces[]`.
Not yet part of `GameState`; part B will attach it (as immutable, shared by reference) and add
nations.

## Known limits (placeholders)

- Mountains come out as rounded blocks rather than chains; no rivers, lakes or rain shadows.
- Province names are `Province N`; cultures and name generation are a later milestone.
- Population is a simple function of fertility plus a city bonus.
