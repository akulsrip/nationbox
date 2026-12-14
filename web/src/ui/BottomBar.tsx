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
  | 'titles';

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
];

export function BottomBar({
  open,
  setOpen,
  warCount,
  pendingEvents,
  pendingOffers,
  pendingPacts,
}: {
  open: PanelId | null;
  setOpen: (p: PanelId | null) => void;
  warCount: number;
  pendingEvents: number;
  pendingOffers: number;
  pendingPacts: number;
}) {
  return (
    <footer className="bottombar" data-testid="bottombar">
      {PANELS.map((p) => (
        <button
          key={p.id}
          className={open === p.id ? 'on' : ''}
          onClick={() => setOpen(open === p.id ? null : p.id)}
          data-testid={`open-${p.id}`}
        >
          {p.label}
          {p.id === 'military' && warCount > 0 ? ` (${warCount} at war)` : ''}
          {p.id === 'agreements' && pendingPacts > 0 ? ` (${pendingPacts})` : ''}
          {p.id === 'treaties' && pendingOffers > 0 ? ` (${pendingOffers})` : ''}
          {p.id === 'events' && pendingEvents > 0 ? ` (${pendingEvents})` : ''}
        </button>
      ))}
    </footer>
  );
}
