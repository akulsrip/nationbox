# Population groups (schema v29)

PLACEHOLDER numbers in `data/balance.json` "population"; code in `sim/src/systems/population.ts`.

- **Classes.** Every nation's people are split into workers, farmers, middle class and elite (`Nation.pop.classes`, shares sum to 1). Shares drift toward targets set by industrialisation (civilian industry against what the population could sustain): farmers fall, the middle class and workers grow. The elite stays about 4%.
- **Living standard** (0..1) per class: workers from food, goods, welfare and stability; farmers from food, goods, tax comfort and welfare; the middle class from goods, tax comfort, stability and food; the elite from low taxes, low unrest and a low state share of the economy (nationalisation hurts them).
- **Opinion** follows living standard slowly (0.5 a year) and is blended (20%) into the approval target of the matching faction: workers faction from workers, business from the elite, ideological bloc from the middle class, regional groups from the regional living standard.
- **Regions.** `provinceLiving` gives each province a standard from land health, buildings, rebels, occupation and national food supply. The nation's regional value is the population-weighted mean; the poorest province is tracked. In a minority province, poverty below 0.5 raises the separatist unrest target (`unrestPerPoverty`).
- **Newspaper.** The domestic paper reports a class that lives below 0.4 (farmers, workers or the middle class); a state press prints the official line instead.
- **UI.** Population panel: class table and regions, poorest first.

Not built: migration between regions or classes, class-specific laws and policies, per-class voting, cultures as groups inside provinces, and player actions aimed at one class.

Balance (8 seeds, 50 years): stability mean 0.44 to 0.50, 0 rejected actions, the same misses as before (zero-treasury, some price caps, one-seed trade and tech counts).
