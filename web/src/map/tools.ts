import type { Row } from '../ui/hoverCard';

/**
 * A map tool turns the map into a place to act: it recolours provinces, marks work in progress,
 * adds lines to the hover card and takes the click. One tool is active at a time (see App).
 */
export interface MapTool {
  id: string;
  /** Colour per province, replacing the layer's own colours (flags are switched off). */
  tint: number[];
  /** Progress rings drawn at province centres. */
  rings: { province: number; fraction: number; paused: boolean }[];
  /** Building icons with a level count (x/max) drawn at province centres. */
  marks?: { province: number; kind: 'farm' | 'mine' | 'factory'; level: number; max: number }[];
  /** True: the hover card shows only the tool's own lines, with no delay. */
  exclusive?: boolean;
  /** Title for the exclusive hover card (the province name). */
  hoverTitle?: (province: number) => string;
  /** Extra lines for the hover card, or null for none. */
  hoverRows: (province: number) => Row[] | null;
  onClick: (province: number) => void;
}
