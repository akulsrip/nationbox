import factionsJson from '../../../data/factions.json' with { type: 'json' };
import governmentsJson from '../../../data/governments.json' with { type: 'json' };
import balanceJson from '../../../data/balance.json' with { type: 'json' };
import type { Balance, Content, FactionDef, GovernmentDef, GovernmentType } from './types';

export type * from './types';

function buildContent(): Content {
  const factions = factionsJson.factions as FactionDef[];
  const governments = {} as Record<GovernmentType, GovernmentDef>;
  for (const g of governmentsJson.governments as GovernmentDef[]) governments[g.id] = g;
  return { factions, governments, balance: balanceJson as unknown as Balance };
}

/**
 * Content bundled from data/. Static import keeps sim/ free of file I/O; the same
 * JSON is bundled by Vite for the browser and loaded by tsx for the CLI.
 */
export const defaultContent: Content = buildContent();
