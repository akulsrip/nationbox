# Coup conspiracies

PLACEHOLDER numbers in `data/balance.json` under `coups` (and `leaders`, `generals`, `rebels.coupPerFatigue` for the risk itself). Code: `sim/src/systems/coups.ts`. Save schema v36 (per-nation game-over and opposition arrived in v38).

## Why

A coup used to be a hidden dice roll once a year, so one could arrive "out of absolutely nowhere". Now it is a **visible conspiracy built from the same causes**, with warning signs and counter-play. A coup can only be attempted after months of warnings.

## Yearly coup risk (unchanged causes)

Sum of: base 0.4%, low stability (below 0.5), a strong but unhappy military (power x (1 - approval)), years in office, incumbency fatigue, ambitious generals, all scaled by the interior minister's skill. `coupRiskTerms` returns the parts; the Cabinet and Military panels show the total with a hover breakdown.

## Stages

0. **None.** Each tick a conspiracy may start with chance `startFactor` (2) x risk per year. It names a plotter: the most dangerous general, or the military faction as a whole.
1. **Grumbling** (at least 3 months). Rumours in the domestic paper (a state press denies them) and a world-paper story in the nation's own press (spun or hidden under a state press, seen through by observers with good intel). The player gets an inbox note.
2. **Plot** (at least 3 more months). Inbox warning that pauses the game. If the interior minister and the intelligence chief are good enough (`detectBase + detectPerInterior x skill + detectPerIntel x skill`) the warning names the plotter.
3. **Attempt.** After the minimum, a plot attempts at 4 times a year. It succeeds with chance `attemptBase + attemptPerMilitary x power x (1 - approval) + attemptGeneral x the general's popularity - attemptInterior x interior skill - attemptAgency x agency share - attemptWeakened (after a sweep)`, clamped 0.1 to 0.9.

A plot **fizzles** when the risk is low (`fizzlePerYear x (1 - risk / riskRef)`, half that in stage 2) or when the plotting general is no longer in the corps. A new leader (any cause but a coup) ends any plot against the old one. After a conspiracy ends there are `cooldownYears` (3) without a new one.

## Outcomes

- **Success:** as before. A risky general or a new leader takes over, the nation becomes authoritarian, stability drops, political capital goes to 0, the military gains approval and power. Against the player (or the shadowed opposition nation) it is game over.
- **Failure** (`survivesFailure`, true by default, confirmed by Luka): the leader survives; stability falls by 0.05, military approval by 0.1, the plotting general is removed, a "coup attempt fails" story runs and the plot is over. Setting `survivesFailure` to false makes every attempt succeed.

## Counter-measures (`counterCoup` action)

- **Arrest** (6 political capital, needs a revealed plot): ends the plot, removes a plotting general, military approval -0.1, stability -0.01.
- **Appease** (8% of a year's revenue, once a year): military approval +0.12, plotting general loyalty +0.15 (others +0.05); a plot in stage 2 drops to stage 1 half the time, a grumble ends a third of the time.
- **Sweep** (2 political capital, 3% of revenue): weakens the plot (-25 points of success chance) and may reveal the plotter (50% plus 40% x the intelligence chief's skill).
- Also: firing the plotting general (Military panel) ends the plot; a stronger interior minister, a funded agency and a happier military lower the risk and the success chance.

## AI

AI nations run the same model (no special rules) and answer a plot monthly with a logged `coup` decision (arrest, appease, sweep or wait). Their conspiracies appear in the news log and world paper.

## Web

Cabinet and Military panels: a "Coup risk" section with the risk (hover for causes), the stage, the plotter when known, the success chance of an imminent attempt, and the three counter buttons. Inbox notes for stage 1 and 2 and for a failed attempt.

## Not built

Plots by ministers or by a foreign agency (the fund-opposition operation could feed it), civil war after a failed coup, loyal-general counter-coups.
