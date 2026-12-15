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
  /** Extra lines for the hover card, or null for none. */
  hoverRows: (province: number) => Row[] | null;
  onClick: (province: number) => void;
}
