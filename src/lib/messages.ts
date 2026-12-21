import type { Game } from '../engine/types.ts';
import { fmt } from './format.ts';

export interface Message {
  text: string;
  tone: 'info' | 'good' | 'bad' | 'hot';
}

/** The default single human seat is labelled "You". Other seats use names. */
export function turnLabel(name: string): string {
  return name === 'You' ? 'Your turn' : `${name}${name.endsWith('s') ? '’' : '’s'} turn`;
}

export function resultText(winners: string[]): string {
  if (winners.length > 1) return `A tie between ${winners.map((name) => name === 'You' ? 'you' : name).join(' and ')}!`;
  return winners[0] === 'You' ? 'You win!' : `${winners[0]} wins!`;
}

/** Bank and bust messages refer to the player who acted, even after the turn passes. */
export function describe(g: Game): Message | null {
  const e = g.last;
  switch (e.type) {
    case 'start': {
      const first = g.players[g.current].name;
      return { text: `${first} ${first === 'You' ? 'go' : 'goes'} first. Play to ${fmt(g.rules.target)}.`, tone: 'info' };
    }
    case 'bust': {
      const name = g.players[e.player].name;
      const lost = e.lost > 0
        ? `${name} ${name === 'You' ? 'lose' : 'loses'} ${fmt(e.lost)}.`
        : `${turnLabel(name)} ends without scoring.`;
      const penalty = e.penalty > 0 ? ` Three busts in a row cost ${fmt(e.penalty)} points.` : '';
      return { text: `Bust! ${lost}${penalty}`, tone: 'bad' };
    }
    case 'bank': {
      const name = g.players[e.player].name;
      const bank = `${name} ${name === 'You' ? 'bank' : 'banks'} ${fmt(e.points)}`;
      if (e.reachedTarget) {
        return { text: `${bank} for a total of ${fmt(e.score)}! Everyone else gets one last turn to beat it.`, tone: 'good' };
      }
      return { text: `${bank}.`, tone: 'good' };
    }
    case 'roll':
      if (e.hot) return { text: 'Hot dice! Every die scored, so all six are back.', tone: 'hot' };
      return null;
    case 'over':
      return { text: resultText(e.winners.map((i) => g.players[i].name)), tone: 'good' };
    default:
      return null;
  }
}
