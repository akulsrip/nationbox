# Generals (placeholder numbers)

All numbers are in `data/balance.json` under `generals` and are placeholders.

## What exists

- Each nation has an officer corps of 3 generals (`Nation.generals`, `nextGeneralId`), generated at
  world creation from the nation's culture: name, birth year, skill, loyalty, ambition, popularity
  and one trait (aggressive, cautious, logistician). Code: `sim/src/systems/generals.ts`.
- Each side of a war has one commander (`War.commanders`). At the start of every war update the
  best free general (skill minus 2 x coup risk) fills any empty or invalid slot. A general commands
  in one war at a time.
- Skill moves that side's attack and defence by up to 12% (skill 0.5 is neutral). Aggressive adds
  8% attack and removes 8% defence, cautious the reverse, a logistician improves supply by 5%.
- Each combat round, a commander who clearly out-trades the enemy (loss ratio over 1.3) gains
  victories and popularity; a heavy defeat costs popularity and can kill or sack the commander.
  Popularity fades 10% a year.
- A popular commander lifts war support slightly (3% x popularity a year).
- The corps ages: officers retire from 62 (25% a year) and are replaced (50% a year while below
  3), and an empty corps is refilled at once.

## Coups

Coup risk of a general = popularity x ambition x (1 - loyalty), x1.5 while commanding. The sum
over the corps, times 0.12, is added to the yearly coup chance of any nation (player included).
When a coup succeeds, the highest-risk general (at least 0.04) becomes the new leader and leaves
the corps.

## Player and AI

- Military panel: a Generals table (age, trait, skill, loyalty, popularity, coup risk, Fire) and a
  commander selector in each war card. `appointGeneral` is free; `fireGeneral` costs 3 political
  capital and 8% military approval.
- AI: a monthly `general` decision swaps in a clearly better or safer commander (logged with
  reasons, only recorded when it acts). The AI never fires generals.

## Not built

Army groups per front, air and navy commanders, purges and trials, generals as event characters,
the military faction's approval tracking an individual general.
