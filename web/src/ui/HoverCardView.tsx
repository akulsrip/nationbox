import { useEffect, useRef, useState } from 'react';
import type { WorldMap } from '@nationbox/sim';
import type { Snapshot } from '../protocol';
import type { MapMode } from '../map/palette';
import { Flag } from './Flag';
import { hoverCardRows } from './hoverCard';

interface Props {
  snap: Snapshot;
  map: WorldMap;
  mode: MapMode;
  province: number;
  yours: number | null;
  /** Lines from the active map tool, shown below the province lines. */
  extra?: [string, string][] | null;
  /** Show only the tool's lines under the given title, with no delay. */
  exclusive?: boolean;
  title?: string | undefined;
  /** Pointer position inside the map area, in CSS px. */
  x: number;
  y: number;
}

/** How long the pointer rests on a province before the card appears. */
const DELAY_MS = 300;

/** The small info card near the cursor: nation, the hovered layer's numbers, and the province. */
export function HoverCardView({
  snap,
  map,
  mode,
  province,
  yours,
  extra = null,
  exclusive = false,
  title,
  x,
  y,
}: Props) {
  const [shown, setShown] = useState(exclusive);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (exclusive) return;
    const t = window.setTimeout(() => setShown(true), DELAY_MS);
    return () => window.clearTimeout(t);
  }, [exclusive]);
  const mine = yours !== null ? snap.nations[yours] : undefined;
  const card = hoverCardRows(snap, map, mode, province, mine);
  if (exclusive && (!extra || extra.length === 0)) return null;
  if (!shown || !card) return null;
  // Keep the card on screen: flip to the left / above when near the right or bottom edge.
  const parent = ref.current?.parentElement;
  const w = ref.current?.offsetWidth ?? 240;
  const h = ref.current?.offsetHeight ?? 160;
  const flipX = parent ? x + 18 + w > parent.clientWidth : false;
  const flipY = parent ? y + 18 + h > parent.clientHeight : false;
  const left = flipX ? x - 14 - w : x + 18;
  const top = flipY ? y - 14 - h : y + 18;
  return (
    <div
      ref={ref}
      className="hover-card"
      data-testid="hover-card"
      style={{ left: Math.max(4, left), top: Math.max(4, top) }}
    >
      {exclusive ? (
        <>
          <div className="hc-head">
            <strong>{title ?? card.title}</strong>
          </div>
          <div className="hc-rows hc-foot" data-testid="hover-extra">
            {(extra ?? []).map(([k, v]) => (
              <div key={`${k}-${v}`}>
                <span className="k">{k}</span>
                <span className="v">{v}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="hc-head">
            {card.nationId && <Flag id={card.nationId} height={16} />}
            <strong>{card.title}</strong>
          </div>
          <div className="hc-sub muted">{card.subtitle}</div>
          {card.rows.length > 0 && (
            <div className="hc-rows">
              {card.rows.map(([k, v]) => (
                <div key={k}>
                  <span className="k">{k}</span>
                  <span className="v">{v}</span>
                </div>
              ))}
            </div>
          )}
          {card.footer.length > 0 && (
            <div className="hc-rows hc-foot">
              {card.footer.map(([k, v]) => (
                <div key={k}>
                  <span className="k">{k}</span>
                  <span className="v">{v}</span>
                </div>
              ))}
            </div>
          )}
          {extra && extra.length > 0 && (
            <div className="hc-rows hc-foot" data-testid="hover-extra">
              {extra.map(([k, v]) => (
                <div key={`${k}-${v}`}>
                  <span className="k">{k}</span>
                  <span className="v">{v}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
