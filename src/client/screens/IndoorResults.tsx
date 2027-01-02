import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { LAST_TEAM, POINTS, type PublicPlayer, type StateMsg, isReferee, wonBy } from '../../shared/protocol';
import { rescueOn, vipOn } from '../../shared/settings';
import { useBack } from '../back';
import { useKept } from '../history';
import { WAYS, sideName } from '../indoors';
import { lasted } from '../lasted';
import { fateOf, headline, logLines } from '../log';
import { net, useNet } from '../net';
import { verdictOf } from '../objectives';
import { useBest } from '../record';
import { amReferee } from '../referee';
import { standingLine, standings } from '../teams';
import { clock } from '../ui/format';
import { Icon } from '../ui/icons';
import { Sheet } from '../ui/kit';
import { Confetti } from './Confetti';
import { LogList } from './PastGames';
import { refereeLine } from './Referee';
import { TalkLine } from './Talk';
import { TeamTable, teamColour } from './Teams';
import './indoors.css';

const BARS = { hide: 'How long each stayed free', freeze: 'How long each stayed free', tag: 'How long each was it', sardines: 'Who found them when' };

/** After a game in a house. No phone knows where anyone was, so there is the result and what happened, and nothing to play back. */
export function IndoorResults({ state }: { state: StateMsg }) {
  const { game, you, players } = state;
  const { replay } = useNet();
  const { settings } = game;
  const { play } = settings;
  const top = useRef<HTMLElement>(null);
  const [leaving, setLeaving] = useState(false);
  useBack(() => setLeaving(true));
  const best = useBest(state, replay);
  useKept(state, replay);
  useEffect(() => void net.send({ t: 'replay' }), []);

  const me = players.find((p) => p.id === you.id);
  const playedIt = !!me && me.startRole !== 'out';
  const tookPart = playedIt || amReferee(state);
  const referees = players.filter((p) => isReferee(p, game.phase));
  const won = playedIt && wonBy(game, me);
  /** Only as it happens, and not each time somebody opens the app again to look at it. */
  const [cheer] = useState(() => won && net.now() - game.endedAt < 12_000);
  const bars = useMemo(() => lasted(state, replay), [replay, players]);
  const lines = useMemo(() => (replay?.log ? logLines({ ...game, play, log: replay.log, players, teams: game.teams?.list ?? null }) : []), [replay]);
  const round = { ...game, play, players, log: replay?.log };
  const took = clock(game.endedAt - game.startedAt);
  const ran = players.filter((p) => p.startRole === 'runner');
  const why = play === 'tag' ? `The least time as it, in ${took}`
    : play === 'sardines' ? (game.winners && game.winners.length > 1 ? `Everyone else had found them after ${took}` : `Time ran out after ${took}`)
    : verdictOf(game, players) ?? (game.winner === 'hunters' ? `Everyone ${play === 'freeze' ? 'frozen' : 'caught'} in ${took}` : `${ran.filter((p) => p.caughtAt === null).length} of ${ran.length} got away`);
  const colour = game.winners ? 'runner' : game.winner === 'hunters' ? 'hunter' : 'runner';

  const order = [...players].filter((p) => p.startRole !== 'out').sort((a, b) => Number(wonBy(game, b)) - Number(wonBy(game, a)) || b.catches - a.catches || (b.caughtAt ?? Infinity) - (a.caughtAt ?? Infinity));
  const row = (p: PublicPlayer) => {
    const freed = replay?.freed.filter((f) => f.id === p.id).length ?? 0;
    return (
      <li key={p.id}>
        <i className={`mark ${p.startRole}`} />
        <span className="who">
          <b>{p.name}{p.id === you.id && ' (you)'}</b>
          <small>{p.id === game.vip && 'VIP. '}{fateOf(p, round)}{freed > 0 && `, set free ${freed === 1 ? 'once' : `${freed} times`}`}{play === 'hide' && p.startRole === 'runner' && p.catches ? `, then caught ${p.catches}` : ''}</small>
        </span>
      </li>
    );
  };
  const points = play === 'tag' ? `${POINTS.away} points for the least time as it`
    : play === 'sardines' ? `${POINTS.away} points for never being found, ${POINTS.catch} for finding them`
    : `${POINTS.away} points for getting away, ${POINTS.catch} for each catch${rescueOn(settings) ? `, ${POINTS.rescue} for each friend set free` : ''}${vipOn(settings) ? `, ${POINTS.vip} more for catching the VIP` : ''}`;

  return <>
    {cheer && <Confetti from={top} />}
    <div className="page results">
      <div className="leaf">
        <header ref={top} className={`verdict side-${colour}`}>
          <small>{WAYS[play].name}</small>
          <h1>{headline({ ...game, play, players })}</h1>
          <p>{why}</p>
          {game.teams && <p>{standingLine(standings(state))}</p>}
          {best && <p className="best">{best}</p>}
        </header>
        {bars.length > 0 && <section>
          <h2>{BARS[play]}</h2>
          <ol className="lasted">
            {bars.map((b, i) => (
              <li key={b.id} className={`${b.side} ${b.id === you.id ? 'mine' : ''}`} style={{ '--i': i } as React.CSSProperties}>
                <b>{b.id === you.id ? 'You' : b.name}</b><span>{b.words}</span>
                <i aria-hidden="true"><i style={{ width: `${b.share * 100}%` }} /></i>
              </li>
            ))}
          </ol>
        </section>}
        {lines.length > 0 && <section>
          <h2>What happened</h2>
          <LogList lines={lines} />
        </section>}
        {!tookPart && <p className="aside latecomer">You joined after this game began. You are in for the next one.</p>}
        <TalkLine state={state} />
        {game.teams && <TeamTable state={state}>{points}, and {LAST_TEAM} for the last team standing when nobody gets away.</TeamTable>}
        {game.rounds > 1 && (
          <section>
            <h2>{game.teams ? 'Each player' : `After ${game.rounds} rounds`}</h2>
            <ol className="table">
              {[...players].filter((p) => p.points || (p.online && !referees.includes(p))).sort((a, b) => b.points - a.points).map((p, _, all) => (
                <li key={p.id} className={p.id === you.id ? 'mine' : ''}>
                  {/* Level players share a place. */}
                  <i>{all.findIndex((q) => q.points === p.points) + 1}</i><b>{p.name}</b><span>{p.points}</span>
                </li>
              ))}
            </ol>
            {!game.teams && <p className="aside">{points}.</p>}
          </section>
        )}
        <section>
          {game.teams ? standings(state).map((t) => {
            const members = order.filter((p) => p.team === t.id);
            return members.length > 0 && <Fragment key={t.id}>
              <h2 className="team-name" style={teamColour(t.id)}><i className="bib" />{t.name}</h2>
              <ul className="players scores">{members.map(row)}</ul>
            </Fragment>;
          }) : game.winners ? <><h2>Players</h2><ul className="players scores">{order.map(row)}</ul></>
            : (['runner', 'hunter'] as const).map((side) => <Fragment key={side}>
              <h2>{sideName(settings, side)}s</h2>
              <ul className="players scores">{order.filter((p) => p.startRole === side).map(row)}</ul>
            </Fragment>)}
          {referees.length > 0 && <p className="aside">{refereeLine(state, true)}</p>}
        </section>
        <p className="hint">Nobody’s location was used. What happened stays on this phone under Past games.</p>
        <footer className="start-bar">
          {you.host ? <button type="button" className="slab go" onClick={() => net.send({ t: 'again' })}><Icon name="undo" /> Play again</button>
            : <p>Stay here to play again when the host is ready.</p>}
          <button type="button" className="button" onClick={() => net.leave()}>Leave</button>
        </footer>
      </div>
    </div>
    {leaving && (
      <Sheet title="Leave this game?" onClose={() => setLeaving(false)}>
        <p className="aside">What happened stays under Past games.</p>
        <button type="button" className="slab danger" onClick={() => net.leave()}>Leave game</button>
      </Sheet>
    )}
  </>;
}
