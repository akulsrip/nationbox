export type PanelId =
  'budget' | 'cabinet' | 'parliament' | 'laws' | 'research' | 'diplomacy' | 'military' | 'titles';

export const PANELS: { id: PanelId; label: string }[] = [
  { id: 'budget', label: 'Budget' },
  { id: 'cabinet', label: 'Cabinet' },
  { id: 'parliament', label: 'Parliament' },
  { id: 'laws', label: 'Laws' },
  { id: 'research', label: 'Research' },
  { id: 'diplomacy', label: 'Diplomacy' },
  { id: 'military', label: 'Military' },
  { id: 'titles', label: 'Titles' },
];

export function BottomBar({
  open,
  setOpen,
  warCount,
}: {
  open: PanelId | null;
  setOpen: (p: PanelId | null) => void;
  warCount: number;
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
        </button>
      ))}
    </footer>
  );
}
