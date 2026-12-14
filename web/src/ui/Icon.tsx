/** Small line icons (24x24 grid, stroke only) so the UI needs no icon font or image files. */
const PATHS: Record<string, string> = {
  coin: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 7v10M9.5 9.5c0-1 1-1.5 2.5-1.5s2.5.6 2.5 1.7c0 2.3-5 1.3-5 3.8c0 1.1 1 1.5 2.5 1.5s2.5-.6 2.5-1.5',
  crown: 'M4 18h16M5 18l-1-10l5 4l3-6l3 6l5-4l-1 10',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10c-4-2-7-5-7-10V6z',
  flag: 'M6 21V4M6 5h11l-2 4l2 4H6',
  people:
    'M9 11a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM3 20c0-3.5 2.5-6 6-6s6 2.5 6 6M17 11a2.5 2.5 0 1 0 0-5M17 14c2.5 0 4 2 4 5',
  budget: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  cabinet: 'M4 9l8-5l8 5M6 9v9M10 9v9M14 9v9M18 9v9M3 20h18',
  events: 'M6 4h12v16H6zM9 8h6M9 12h6M9 16h4',
  parliament: 'M3 20h18M5 20v-8M9 20v-8M15 20v-8M19 20v-8M3 12l9-8l9 8',
  laws: 'M12 3v18M5 7h14M5 7l-2 6a3 3 0 0 0 4 0zM19 7l-2 6a3 3 0 0 0 4 0zM8 21h8',
  decrees: 'M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6',
  research: 'M9 3h6M10 3v6l-5 10a1.5 1.5 0 0 0 1.4 2h11.2a1.5 1.5 0 0 0 1.4-2l-5-10V3',
  diplomacy: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  construction: 'M3 21h18M5 21V9l5 3V9l5 3V5h4v16',
  trade: 'M4 8h14l-3-3M20 16H6l3 3',
  population: 'M12 12a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7zM5 21c0-4 3-7 7-7s7 3 7 7',
  ownership: 'M4 20h16M6 20V8l6-4l6 4v12M10 20v-6h4v6',
  agreements: 'M8 12l3 3l5-6M4 4h16v16H4z',
  treaties: 'M5 4h10l4 4v12H5zM9 12h6M9 16h6',
  intelligence: 'M2 12s4-7 10-7s10 7 10 7s-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6z',
  military: 'M5 21L19 7M15 5l4 0l0 4M9 5L5 5l0 4M5 19l4-4M19 19l-4-4',
  titles: 'M5 5h14v10H5zM9 19h6M12 15v4',
  settings:
    'M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  saves: 'M5 4h12l2 2v14H5zM8 4v5h8V4M8 20v-6h8v6',
};

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name] ?? ''} />
    </svg>
  );
}
