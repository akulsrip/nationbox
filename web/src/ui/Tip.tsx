import type { ReactNode } from 'react';

/** Hover tooltip: every number in the UI breaks down into its causes. */
export function Tip({ lines, children }: { lines: [string, string][]; children: ReactNode }) {
  return (
    <span className="tip">
      {children}
      <span className="tip-box" role="tooltip">
        {lines.map(([k, v]) => (
          <span key={k} className="tip-row">
            <span>{k}</span>
            <span>{v}</span>
          </span>
        ))}
      </span>
    </span>
  );
}
