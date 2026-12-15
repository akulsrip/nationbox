import type { Lobby, Snapshot } from '../../protocol';
import { useCountdown } from './useCountdown';

const SPEED_LABEL = ['paused', '▶', '▶▶', '▶▶▶', '▶▶▶▶'];

interface Props {
  lobby: Lobby;
  snap: Snapshot;
  onReady: (ready: boolean) => void;
  /** Shown to a player without a nation: open the lobby to pick one. */
  onPick: (() => void) | null;
}

/**
 * Multiplayer clock status under the top bar: who is ready while paused (and the countdown), or the
 * speed the game runs at (the lowest anyone asked for) while running.
 */
export function MpStrip({ lobby, snap, onReady, onPick }: Props) {
  const me = lobby.players.find((p) => p.id === lobby.you);
  const seconds = useCountdown(lobby);
  const here = lobby.players.filter((p) => p.connected);
  const away = lobby.players.filter((p) => !p.connected);
  const nameOf = (id: string | null) =>
    id ? (snap.nations.find((n) => n.id === id)?.name ?? id) : 'watching';
  return (
    <div className="mp-strip" data-testid="mp-strip">
      {lobby.speed === 0 ? (
        <>
          <b>Paused.</b>
          {seconds !== null ? (
            <span data-testid="countdown">Starting in {seconds} s</span>
          ) : (
            <span className="muted">
              Ready:{' '}
              {here.map((p) => `${p.name} ${p.ready ? '✓' : '…'}`).join(', ') || 'nobody here'}
            </span>
          )}
          <button
            className={me?.ready ? '' : 'primary'}
            onClick={() => onReady(!me?.ready)}
            data-testid="mp-ready"
          >
            {me?.ready ? 'Not ready' : 'Ready'}
          </button>
        </>
      ) : (
        <span title={here.map((p) => `${p.name}: ${SPEED_LABEL[p.speed] ?? p.speed}`).join('\n')}>
          Running at {SPEED_LABEL[lobby.speed]} (the slowest speed anyone asked for)
        </span>
      )}
      {away.length > 0 && (
        <span className="muted">
          Away:{' '}
          {away
            .map((p) => `${p.name} (${nameOf(p.nationId)}${p.aiCovering ? ', AI covering' : ''})`)
            .join(', ')}
        </span>
      )}
      {onPick && (
        <button onClick={onPick} data-testid="mp-pick">
          Take over a nation
        </button>
      )}
    </div>
  );
}
