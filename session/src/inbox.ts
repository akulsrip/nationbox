import { defaultContent, eventTemplate, formatDate, oppositionOf } from '@nationbox/sim';
import type { Content, GameState, TickEvent } from '@nationbox/sim';
import type { InboxItem } from './protocol';

/** What one tick meant for one player: inbox lines and, if any, the reason to auto-pause. */
export interface TickNews {
  items: InboxItem[];
  /** Set when a major item would stop the clock (single-player auto-pause). */
  pauseReason: string | null;
  /** The player's own rule ended this tick (coup or assassination). */
  fell: boolean;
}

/** Is the player running `nationId` (not shadowing it as the opposition leader)? */
export function playerRules(
  state: Pick<GameState, 'oppositions'> | null,
  nationId: string | null,
): boolean {
  return !!nationId && !(state && oppositionOf(state, nationId));
}

/**
 * The inbox of the player who rules (or shadows, in opposition) `nationId` for one tick from `prev`
 * to `next`. A spectator (`nationId` null) still hears about wars starting and ending.
 */
export function inboxFor(
  prev: GameState,
  next: GameState,
  events: readonly TickEvent[],
  nationId: string | null,
  content: Content = defaultContent,
): TickNews {
  const items: InboxItem[] = [];
  let pauseReason: string | null = null;
  const nameOf = (id: string): string => next.nations.find((n) => n.id === id)?.name ?? id;
  const date = formatDate(next.date);
  const mineNow = nationId ? next.nations.find((n) => n.id === nationId) : undefined;
  const mineBefore = nationId ? prev.nations.find((n) => n.id === nationId) : undefined;
  // In opposition the AI runs the old nation: no "you decide" notices for it.
  const ruling = playerRules(next, nationId);

  for (const e of events) {
    if (!ruling) break;
    if (e.type === 'eventPending' && e.notice.nationId === nationId) {
      const tpl = eventTemplate(content, e.notice.template);
      items.push({ date, text: `Event: ${tpl.title}. ${tpl.text}`, major: e.notice.major });
      if (e.notice.major) pauseReason = pauseReason ?? `Event: ${tpl.title}.`;
    }
    if (e.type === 'eventAuto' && e.notice.nationId === nationId) {
      const tpl = eventTemplate(content, e.notice.template);
      items.push({
        date,
        text: `${tpl.title}: no decision in time, so "${e.notice.option ?? 'the default'}" was taken.`,
        major: false,
      });
    }
    if (e.type === 'election' && e.nationId === nationId) {
      const p = mineNow?.parliament;
      items.push({
        date,
        text: `Parliamentary election held. Your mandate: ${Math.round((p?.mandate ?? 0) * 100)}%.`,
        major: false,
      });
    }
    if (e.type === 'coupWarning' && e.nationId === nationId) {
      const who = e.plotter ? ` Intelligence points to ${e.plotter}.` : '';
      const text =
        e.stage === 1
          ? 'Officers are grumbling and rumours of discontent reach the palace. See the coup risk meter in the Cabinet panel.'
          : `Warning: a plot against you is taking shape.${who} It will not wait long; act in the Cabinet or Military panel.`;
      items.push({ date, text, major: e.stage === 2 });
      if (e.stage === 2) pauseReason = pauseReason ?? 'A coup plot is forming.';
    }
    if (e.type === 'revolutionWarning' && e.nationId === nationId) {
      const text =
        e.stage === 1
          ? 'Protests have broken out. See the Regime card in the Laws panel: concede, crack down or reform.'
          : 'Warning: the protests have become a mass movement and may try to take power. Act in the Laws panel.';
      items.push({ date, text, major: e.stage === 2 });
      if (e.stage === 2) pauseReason = pauseReason ?? 'A revolutionary movement is growing.';
    }
    if (e.type === 'coupFailed' && e.nationId === nationId) {
      items.push({
        date,
        text: `A coup attempt${e.plotter ? ` by ${e.plotter}` : ''} was crushed. The plotters are finished, but order has suffered.`,
        major: true,
      });
      pauseReason = pauseReason ?? 'A coup attempt failed.';
    }
    if (e.type === 'ministerResigned' && e.nationId === nationId) {
      items.push({ date, text: `Your ${e.ministry} minister ${e.name} resigned.`, major: false });
    }
  }

  // A fall recorded this tick for this nation (game over for its human ruler).
  const newFall = nationId
    ? (next.gameOvers.slice(prev.gameOvers.length).find((g) => g.nationId === nationId) ?? null)
    : null;

  if (nationId) {
    // Opposition play: losing or winning an election, and scandals in the government.
    const oppNow = oppositionOf(next, nationId);
    const oppBefore = oppositionOf(prev, nationId);
    const place = nameOf(nationId);
    if (!oppBefore && oppNow) {
      const text = `You lost the election. You now lead the opposition in ${place}: build support and win the next one.`;
      items.push({ date, text, major: true });
      pauseReason = text;
    } else if (oppBefore && !oppNow && !newFall && mineNow && !mineNow.aiControlled) {
      const text = `You won the election and are back in office in ${place}.`;
      items.push({ date, text, major: true });
      pauseReason = text;
    } else if (oppBefore && oppNow && oppNow.lost > oppBefore.lost) {
      const text = `You lost the election again. The opposition continues in ${place}.`;
      items.push({ date, text, major: true });
      pauseReason = text;
    }
    if (oppNow) {
      for (const e of events) {
        if (
          e.type === 'eventPending' &&
          e.notice.nationId === oppNow.nationId &&
          content.balance.opposition.scandalTemplates.includes(e.notice.template)
        ) {
          const tpl = eventTemplate(content, e.notice.template);
          const text = `Scandal in the government of ${place}: ${tpl.title}. You can expose it.`;
          items.push({ date, text, major: true });
          pauseReason = pauseReason ?? text;
        }
      }
    }
  }

  const fell = newFall !== null;
  if (newFall) {
    const text =
      newFall.cause === 'coup'
        ? 'You have been overthrown in a coup. Your rule is over.'
        : newFall.cause === 'revolution'
          ? 'A revolution has toppled your government. Your rule is over.'
          : newFall.cause === 'conquered'
            ? 'Your nation has been annexed. Your rule is over.'
            : 'You have been assassinated. Your rule is over.';
    items.push({ date, text, major: true });
    pauseReason = text;
  }

  if (mineNow && ruling) {
    const key = (list: typeof mineNow.intel.incidents | undefined): string => {
      const last = list?.[list.length - 1];
      return last ? `${last.tick}-${last.op}-${last.other}` : '';
    };
    if (key(mineNow.intel.incidents) !== key(mineBefore?.intel.incidents)) {
      const last = mineNow.intel.incidents[mineNow.intel.incidents.length - 1];
      if (last) {
        items.push({
          date,
          text: `Foreign agents of ${nameOf(last.other ?? '')} were caught (${last.note.toLowerCase()}). See the Intelligence panel.`,
          major: false,
        });
      }
    }
    const offersBefore = new Set(mineBefore?.diplomacy.offers.map((o) => o.uid) ?? []);
    for (const o of mineNow.diplomacy.offers) {
      if (offersBefore.has(o.uid)) continue;
      items.push({
        date,
        text: `${nameOf(o.from)} offers a treaty (${o.kind}). See the Treaties panel.`,
        major: false,
      });
    }
  }

  const before = new Set(prev.wars.map((w) => w.id));
  for (const war of next.wars) {
    if (before.has(war.id)) continue;
    const text = `${nameOf(war.attacker)} declared war on ${nameOf(war.defender)}.`;
    items.push({ date, text, major: true });
    pauseReason = ruling && war.defender === nationId ? `${text} You are being attacked.` : text;
  }
  for (const id of before) {
    if (next.wars.some((w) => w.id === id)) continue;
    const old = prev.wars.find((w) => w.id === id);
    const text = old
      ? `The war between ${nameOf(old.attacker)} and ${nameOf(old.defender)} has ended.`
      : 'A war has ended.';
    items.push({ date, text, major: true });
    pauseReason = pauseReason ?? text;
  }
  return { items, pauseReason, fell };
}
