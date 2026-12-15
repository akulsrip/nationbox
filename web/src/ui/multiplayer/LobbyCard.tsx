import type { Nation } from '@nationbox/sim';
import type { Lobby, LobbyPlayer, Snapshot } from '../../protocol';
import { Flag } from '../Flag';
import { num } from '../format';
import { useCountdown } from './useCountdown';

interface Props {
  lobby: Lobby;
  snap: Snapshot;
  /** The nation of the province clicked on the map, if any. */
  candidate: Nation | null;
  onClaim: (nationId: string) => void;
  onRelease: () => void;
  onReady: (ready: boolean) => void;
  /** Close the card and watch the game (only once it has started). */
  onWatch: () => void;
}

export function playerStatus(p: LobbyPlayer): string {
  if (p.aiCovering) return 'away (AI covering)';
  if (!p.connected) return 'away';
  return p.ready ? 'ready' : 'not ready';
}

/** The multiplayer room: who is here, which nations are free, claiming one, and Ready. */
export function LobbyCard({ lobby, snap, candidate, onClaim, onRelease, onReady, onWatch }: Props) {
  const me = lobby.players.find((p) => p.id === lobby.you);
  const seconds = useCountdown(lobby);
  const holder = (id: string) => lobby.players.find((p) => p.nationId === id);
  const canClaim = !lobby.started || !me?.nationId;
  const joinUrl = `${window.location.origin}/?join=${lobby.room}`;
  const nameOf = (id: string | null) =>
    id ? (snap.nations.find((n) => n.id === id)?.name ?? id) : 'watching';
  return (
    <div className="newgame lobby" data-testid="lobby">
      <h1>Room {lobby.room}</h1>
      <p className="muted small">
        Others on your network join at <code>{joinUrl}</code>
      </p>
      {me?.fallen && !me.nationId && (
        <p className="neg" data-testid="fallen">
          {me.fallen.cause === 'coup'
            ? `You were overthrown in a coup in ${nameOf(me.fallen.nationId)}.`
            : me.fallen.cause === 'revolution'
              ? `A revolution toppled you in ${nameOf(me.fallen.nationId)}.`
              : me.fallen.cause === 'conquered'
                ? `${nameOf(me.fallen.nationId)} was annexed.`
                : `You were assassinated in ${nameOf(me.fallen.nationId)}.`}{' '}
          Take over a nation run by the AI, or watch.
        </p>
      )}
      <h3>Players</h3>
      <table className="lobby-players">
        <tbody>
          {lobby.players.map((p) => (
            <tr key={p.id} className={p.connected ? '' : 'muted'}>
              <td>
                {p.name}
                {p.id === lobby.you ? ' (you)' : ''}
              </td>
              <td>{nameOf(p.nationId)}</td>
              <td className={p.ready ? 'pos' : ''}>{playerStatus(p)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Nations</h3>
      <table className="lobby-nations">
        <tbody>
          {snap.nations
            .filter((n) => !n.defunct)
            .map((n) => {
              const h = holder(n.id);
              const free = !h && n.aiControlled;
              return (
                <tr key={n.id} className={candidate?.id === n.id ? 'on' : ''}>
                  <td>
                    <Flag id={n.id} height={12} /> {n.name}
                  </td>
                  <td className="muted">
                    {n.provinces.length} prov, {num(n.population)} M, {n.government}
                  </td>
                  <td>
                    {h ? (
                      h.id === lobby.you ? (
                        <button onClick={onRelease} data-testid={`release-${n.id}`}>
                          Give up
                        </button>
                      ) : (
                        h.name
                      )
                    ) : free && canClaim ? (
                      <button onClick={() => onClaim(n.id)} data-testid={`claim-${n.id}`}>
                        {me?.nationId ? 'Switch' : 'Claim'}
                      </button>
                    ) : (
                      <span className="muted">AI</span>
                    )}
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
      <div className="buttons">
        {/* Everyone connected (spectators too) must be ready before the clock runs again. */}
        {lobby.speed === 0 && (
          <button
            className={me?.ready ? '' : 'primary'}
            onClick={() => onReady(!me?.ready)}
            data-testid="ready"
          >
            {me?.ready ? 'Not ready' : 'Ready'}
          </button>
        )}
        {lobby.started && (
          <button onClick={onWatch} data-testid="watch">
            Watch
          </button>
        )}
      </div>
      <p className="muted small">
        {seconds !== null
          ? `Everyone is ready: starting in ${seconds} s.`
          : lobby.started
            ? 'The game is running. Pick a free nation or watch.'
            : 'The game starts when every player is ready. Click a nation on the map or in the list.'}
      </p>
    </div>
  );
}
