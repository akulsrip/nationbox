import { useState } from 'react';

const NAME_KEY = 'nationbox-name';

interface Props {
  room: string;
  onJoin: (name: string) => void;
}

/** Opened by `?join=ROOM`: pick a name and join the LAN host's room. */
export function JoinScreen({ room, onJoin }: Props) {
  const [name, setName] = useState(() => window.localStorage.getItem(NAME_KEY) ?? '');
  const submit = (): void => {
    const n = name.trim().slice(0, 24) || 'Player';
    window.localStorage.setItem(NAME_KEY, n);
    onJoin(n);
  };
  return (
    <div className="gameover" data-testid="join">
      <form
        className="card join"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <h2>Join room {room.toUpperCase()}</h2>
        <p className="muted">
          A multiplayer game on this host. Each player rules one nation; the AI runs the rest.
        </p>
        <label>
          Your name{' '}
          <input
            autoFocus
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            data-testid="join-name"
          />
        </label>
        <div className="row">
          <button className="primary" type="submit" data-testid="join-go">
            Join
          </button>
          <a href="/">Play single-player instead</a>
        </div>
      </form>
    </div>
  );
}
