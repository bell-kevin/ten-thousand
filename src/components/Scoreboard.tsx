import { Bot, Crown, User } from 'lucide-react';
import type { Game } from '../engine/types.ts';
import { fmt, SEAT_COLORS } from '../lib/format.ts';

export function Scoreboard({ game }: { game: Game }) {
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
                <span className="score-name-text">{p.name}</span>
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
