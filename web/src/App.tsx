import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDate, gameOverOf, oppositionOf } from '@nationbox/sim';
import type { Action, BuildingKind } from '@nationbox/sim';
import { MapView } from './map/MapView';
import { ownersOf } from './map/palette';
import type { MapMode } from './map/palette';
import { MapLegend } from './ui/MapLegend';
import { PanelTip } from './ui/PanelHelp';
import { advisorNotes, dueNotes, monthIndex } from './help/advisor';
import { chiefName } from './help/chief';
import { helpState, markHelp, recordAlerts } from './help/store';
import { getSettings } from './settings';
import { useSettings } from './settings';
import { sounds } from './sound';
import { NewGame } from './ui/NewGame';
import { BottomBar } from './ui/BottomBar';
import { ConstructionToolBar } from './ui/tools/ConstructionToolBar';
import { constructionTool } from './ui/tools/construction';
import type { PanelId } from './ui/BottomBar';
import { PanelShell } from './ui/PanelShell';
import { OppositionPanel } from './ui/panels/OppositionPanel';
import { BudgetPanel } from './ui/panels/BudgetPanel';
import { CabinetPanel } from './ui/panels/CabinetPanel';
import { PopulationPanel } from './ui/panels/PopulationPanel';
import { OwnershipPanel } from './ui/panels/OwnershipPanel';
import { ConstructionPanel } from './ui/panels/ConstructionPanel';
import { DecreesPanel } from './ui/panels/DecreesPanel';
import { TradePanel } from './ui/panels/TradePanel';
import { AgreementsPanel } from './ui/panels/AgreementsPanel';
import { DiplomacyPanel } from './ui/panels/DiplomacyPanel';
import { SavesPanel } from './ui/panels/SavesPanel';
import { IntelligencePanel } from './ui/panels/IntelligencePanel';
import { TreatiesPanel } from './ui/panels/TreatiesPanel';
import { EventsPanel } from './ui/panels/EventsPanel';
import { LawsPanel } from './ui/panels/LawsPanel';
import { ParliamentPanel } from './ui/panels/ParliamentPanel';
import { MilitaryPanel } from './ui/panels/MilitaryPanel';
import { ResearchPanel } from './ui/panels/ResearchPanel';
import { TitlesPanel } from './ui/panels/TitlesPanel';
import { SidePanel } from './ui/SidePanel';
import { TopBar } from './ui/TopBar';
import { useSim } from './useSim';
import type { JoinInfo } from './transport';
import { JoinScreen } from './ui/multiplayer/JoinScreen';
import { LobbyCard } from './ui/multiplayer/LobbyCard';
import { MpStrip } from './ui/multiplayer/MpStrip';

const PANEL_TITLES: Record<PanelId, string> = {
  budget: 'Budget and taxes',
  cabinet: 'Cabinet',
  events: 'Events and decisions',
  treaties: 'Treaties and blocs',
  intelligence: 'Intelligence',
  saves: 'Save and load',
  parliament: 'Parliament',
  laws: 'Laws and reforms',
  decrees: 'Decrees and campaigns',
  construction: 'Construction',
  trade: 'Trade, tariffs and credit',
  population: 'Population',
  ownership: 'Ownership of industry',
  agreements: 'Agreements, sanctions and ultimatums',
  research: 'Research',
  diplomacy: 'Diplomacy and trade',
  military: 'Military',
  titles: 'Titles',
  opposition: 'Opposition',
};

/** `?join=ROOM` opens the multiplayer join screen; otherwise a single-player game in this tab. */
export function App() {
  const params = new URLSearchParams(window.location.search);
  const room = params.get('join');
  const seat = params.get('seat');
  const [join, setJoin] = useState<JoinInfo | null>(null);
  if (room && !join) {
    return (
      <JoinScreen
        room={room}
        onJoin={(name) => setJoin({ room, name, ...(seat ? { seat } : {}) })}
      />
    );
  }
  return <Game join={join} />;
}

function Game({ join }: { join: JoinInfo | null }) {
  const sim = useSim(join);
  const [mode, setMode] = useState<MapMode>('political');
  const [selected, setSelected] = useState<number | null>(null);
  const [toolOn, setToolOn] = useState(false);
  const [toolKind, setToolKind] = useState<BuildingKind>('farm');
  const [yours, setYours] = useState<number | null>(null);
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [watching, setWatching] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { world, snap, generate } = sim;
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const multi = sim.multi;
  const lobby = multi?.lobby ?? null;
  const me = lobby?.players.find((p) => p.id === lobby.you) ?? null;

  // A first world to look at right away (a multiplayer host sends its own).
  useEffect(() => {
    if (!join) generate(42, 6);
  }, [generate]);

  // A new world clears the selection and any chosen nation.
  useEffect(() => {
    setSelected(null);
    setPanel(null);
    setWatching(false);
    setLeaving(false);
    // A loaded game arrives with its player nation already chosen.
    const loaded = sim.loadedPlayer;
    const index = loaded ? (snapRef.current?.nations.findIndex((n) => n.id === loaded) ?? -1) : -1;
    setYours(index >= 0 ? index : null);
  }, [world]);

  // Multiplayer: your nation is whatever the host says you hold.
  const myNation = me?.nationId ?? null;
  useEffect(() => {
    if (!multi) return;
    const index = myNation
      ? (snapRef.current?.nations.findIndex((n) => n.id === myNation) ?? -1)
      : -1;
    setYours(index >= 0 ? index : null);
    if (myNation) setWatching(false);
    if (!myNation) setPanel(null);
  }, [myNation, world]);

  // A major event pauses the game and opens the Events panel.
  useEffect(() => {
    if (sim.notice?.startsWith('Event:')) setPanel('events');
  }, [sim.notice]);

  // A soft click on every button, and the auto-pause setting follows the settings store.
  const settings = useSettings();
  useEffect(() => {
    sim.setAutoPause(settings.autoPause);
  }, [settings.autoPause]);
  useEffect(() => {
    const onClick = (e: MouseEvent): void => {
      if (e.target instanceof Element && e.target.closest('button')) sounds.click();
    };
    window.addEventListener('click', onClick);
    return () => window.removeEventListener('click', onClick);
  }, []);

  // Voted out: the world runs fast until the next election (the clock still stops at the big moments).
  const yourId = snap && yours !== null ? (snap.nations[yours]?.id ?? null) : null;
  const inOpposition = !!snap && !!yourId && oppositionOf(snap, yourId) !== null;
  const wasOpposition = useRef(false);
  // First-steps checklist: tick items off as the player does them.
  const act = useCallback(
    (...actions: Action[]) => {
      for (const a of actions) {
        if (a.type === 'setBudget' || a.type === 'setTaxRate') markHelp('budget');
        if (a.type === 'setResearchPriorities') markHelp('research');
        if (a.type === 'build') markHelp('build');
      }
      sim.act(...actions);
    },
    [sim.act],
  );
  const modesSeen = useRef(new Set<string>());
  useEffect(() => {
    modesSeen.current.add(mode);
    if (modesSeen.current.size >= 2) markHelp('layers');
  }, [mode]);
  // Resuming after a pause (Space) goes back to the speed you last ran at.
  const lastSpeed = useRef(2);
  useEffect(() => {
    if (sim.speed > 0) {
      lastSpeed.current = sim.speed;
      markHelp('unpause');
    }
  }, [sim.speed]);
  useEffect(() => {
    // In multiplayer the clock is shared (the slowest speed asked for), so leave it alone.
    if (inOpposition && !wasOpposition.current && !multi) sim.setSpeed(5);
    wasOpposition.current = inOpposition;
  }, [inOpposition]);

  // Space pauses and resumes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement) return;
      if (e.code === 'Escape') setToolOn(false);
      if (e.code !== 'Space') return;
      if (multi && lobby) {
        // Multiplayer: Space pauses a running game, and while paused toggles your Ready.
        e.preventDefault();
        if (sim.speed > 0) sim.setSpeed(0);
        else sim.ready(!me?.ready);
      } else if (yours !== null) {
        e.preventDefault();
        sim.setSpeed(sim.speed === 0 ? lastSpeed.current : 0);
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
  // Single-player game over (multiplayer shows it in the lobby card, see below).
  const fall = snap && nation && !multi ? gameOverOf(snap, nation.id) : null;
  const showLobby =
    !!multi && !!lobby && !!snap && !multi.lost && (!lobby.started || (!myNation && !watching));
  // Chief of staff: monthly problem alerts, and a tick for opening the cabinet.
  const chief = world && nation ? chiefName(world.map, nation) : undefined;
  const month = snap ? monthIndex(snap.date) : 0;
  useEffect(() => {
    if (panel === 'cabinet') markHelp('cabinet');
  }, [panel]);
  useEffect(() => {
    if (!snap || !nation || inOpposition || !getSettings().helper) return;
    const due = dueNotes(advisorNotes(snap, nation.id), helpState().lastAlert, month);
    recordAlerts(due, formatDate(snap.date), month);
  }, [month, nation?.id]);
  const tool =
    toolOn && world && snap && nation && !inOpposition
      ? constructionTool(snap, world.map, nation, toolKind, act)
      : null;

  return (
    <div className="app">
      {snap && (
        <TopBar
          snap={snap}
          nation={nation}
          speed={sim.speed}
          setSpeed={sim.setSpeed}
          requested={me?.speed ?? null}
          mode={mode}
          setMode={setMode}
          onMenu={yours !== null || multi ? () => setLeaving(true) : undefined}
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
            tool={tool}
            onSelect={setSelected}
            onOrder={(warId, objective, stance) =>
              nation &&
              act({ type: 'setFrontOrders', nationId: nation.id, warId, stance, objective })
            }
          />
        )}
        {world && snap && !tool && <MapLegend mode={mode} map={world.map} snap={snap} />}
        {world && snap && yours !== null && (
          <SidePanel
            map={world.map}
            snap={snap}
            selected={selected}
            yours={yours}
            inbox={sim.inbox}
            {...(chief ? { chief } : {})}
            onOpenPanel={(p) => setPanel(p as PanelId)}
          />
        )}
        {yours === null && !multi && (
          <NewGame
            busy={sim.busy}
            hasWorld={world !== null}
            candidate={candidate}
            onGenerate={generate}
            storage={sim.storage}
            savesVersion={sim.savesVersion}
            saveStatus={sim.saveStatus}
            onLoad={sim.load}
            onStart={(permanent) => {
              if (owner < 0 || !snap) return;
              sim.takeOver((snap.nations[owner] as { id: string }).id, permanent);
              setYours(owner);
            }}
          />
        )}
        {sim.notice && (
          <div className="notice" data-testid="notice">
            {sim.notice}
            <button onClick={sim.dismissNotice}>OK</button>
          </div>
        )}
        {sim.error && (
          <div className="notice error">
            {sim.error}
            <button onClick={sim.dismissError}>OK</button>
          </div>
        )}
        {showLobby && lobby && snap && (
          <LobbyCard
            lobby={lobby}
            snap={snap}
            candidate={candidate}
            onClaim={sim.claim}
            onRelease={sim.release}
            onReady={sim.ready}
            onWatch={() => setWatching(true)}
          />
        )}
        {multi && lobby && snap && !showLobby && !multi.lost && (
          <MpStrip
            lobby={lobby}
            snap={snap}
            onReady={sim.ready}
            onPick={myNation ? null : () => setWatching(false)}
          />
        )}
        {multi && !lobby && !multi.lost && <div className="busy">Connecting to the host…</div>}
        {multi?.lost && (
          <div className="gameover" data-testid="connection-lost">
            <div className="card">
              <h2>Disconnected</h2>
              <p>{multi.lost}</p>
              {!multi.refused && (
                <p className="muted">
                  The host keeps your seat: reconnect within a minute and you keep your nation;
                  after that the AI runs it until you are back.
                </p>
              )}
              <div className="row">
                {!multi.refused && (
                  <button className="primary" onClick={() => window.location.reload()}>
                    Reconnect
                  </button>
                )}
                <a href="/">Play single-player</a>
              </div>
            </div>
          </div>
        )}
        {fall && nation && !watching && (
          <div className="gameover" data-testid="gameover">
            <div className="card">
              <h2>
                {fall.cause === 'coup'
                  ? 'Overthrown'
                  : fall.cause === 'revolution'
                    ? 'Toppled'
                    : fall.cause === 'conquered'
                      ? 'Conquered'
                      : 'Assassinated'}
              </h2>
              <p>
                {fall.cause === 'coup'
                  ? `The army has seized power in ${nation.name}. Your rule is over.`
                  : fall.cause === 'revolution'
                    ? `A revolution has swept away your government in ${nation.name}. Your rule is over.`
                    : fall.cause === 'conquered'
                      ? `${nation.name} has been annexed. Your rule is over.`
                      : `You were killed in an attack. Your rule over ${nation.name} is over.`}
              </p>
              {sim.permanent && (
                <p className="muted">This permanent game is over and its save has been removed.</p>
              )}
              <div className="row">
                <button
                  data-testid="gameover-new"
                  onClick={() => generate(Math.floor(Math.random() * 1e6), 6)}
                >
                  Start a new world
                </button>
                <button data-testid="gameover-watch" onClick={() => setWatching(true)}>
                  Watch the world go on
                </button>
              </div>
            </div>
          </div>
        )}
        {leaving && (
          <div className="gameover" data-testid="leave">
            <div className="card leave">
              <h2>{multi ? 'Leave this room?' : 'Leave this game?'}</h2>
              <p>
                {multi
                  ? 'The game goes on without you. The host keeps your seat: open the join link again within a minute to keep your nation; after that the AI runs it until you are back.'
                  : sim.permanent
                    ? 'This permanent game is saved. Pick Continue on the start screen to come back to it.'
                    : 'Unsaved progress is lost. The game also autosaves every in-game year and whenever you pause; use the Saves panel to save now.'}
              </p>
              <div className="row">
                <button
                  data-testid="leave-confirm"
                  onClick={() => {
                    // Leaving a room closes the connection; the others play on.
                    if (multi) {
                      window.location.href = '/';
                      return;
                    }
                    sim.setSpeed(0);
                    setLeaving(false);
                    generate(Math.floor(Math.random() * 1e6), 6);
                  }}
                >
                  {multi ? 'Leave the room' : 'Quit to the menu'}
                </button>
                <button data-testid="leave-cancel" onClick={() => setLeaving(false)}>
                  Keep playing
                </button>
              </div>
            </div>
          </div>
        )}
        {sim.busy && world && <div className="busy">Generating…</div>}
      </main>
      {nation && tool && world && (
        <ConstructionToolBar
          map={world.map}
          nation={nation}
          kind={toolKind}
          setKind={setToolKind}
          onClose={() => setToolOn(false)}
          onTable={() => setPanel('construction')}
          act={act}
        />
      )}
      {nation && !tool && (
        <BottomBar
          opposition={inOpposition}
          open={toolOn ? 'construction' : panel}
          setOpen={(p) => {
            if (p === 'construction' || (p === null && toolOn)) setToolOn(p === 'construction');
            else setPanel(p);
          }}
          pendingEvents={nation.events.pending.length}
          pendingOffers={nation.diplomacy.offers.length}
          pendingPacts={nation.diplomacy.pactOffers.length}
          warCount={
            snap
              ? snap.wars.filter((w) => w.attacker === nation.id || w.defender === nation.id).length
              : 0
          }
        />
      )}
      {panel && world && snap && nation && snap.view && (
        <PanelShell
          title={PANEL_TITLES[panel]}
          onClose={() => setPanel(null)}
          feedback={sim.feedback}
        >
          <PanelTip panel={panel} />
          {(() => {
            const props = { snap, map: world.map, nation, view: snap.view, act };
            switch (panel) {
              case 'opposition':
                return <OppositionPanel {...props} />;
              case 'budget':
                return <BudgetPanel {...props} />;
              case 'cabinet':
                return <CabinetPanel {...props} />;
              case 'events':
                return <EventsPanel {...props} />;
              case 'saves':
                return (
                  <SavesPanel
                    nation={nation}
                    date={formatDate(snap.date)}
                    permanent={sim.permanent}
                    multiplayer={!!multi}
                    storage={sim.storage}
                    savesVersion={sim.savesVersion}
                    saveStatus={sim.saveStatus}
                    onSave={sim.save}
                    onLoad={(text) => {
                      setPanel(null);
                      sim.load(text);
                    }}
                  />
                );
              case 'intelligence':
                return <IntelligencePanel {...props} />;
              case 'treaties':
                return <TreatiesPanel {...props} />;
              case 'parliament':
                return <ParliamentPanel {...props} />;
              case 'laws':
                return <LawsPanel {...props} />;
              case 'research':
                return <ResearchPanel {...props} />;
              case 'diplomacy':
                return <DiplomacyPanel {...props} />;
              case 'military':
                return <MilitaryPanel {...props} />;
              case 'decrees':
                return <DecreesPanel {...props} />;
              case 'population':
                return <PopulationPanel {...props} />;
              case 'ownership':
                return <OwnershipPanel {...props} />;
              case 'construction':
                return <ConstructionPanel {...props} />;
              case 'trade':
                return <TradePanel {...props} />;
              case 'agreements':
                return <AgreementsPanel {...props} />;
              case 'titles':
                return <TitlesPanel {...props} />;
            }
          })()}
        </PanelShell>
      )}
    </div>
  );
}
