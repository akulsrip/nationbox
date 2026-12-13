import { useEffect, useState } from 'react';
import { MapView } from './map/MapView';
import { ownersOf } from './map/palette';
import type { MapMode } from './map/palette';
import { NewGame } from './ui/NewGame';
import { SidePanel } from './ui/SidePanel';
import { TopBar } from './ui/TopBar';
import { useSim } from './useSim';

export function App() {
  const sim = useSim();
  const [mode, setMode] = useState<MapMode>('political');
  const [selected, setSelected] = useState<number | null>(null);
  const [yours, setYours] = useState<number | null>(null);
  const { world, snap, generate } = sim;

  // A first world to look at right away.
  useEffect(() => {
    generate(42, 6);
  }, [generate]);

  // A new world clears the selection and any chosen nation.
  useEffect(() => {
    setSelected(null);
    setYours(null);
  }, [world]);

  // Space pauses and resumes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === 'Space' && yours !== null && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        sim.setSpeed(sim.speed === 0 ? 2 : 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const owner =
    world && snap && selected !== null
      ? (ownersOf(snap, world.map.provinces.length)[selected] as number)
      : -1;
  const candidate = snap && owner >= 0 ? (snap.nations[owner] ?? null) : null;
  const nation = snap && yours !== null ? (snap.nations[yours] ?? null) : null;

  return (
    <div className="app">
      {snap && (
        <TopBar
          snap={snap}
          nation={nation}
          speed={sim.speed}
          setSpeed={sim.setSpeed}
          mode={mode}
          setMode={setMode}
        />
      )}
      <main className="stage">
        {world && snap && (
          <MapView
            map={world.map}
            geometry={world.geometry}
            snap={snap}
            mode={mode}
            selected={selected}
            yours={yours}
            onSelect={setSelected}
          />
        )}
        {world && snap && yours !== null && (
          <SidePanel map={world.map} snap={snap} selected={selected} yours={yours} />
        )}
        {yours === null && (
          <NewGame
            busy={sim.busy}
            hasWorld={world !== null}
            candidate={candidate}
            onGenerate={generate}
            onStart={() => owner >= 0 && setYours(owner)}
          />
        )}
        {sim.notice && (
          <div className="notice" data-testid="notice">
            {sim.notice}
            <button onClick={sim.dismissNotice}>OK</button>
          </div>
        )}
        {sim.error && <div className="notice error">{sim.error}</div>}
        {sim.busy && world && <div className="busy">Generating…</div>}
      </main>
    </div>
  );
}
