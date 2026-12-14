import factionsJson from '../../../data/factions.json' with { type: 'json' };
import eventsJson from '../../../data/events.json' with { type: 'json' };
import newspaperJson from '../../../data/newspaper.json' with { type: 'json' };
import intelJson from '../../../data/intel.json' with { type: 'json' };
import treatiesJson from '../../../data/treaties.json' with { type: 'json' };
import lawsJson from '../../../data/laws.json' with { type: 'json' };
import governmentsJson from '../../../data/governments.json' with { type: 'json' };
import titlesJson from '../../../data/titles.json' with { type: 'json' };
import ideologiesJson from '../../../data/ideologies.json' with { type: 'json' };
import erasJson from '../../../data/eras.json' with { type: 'json' };
import techsJson from '../../../data/techs.json' with { type: 'json' };
import decreesJson from '../../../data/decrees.json' with { type: 'json' };
import unitsJson from '../../../data/units.json' with { type: 'json' };
import balanceJson from '../../../data/balance.json' with { type: 'json' };
import type {
  Balance,
  Content,
  EraDef,
  FactionDef,
  GovernmentDef,
  GovernmentType,
  IdeologyDef,
  IntelContent,
  NewspaperContent,
  EventsContent,
  DecreesContent,
  LawsContent,
  TreatiesContent,
  TechDef,
  TitlePreset,
  UnitDef,
} from './types';

export type * from './types';

function buildContent(): Content {
  const factions = factionsJson.factions as FactionDef[];
  const governments = {} as Record<GovernmentType, GovernmentDef>;
  for (const g of governmentsJson.governments as GovernmentDef[]) governments[g.id] = g;
  const titles = titlesJson.presets as TitlePreset[];
  const eras = erasJson.eras as EraDef[];
  const techs = techsJson.techs as TechDef[];
  const units = unitsJson.units as UnitDef[];
  const laws = lawsJson as unknown as LawsContent;
  return {
    laws,
    intel: intelJson as unknown as IntelContent,
    newspaper: newspaperJson as unknown as NewspaperContent,
    treaties: treatiesJson as unknown as TreatiesContent,
    events: eventsJson as unknown as EventsContent,
    decrees: decreesJson as unknown as DecreesContent,
    ideologies: ideologiesJson.ideologies as IdeologyDef[],
    factions,
    governments,
    titles,
    eras,
    techs,
    units,
    balance: balanceJson as unknown as Balance,
  };
}

/**
 * Content bundled from data/. Static import keeps sim/ free of file I/O; the same
 * JSON is bundled by Vite for the browser and loaded by tsx for the CLI.
 */
export const defaultContent: Content = buildContent();
