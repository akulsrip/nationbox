import type { NationId } from '../state/types';
import type { GameDate } from '../core/calendar';

/** One factor behind a decision, with its signed contribution to the option's score. */
export interface Reason {
  factor: string;
  contribution: number;
}

/** A logged AI decision. Stored so the debug inspector (and later intel) can ask "why?". */
export interface DecisionRecord {
  tick: number;
  date: GameDate;
  nationId: NationId;
  kind:
    | 'budget'
    | 'tax'
    | 'trade'
    | 'cabinet'
    | 'research'
    | 'war'
    | 'law'
    | 'event'
    | 'decree'
    | 'general'
    | 'nuclear'
    | 'debt'
    | 'coup'
    | 'pact'
    | 'build'
    | 'diplomacy'
    | 'intel';
  choice: string;
  score: number;
  /** Top reasons for the chosen option, largest contribution first. */
  reasons: Reason[];
  /** Every option considered, best first. */
  options: { choice: string; score: number }[];
}
