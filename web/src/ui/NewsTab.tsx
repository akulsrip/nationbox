import { useState } from 'react';
import { defaultContent, domesticPaper, issueOf, issueTicks, worldPaper } from '@nationbox/sim';
import type { GameState, Nation } from '@nationbox/sim';

const TAG_LABEL: Record<string, string> = {
  reliable: '',
  'state press': 'state press',
  intelligence: 'our sources',
  rumour: 'unconfirmed',
  retracted: 'retracted',
  paper: '',
  'state paper': 'official line',
  pamphlet: 'underground pamphlet',
};

function issueDate(state: GameState, issue: number): string {
  const days =
    (issue + 1) * issueTicks(state, defaultContent) * (state.config.tickLength === 'week' ? 7 : 1);
  const years = Math.floor(days / 365);
  return `No. ${issue + 1} · ${state.config.startDate.year + years}`;
}

export function NewsTab({ state, mine }: { state: GameState; mine: Nation | undefined }) {
  const [which, setWhich] = useState<'world' | 'domestic'>('world');
  const current = issueOf(state, defaultContent);
  const [back, setBack] = useState(1);
  // The current issue is still being written, so the latest finished one is shown first.
  const issue = Math.max(0, current - back);
  const world = which === 'world' ? worldPaper(state, mine ?? null, issue, defaultContent) : null;
  const home =
    which === 'domestic' && mine ? domesticPaper(state, mine, issue, defaultContent) : null;
  return (
    <div className="card paper" data-testid="news">
      <div className="paper-switch">
        <button
          className={which === 'world' ? 'on' : ''}
          onClick={() => setWhich('world')}
          data-testid="news-world"
        >
          World
        </button>
        <button
          className={which === 'domestic' ? 'on' : ''}
          disabled={!mine}
          onClick={() => setWhich('domestic')}
          data-testid="news-domestic"
        >
          Domestic
        </button>
      </div>
      <h2 className="masthead">
        {which === 'world' ? 'THE WORLD DISPATCH' : `${mine?.name ?? ''} CITIZEN`.toUpperCase()}
      </h2>
      <p className="muted dateline">
        {issueDate(state, issue)}
        {home ? ` · ${home.press} press` : ''}
      </p>
      <div className="paper-nav">
        <button disabled={issue <= 0} onClick={() => setBack(back + 1)}>
          ‹ Earlier
        </button>
        <button disabled={back <= 1} onClick={() => setBack(back - 1)}>
          Later ›
        </button>
      </div>
      {world?.stories.map((s) => (
        <article key={`${s.id}-${s.headline}`} className={`story ${s.tag.replace(' ', '-')}`}>
          <h3>{s.headline}</h3>
          {TAG_LABEL[s.tag] && <span className="tag">[{TAG_LABEL[s.tag]}]</span>}
          <p>{s.body}</p>
        </article>
      ))}
      {home?.stories.map((s) => (
        <article key={s.headline} className={`story ${s.tag.replace(' ', '-')}`}>
          <h3>{s.headline}</h3>
          {TAG_LABEL[s.tag] && <span className="tag">[{TAG_LABEL[s.tag]}]</span>}
          <p>{s.body}</p>
        </article>
      ))}
    </div>
  );
}
