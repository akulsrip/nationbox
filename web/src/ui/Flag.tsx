import { flagShapes } from '../map/flag';

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** A nation's flag as a small SVG. */
export function Flag({ id, height = 16 }: { id: string; height?: number }) {
  return (
    <svg
      className="flag"
      width={height * 1.5}
      height={height}
      viewBox="0 0 3 2"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {flagShapes(id).map((s, i) =>
        s.kind === 'rect' ? (
          <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} fill={hex(s.colour)} />
        ) : s.kind === 'circle' ? (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} fill={hex(s.colour)} />
        ) : (
          <polygon key={i} points={s.pts.join(' ')} fill={hex(s.colour)} />
        ),
      )}
    </svg>
  );
}
