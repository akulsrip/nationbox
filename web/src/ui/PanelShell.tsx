import { useEffect } from 'react';
import type { ReactNode } from 'react';
import type { Feedback } from '../useSim';
import { Glossary } from './PanelHelp';

/** A full-screen panel over the blurred map (Esc or the close button returns to the map). */
export function PanelShell({
  title,
  onClose,
  feedback,
  children,
}: {
  title: string;
  onClose: () => void;
  feedback: Feedback | null;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="panel-backdrop" data-testid="panel" onClick={onClose}>
      <section className="panel" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{title}</h2>
          <Glossary />
          <button onClick={onClose} data-testid="panel-close">
            Close
          </button>
        </header>
        <div className="panel-body">{children}</div>
        {feedback && (
          <footer className={feedback.ok ? 'ok' : 'bad'} data-testid="feedback">
            {feedback.text}
          </footer>
        )}
      </section>
    </div>
  );
}
