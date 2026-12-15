import { playerRules } from './control';
import {
  applyActions,
  createWorld,
  defaultContent,
  eventTemplate,
  formatDate,
  stepWithAi,
  takeControl,
} from '@nationbox/sim';
import type { GameState } from '@nationbox/sim';
import type { FromWorker, InboxItem, ToWorker } from '../protocol';
import type { SaveHeader } from '../saves/format';
import { geometryOf, playerView, snapshotOf } from './geometry';
import { packSave, unpackSave } from '../saves/format';

/** The simulation runs here, off the main thread. The page only sends commands and reads snapshots. */
let state: GameState | null = null;
let playerId: string | null = null;
/** Permanent (ironman) game: one save slot, autosaved, never loaded back. */
let permanent = false;
let lastAutosaveYear: number | null = null;
let lastAutosaveAt = 0;
let autoPauseMode: 'major' | 'all' | 'off' = 'major';
let speed = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let lastPost = 0;

/** Ticks per 100 ms interval at each speed (days per second: 10, 50, 200, 600). */
const TICKS_PER_STEP = [0, 1, 5, 20, 60];

const send = (m: FromWorker): void => (self as unknown as Worker).postMessage(m);

const nameOf = (id: string): string => state?.nations.find((n) => n.id === id)?.name ?? id;

function autosave(): void {
  if (!state || !playerId) return;
  // A permanent game that has ended is deleted by the page, not saved again.
  if (permanent && state.gameOver) return;
  lastAutosaveAt = Date.now();
  lastAutosaveYear = state.date.year;
  send(
    buildSave(
      permanent ? 'permanent' : 'autosave',
      permanent ? 'Permanent game' : 'Autosave',
      'autosave',
    ),
  );
}

function buildSave(id: string, label: string, kind: 'manual' | 'autosave'): FromWorker {
  if (!state || !playerId) throw new Error('There is no game to save yet.');
  const nation = state.nations.find((n) => n.id === playerId);
  const header: SaveHeader = {
    format: 'nationbox-save',
    version: 1,
    label,
    savedAt: new Date().toISOString(),
    mode: permanent ? 'permanent' : 'regular',
    kind,
    nationId: playerId,
    nation: nation?.name ?? playerId,
    date: formatDate(state.date),
  };
  return { type: 'saveData', id, text: packSave(header, state), header };
}

function post(): void {
  if (!state) return;
  send({
    type: 'snapshot',
    snapshot: snapshotOf(state, playerId ? playerView(state, playerId) : null),
  });
}

function stop(): void {
  if (timer !== null) clearInterval(timer);
  timer = null;
}

function run(): void {
  stop();
  if (speed <= 0 || !state) return;
  timer = setInterval(() => {
    if (!state) return;
    const n = TICKS_PER_STEP[speed] ?? 1;
    const started = Date.now();
    const inbox: InboxItem[] = [];
    let pauseReason: string | null = null;
    for (let i = 0; i < n; i++) {
      const inboxBefore = inbox.length;
      const before = new Set(state.wars.map((w) => w.id));
      const offersBefore = new Set(
        state.nations.find((n) => n.id === playerId)?.diplomacy.offers.map((o) => o.uid) ?? [],
      );
      const incidentKey = (s: typeof state): string => {
        const list = s?.nations.find((n) => n.id === playerId)?.intel.incidents ?? [];
        const last = list[list.length - 1];
        return last ? `${last.tick}-${last.op}-${last.other}` : '';
      };
      const incidentsBefore = incidentKey(state);
      const result = stepWithAi(state, defaultContent);
      const prev = state;
      state = result.state;
      const date = formatDate(state.date);
      // In opposition the AI runs the old nation: no "you decide" notices for it.
      const ruling = playerRules(state, playerId);
      for (const e of result.events) {
        if (!ruling) break;
        if (e.type === 'eventPending' && e.notice.nationId === playerId) {
          const tpl = eventTemplate(defaultContent, e.notice.template);
          inbox.push({ date, text: `Event: ${tpl.title}. ${tpl.text}`, major: e.notice.major });
          if (e.notice.major) pauseReason = pauseReason ?? `Event: ${tpl.title}.`;
        }
        if (e.type === 'eventAuto' && e.notice.nationId === playerId) {
          const tpl = eventTemplate(defaultContent, e.notice.template);
          inbox.push({
            date,
            text: `${tpl.title}: no decision in time, so "${e.notice.option ?? 'the default'}" was taken.`,
            major: false,
          });
        }
        if (e.type === 'election' && e.nationId === playerId) {
          const p = state.nations.find((n) => n.id === playerId)?.parliament;
          inbox.push({
            date,
            text: `Parliamentary election held. Your mandate: ${Math.round((p?.mandate ?? 0) * 100)}%.`,
            major: false,
          });
        }
        if (e.type === 'coupWarning' && e.nationId === playerId) {
          const who = e.plotter ? ` Intelligence points to ${e.plotter}.` : '';
          const text =
            e.stage === 1
              ? 'Officers are grumbling and rumours of discontent reach the palace. See the coup risk meter in the Cabinet panel.'
              : `Warning: a plot against you is taking shape.${who} It will not wait long; act in the Cabinet or Military panel.`;
          inbox.push({ date, text, major: e.stage === 2 });
          if (e.stage === 2) pauseReason = pauseReason ?? 'A coup plot is forming.';
        }
        if (e.type === 'coupFailed' && e.nationId === playerId) {
          inbox.push({
            date,
            text: `A coup attempt${e.plotter ? ` by ${e.plotter}` : ''} was crushed. The plotters are finished, but order has suffered.`,
            major: true,
          });
          pauseReason = pauseReason ?? 'A coup attempt failed.';
        }
        if (e.type === 'ministerResigned' && e.nationId === playerId) {
          inbox.push({
            date,
            text: `Your ${e.ministry} minister ${e.name} resigned.`,
            major: false,
          });
        }
      }
      // Opposition play: losing or winning an election, and scandals in the government.
      {
        const oppNow = state.opposition;
        const oppBefore = prev.opposition;
        const place = nameOf(oppNow?.nationId ?? oppBefore?.nationId ?? '');
        if (!oppBefore && oppNow && oppNow.nationId === playerId) {
          const text = `You lost the election. You now lead the opposition in ${place}: build support and win the next one.`;
          inbox.push({ date, text, major: true });
          pauseReason = text;
        } else if (oppBefore && !oppNow && !state.gameOver) {
          const text = `You won the election and are back in office in ${place}.`;
          inbox.push({ date, text, major: true });
          pauseReason = text;
        } else if (oppBefore && oppNow && oppNow.lost > oppBefore.lost) {
          const text = `You lost the election again. The opposition continues in ${place}.`;
          inbox.push({ date, text, major: true });
          pauseReason = text;
        }
        if (oppNow) {
          for (const e of result.events) {
            if (
              e.type === 'eventPending' &&
              e.notice.nationId === oppNow.nationId &&
              defaultContent.balance.opposition.scandalTemplates.includes(e.notice.template)
            ) {
              const tpl = eventTemplate(defaultContent, e.notice.template);
              const text = `Scandal in the government of ${place}: ${tpl.title}. You can expose it.`;
              inbox.push({ date, text, major: true });
              pauseReason = pauseReason ?? text;
            }
          }
        }
      }
      if (state.gameOver && !prev.gameOver && state.gameOver.nationId === playerId) {
        const text =
          state.gameOver.cause === 'coup'
            ? 'You have been overthrown in a coup. Your rule is over.'
            : 'You have been assassinated. Your rule is over.';
        inbox.push({ date, text, major: true });
        pauseReason = text;
      }
      if (ruling && incidentKey(state) !== incidentsBefore) {
        const list = state.nations.find((n) => n.id === playerId)?.intel.incidents ?? [];
        const last = list[list.length - 1];
        if (last) {
          inbox.push({
            date,
            text: `Foreign agents of ${nameOf(last.other ?? '')} were caught (${last.note.toLowerCase()}). See the Intelligence panel.`,
            major: false,
          });
        }
      }
      for (const o of ruling
        ? (state.nations.find((n) => n.id === playerId)?.diplomacy.offers ?? [])
        : []) {
        if (offersBefore.has(o.uid)) continue;
        inbox.push({
          date,
          text: `${nameOf(o.from)} offers a treaty (${o.kind}). See the Treaties panel.`,
          major: false,
        });
      }
      for (const war of state.wars) {
        if (before.has(war.id)) continue;
        const text = `${nameOf(war.attacker)} declared war on ${nameOf(war.defender)}.`;
        const yours = ruling && (war.attacker === playerId || war.defender === playerId);
        inbox.push({ date, text, major: true });
        pauseReason = yours && war.defender === playerId ? `${text} You are being attacked.` : text;
      }
      for (const id of before) {
        if (state.wars.some((w) => w.id === id)) continue;
        const old = prev.wars.find((w) => w.id === id);
        const text = old
          ? `The war between ${nameOf(old.attacker)} and ${nameOf(old.defender)} has ended.`
          : 'A war has ended.';
        inbox.push({ date, text, major: true });
        pauseReason = pauseReason ?? text;
      }
      const gameOverNow = !!state.gameOver && !prev.gameOver;
      if (autoPauseMode === 'off' && !gameOverNow) pauseReason = null;
      else if (autoPauseMode === 'all' && !pauseReason && inbox.length > inboxBefore) {
        pauseReason = (inbox[inbox.length - 1] as InboxItem).text;
      }
      if (pauseReason) break;
      if (Date.now() - started > 80) break;
    }
    if (inbox.length > 0) send({ type: 'inbox', items: inbox });
    if (pauseReason) {
      speed = 0;
      stop();
      autosave();
      post();
      send({ type: 'autoPause', reason: pauseReason });
      return;
    }
    if (playerId && state && state.date.year !== lastAutosaveYear) autosave();
    if (Date.now() - lastPost >= 100) {
      lastPost = Date.now();
      post();
    }
  }, 100);
}

onmessage = (event: MessageEvent<ToWorker>) => {
  const m = event.data;
  try {
    if (m.type === 'settings') {
      autoPauseMode = m.autoPause;
      return;
    }
    if (m.type === 'generate') {
      speed = 0;
      playerId = null;
      permanent = false;
      lastAutosaveYear = null;
      stop();
      send({ type: 'generating' });
      state = createWorld(
        {
          seed: m.seed,
          nations: m.nations,
          ...(m.startYear ? { startDate: `${m.startYear}-01-01` } : {}),
        },
        defaultContent,
      );
      send({
        type: 'world',
        map: state.map,
        geometry: geometryOf(state),
        snapshot: snapshotOf(state),
        playerId: null,
        permanent: false,
      });
    } else if (m.type === 'speed') {
      speed = m.speed;
      // Pausing is a natural moment to write the autosave (at most every few seconds).
      if (speed === 0 && playerId && Date.now() - lastAutosaveAt > 3000) autosave();
      run();
      post();
    } else if (m.type === 'takeOver' && state) {
      playerId = m.nationId;
      permanent = m.permanent === true;
      lastAutosaveYear = state.date.year;
      state = takeControl(state, m.nationId);
      post();
    } else if (m.type === 'save') {
      send(buildSave(m.id, m.label, m.kind));
    } else if (m.type === 'load') {
      let loaded: ReturnType<typeof unpackSave>;
      try {
        loaded = unpackSave(m.text);
      } catch (e) {
        send({ type: 'loadError', message: e instanceof Error ? e.message : String(e) });
        return;
      }
      stop();
      speed = 0;
      state = loaded.state;
      playerId = loaded.header.nationId;
      permanent = loaded.header.mode === 'permanent';
      lastAutosaveYear = state.date.year;
      send({
        type: 'world',
        map: state.map,
        geometry: geometryOf(state),
        snapshot: snapshotOf(state, playerView(state, playerId)),
        playerId,
        permanent,
      });
    } else if (m.type === 'actions' && state && playerId) {
      // Only the player's own nation can be commanded from the page.
      const mine = m.actions.filter((a) => a.nationId === playerId);
      const result = applyActions(state, mine, defaultContent);
      state = result.state;
      send({ type: 'outcomes', outcomes: result.outcomes });
      post();
    }
  } catch (e) {
    send({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
