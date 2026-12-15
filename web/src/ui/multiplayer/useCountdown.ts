import { useEffect, useState } from 'react';
import type { Lobby } from '../../protocol';

/** Seconds left on the lobby's start countdown, counted down locally between host messages. */
export function useCountdown(lobby: Lobby | null): number | null {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [, setNow] = useState(0);
  useEffect(() => {
    setEndsAt(lobby && lobby.countdownMs !== null ? Date.now() + lobby.countdownMs : null);
  }, [lobby]);
  useEffect(() => {
    if (endsAt === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [endsAt]);
  return endsAt === null ? null : Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
}
