import { Bot, Crown, User } from 'lucide-react';
import type { Game } from '../engine/types.ts';
import { fmt, SEAT_COLORS } from '../lib/format.ts';

interface Props {
  game: Game;
  /** Online: tokens of joined phones that are connected; anyone else with a phone is away. */
  connected?: string[] | null;
  /** Online: this phone's token, or 'host' on the host's phone, to mark the viewer's own row. */
  me?: string | null;
}

export function Scoreboard({ game, connected = null, me = null }: Props) {
  const top = Math.max(...game.players.map((p) => p.score));
  const over = game.phase === 'over';
  return (
    <section className="scores" aria-label="Scores">
      <div className="scores-head">
        <h2>Scores</h2>
        <span>First to {fmt(game.rules.target)}</span>
      </div>
      <ol className={`score-list ${game.players.length > 3 ? 'score-list-many' : ''}`}>
        {game.players.map((p, i) => {
          const now = !over && i === game.current;
          const winner = over && game.winners.includes(i);
          const pct = Math.min(100, (p.score / game.rules.target) * 100);
          return (
            <li
              key={i}
              className={`score-row ${now ? 'now' : ''} ${winner ? 'winner' : ''}`}
              style={{ ['--pc' as string]: SEAT_COLORS[i % SEAT_COLORS.length] }}
              aria-current={now ? 'true' : undefined}
            >
              <span className="score-badge" aria-hidden="true">
                {winner ? <Crown size={15} /> : p.kind === 'bot' ? <Bot size={15} /> : <User size={15} />}
              </span>
              <span className="score-name">
                <span className="score-name-text">
                  {p.name}
                  {me && (p.remote ? p.remote === me : me === 'host' && p.kind === 'human') && <span className="score-you"> (you)</span>}
                </span>
                {connected && p.remote && !connected.includes(p.remote) && <small className="score-tag">Away: the computer plays for now</small>}
                {game.finalRound === i && <small className="score-tag">Reached {fmt(game.rules.target)}</small>}
                {!p.onBoard && <small className="score-tag">Not on the board</small>}
                {p.busts > 0 && game.rules.threeBustPenalty > 0 && <small className="score-tag">Busts in a row: {p.busts}</small>}
              </span>
              <span className={`score-value ${p.score === top && top > 0 ? 'lead' : ''}`}>{fmt(p.score)}</span>
              <span className="score-bar" aria-hidden="true">
                <span style={{ width: `${pct}%` }} />
              </span>
              <span className="sr-only">
                {p.kind === 'bot' ? `computer, ${p.level}` : 'person'}
                {now ? ', playing now' : ''}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
