/**
 * Helpers shared by a game run on this device and a game watched from
 * another phone: the hint under the dice and the "pick every scoring die" choice.
 */
import { DICE } from '../engine/rules.ts';
import type { Score } from '../engine/scoring.ts';
import { keepOptions } from '../engine/scoring.ts';
import type { Game } from '../engine/types.ts';
import { diceWord, fmt } from './format.ts';
import type { Message } from './messages.ts';

/** The hint for a player picking dice, or null when nobody is picking. */
export function selectionHint(game: Game, selection: number[], score: Score | null, bankable: boolean): Message | null {
  if (game.phase !== 'choosing') return null;
  if (selection.length === 0) return { text: 'Tap the dice you want to keep. At least one has to score.', tone: 'info' };
  if (!score) return { text: 'One or more of those dice don’t score on their own.', tone: 'bad' };
  const left = game.dice.filter((d) => !d.kept).length - selection.length;
  const roll = left === 0 ? 'all six dice again (hot dice)' : diceWord(left);
  if (!bankable) {
    return { text: `Worth ${fmt(score.points)}. You need ${fmt(game.rules.entryMinimum)} in one turn to get on the board, so roll ${roll}.`, tone: 'info' };
  }
  return { text: `Worth ${fmt(score.points)}. Roll ${roll}, or bank ${fmt(game.turnTotal + score.points)}.`, tone: 'info' };
}

/** Every scoring die in the roll (the most points it can make), as dice positions. */
export function bestSelection(game: Game): number[] {
  if (game.phase !== 'choosing') return [];
  const free = game.dice.flatMap((d, i) => (d.kept ? [] : [i]));
  const opts = keepOptions(
    free.map((i) => game.dice[i].face),
    game.rules.table,
  );
  if (opts.length === 0) return [];
  const best = opts.reduce((a, b) => (b.points > a.points || (b.points === a.points && b.indices.length > a.indices.length) ? b : a));
  return best.indices.map((i) => free[i]);
}

/** Dice positions from untrusted input: whole numbers 0 to 5, each once. */
export function cleanIndices(value: unknown): number[] {
  if (!Array.isArray(value) || value.length > 12) return [];
  const out: number[] = [];
  for (const v of value) if (Number.isInteger(v) && v >= 0 && v < DICE && !out.includes(v)) out.push(v);
  return out;
}
