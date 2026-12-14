import { Icon } from './Icon';

export type PanelId =
  | 'budget'
  | 'cabinet'
  | 'events'
  | 'parliament'
  | 'laws'
  | 'research'
  | 'diplomacy'
  | 'treaties'
  | 'intelligence'
  | 'saves'
  | 'military'
  | 'decrees'
  | 'trade'
  | 'construction'
  | 'agreements'
  | 'ownership'
  | 'population'
  | 'titles'
  | 'opposition';

export const PANELS: { id: PanelId; label: string }[] = [
  { id: 'budget', label: 'Budget' },
  { id: 'cabinet', label: 'Cabinet' },
  { id: 'events', label: 'Events' },
  { id: 'parliament', label: 'Parliament' },
  { id: 'laws', label: 'Laws' },
  { id: 'decrees', label: 'Decrees' },
  { id: 'research', label: 'Research' },
  { id: 'diplomacy', label: 'Diplomacy' },
  { id: 'construction', label: 'Construction' },
  { id: 'trade', label: 'Trade' },
  { id: 'population', label: 'Population' },
  { id: 'ownership', label: 'Ownership' },
  { id: 'agreements', label: 'Agreements' },
  { id: 'treaties', label: 'Treaties' },
  { id: 'intelligence', label: 'Intelligence' },
  { id: 'military', label: 'Military' },
  { id: 'titles', label: 'Titles' },
  { id: 'saves', label: 'Save / Load' },
  { id: 'opposition', label: 'Opposition' },
];

/** The bottom bar groups the panels; every panel appears in exactly one group. */
const GROUPS: { name: string; tone: string; ids: PanelId[] }[] = [
  {
    name: 'Economy',
    tone: 'gold',
    ids: ['budget', 'construction', 'trade', 'ownership', 'research', 'population'],
  },
  {
    name: 'Politics',
    tone: 'violet',
    ids: ['cabinet', 'parliament', 'laws', 'decrees', 'events', 'titles'],
  },
  { name: 'Foreign', tone: 'teal', ids: ['diplomacy', 'treaties', 'agreements', 'intelligence'] },
  { name: 'War', tone: 'red', ids: ['military'] },
  { name: 'Game', tone: 'blue', ids: ['saves'] },
];

/** While in opposition the player cannot run the nation: only these panels are offered. */
const OPPOSITION_GROUPS: typeof GROUPS = [
  { name: 'Opposition', tone: 'violet', ids: ['opposition', 'parliament', 'population'] },
  { name: 'Game', tone: 'blue', ids: ['saves'] },
];

export function BottomBar({
  open,
  setOpen,
  warCount,
  pendingEvents,
  pendingOffers,
  pendingPacts,
  opposition,
}: {
  open: PanelId | null;
  setOpen: (p: PanelId | null) => void;
  warCount: number;
  pendingEvents: number;
  pendingOffers: number;
  pendingPacts: number;
  opposition: boolean;
}) {
  return (
    <footer className="bottombar" data-testid="bottombar">
      {(opposition ? OPPOSITION_GROUPS : GROUPS).map((g) => (
        <div key={g.name} className={`bargroup ${g.tone}`}>
          <span className="bargroup-name">{g.name}</span>
          <div className="bargroup-buttons">
            {g.ids.map((id) => {
              const p = PANELS.find((x) => x.id === id);
              if (!p) return null;
              const badge =
                id === 'military'
                  ? warCount
                  : id === 'agreements'
                    ? pendingPacts
                    : id === 'treaties'
                      ? pendingOffers
                      : id === 'events'
                        ? pendingEvents
                        : 0;
              return (
                <button
                  key={id}
                  className={open === id ? 'on' : ''}
                  onClick={() => setOpen(open === id ? null : id)}
                  data-testid={`open-${id}`}
                >
                  <Icon name={id} />
                  <span>{p.label}</span>
                  {badge > 0 && <em className="badge">{badge}</em>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </footer>
  );
}
