import { Crown, Play, Settings2 } from 'lucide-react';
import type { Game } from '../engine/types.ts';
import { fmt, SEAT_COLORS } from '../lib/format.ts';
import { Dialog } from './Dialog.tsx';

interface Props {
  game: Game;
  open: boolean;
  onClose: () => void;
  onAgain: () => void;
  onNew: () => void;
}

export function GameOver({ game, open, onClose, onAgain, onNew }: Props) {
  const order = game.players.map((p, i) => ({ p, i })).sort((a, b) => b.p.score - a.p.score);
  const winners = game.winners.map((i) => game.players[i].name);
  const title = winners.length > 1 ? `A tie: ${winners.join(' and ')}` : `${winners[0]} wins!`;
  // Equal scores share a place.
  const places = order.map(({ p }) => order.findIndex((o) => o.p.score === p.score) + 1);
  return (
    <Dialog
      title={title}
      open={open}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onNew}>
            <Settings2 size={18} aria-hidden="true" /> New setup
          </button>
          <button className="btn btn-primary" onClick={onAgain} autoFocus>
            <Play size={18} aria-hidden="true" /> Play again
          </button>
        </>
      }
    >
      <ol className="podium">
        {order.map(({ p, i }, n) => {
          const place = places[n];
          return (
            <li key={i} style={{ ['--pc' as string]: SEAT_COLORS[i % SEAT_COLORS.length] }}>
              <span className="podium-place">
                {place === 1 && <Crown size={16} aria-hidden="true" />}
                {place}
              </span>
              <span className="podium-name">
                {p.name}
                <small>Best turn {fmt(p.bestTurn)}</small>
              </span>
              <strong>{fmt(p.score)}</strong>
            </li>
          );
        })}
      </ol>
    </Dialog>
  );
}
