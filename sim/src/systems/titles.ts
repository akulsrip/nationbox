import type { Content, TitleRole } from '../content/types';
import type { Nation } from '../state/types';

/** Every role a title preset must name. Mirrors `roles` in data/titles.json. */
export const TITLE_ROLES = [
  'headOfState',
  'headOfGovernment',
  'parliament',
  'representative',
  'ministerFinance',
  'ministerInterior',
  'ministerForeign',
  'ministerDefence',
  'ministerIntelligence',
  'ministerIndustry',
] as const satisfies readonly TitleRole[];

/** What this nation calls the given role, from its title preset (data/titles.json). */
export function titleFor(nation: Nation, role: TitleRole, content: Content): string {
  const preset = content.titles.find((p) => p.id === nation.titlePreset);
  if (!preset) throw new Error(`Unknown title preset ${nation.titlePreset}`);
  return preset.titles[role];
}

/** The nation's full state name, e.g. "Kingdom of Drogrurt". */
export function stateName(nation: Nation, content: Content): string {
  const preset = content.titles.find((p) => p.id === nation.titlePreset);
  if (!preset) throw new Error(`Unknown title preset ${nation.titlePreset}`);
  return preset.stateForm.replace('{nation}', nation.name);
}
