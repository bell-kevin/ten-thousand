import { hasScore, scoreDice } from './scoring.ts';
import type { Die, Face, Game, PlayerSetup, Rng, Rules } from './types.ts';
import { DEFAULT_RULES } from './types.ts';

export const DICE = 6;

const freshDice = (): Die[] => Array.from({ length: DICE }, (_, i) => ({ face: ((i % 6) + 1) as Face, kept: false }));

export const rollFace = (rng: Rng): Face => (Math.min(5, Math.floor(rng() * 6)) + 1) as Face;

export function createGame(players: PlayerSetup[], rules: Rules = DEFAULT_RULES): Game {
  if (players.length < 1 || players.length > 6) throw new Error('A game needs 1 to 6 players');
  return {
    rules: { ...rules },
    players: players.map((p) => ({ ...p, score: 0, onBoard: rules.entryMinimum <= 0, busts: 0, bestTurn: 0 })),
    current: 0,
    dice: freshDice(),
    turnTotal: 0,
    rolls: 0,
    phase: 'ready',
    finalRound: null,
    turn: 1,
    winners: [],
    last: { type: 'start' },
  };
}

const clone = (g: Game): Game => ({
  ...g,
  players: g.players.map((p) => ({ ...p })),
  dice: g.dice.map((d) => ({ ...d })),
  winners: [...g.winners],
});

/** Positions of the dice that were just rolled (not set aside). */
export const freeIndices = (g: Game): number[] => g.dice.flatMap((d, i) => (d.kept ? [] : [i]));

/** The faces of the dice that were just rolled. */
export const rolledFaces = (g: Game): Face[] => g.dice.filter((d) => !d.kept).map((d) => d.face);

/** How many dice the next roll will use (all six again after hot dice). */
export function diceToRoll(g: Game, keeping: number = 0): number {
  const left = freeIndices(g).length - keeping;
  return left <= 0 ? DICE : left;
}

/** Score for setting aside these dice (positions 0 to 5) from the current roll, or null if that isn't allowed. */
export function selectionScore(g: Game, indices: readonly number[]) {
  if (g.phase !== 'choosing' || indices.length === 0) return null;
  if (new Set(indices).size !== indices.length) return null;
  if (indices.some((i) => i < 0 || i >= DICE || g.dice[i].kept)) return null;
  return scoreDice(
    indices.map((i) => g.dice[i].face),
    g.rules.table,
  );
}

/** Whether the current player may bank with these extra points added to the turn. */
export function canBankWith(g: Game, points: number): boolean {
  const p = g.players[g.current];
  return p.onBoard || g.turnTotal + points >= g.rules.entryMinimum;
}

/** Rolls the dice that aren't set aside: all six at the start of a turn or after hot dice. */
export function roll(g: Game, rng: Rng): Game {
  if (g.phase !== 'ready') throw new Error(`Can't roll now (${g.phase})`);
  const s = clone(g);
  const hot = s.dice.every((d) => d.kept) && s.rolls > 0;
  if (s.dice.every((d) => d.kept)) s.dice.forEach((d) => (d.kept = false));
  for (const d of s.dice) if (!d.kept) d.face = rollFace(rng);
  s.rolls++;
  const faces = rolledFaces(s);
  if (hasScore(faces, s.rules.table)) {
    s.phase = 'choosing';
    s.last = { type: 'roll', player: s.current, dice: faces.length, hot };
    return s;
  }
  // Bust: the turn's points are lost.
  const p = s.players[s.current];
  const lost = s.turnTotal;
  p.busts++;
  let penalty = 0;
  if (s.rules.threeBustPenalty > 0 && p.busts >= 3) {
    penalty = Math.min(p.score, s.rules.threeBustPenalty);
    p.score -= penalty;
    p.busts = 0;
  }
  s.turnTotal = 0;
  s.phase = 'bust';
  s.last = { type: 'bust', player: s.current, lost, penalty };
  return s;
}

function setAside(s: Game, indices: readonly number[]): number {
  const score = selectionScore(s, indices);
  if (!score) throw new Error('Those dice do not score');
  indices.forEach((i) => (s.dice[i].kept = true));
  s.turnTotal += score.points;
  return score.points;
}

/** Sets the chosen dice aside, ready to roll the rest (or all six after hot dice). */
export function keep(g: Game, indices: readonly number[]): Game {
  const s = clone(g);
  const points = setAside(s, indices);
  s.last = { type: 'keep', player: s.current, points, total: s.turnTotal };
  s.phase = 'ready';
  return s;
}

/** Sets the chosen dice aside and rolls the rest (or all six after hot dice). */
export function keepAndRoll(g: Game, indices: readonly number[], rng: Rng): Game {
  return roll(keep(g, indices), rng);
}

/** Sets the chosen dice aside and adds the turn's points to the player's score. */
export function bank(g: Game, indices: readonly number[]): Game {
  const s = clone(g);
  const before = selectionScore(s, indices);
  if (!before) throw new Error('Those dice do not score');
  if (!canBankWith(s, before.points)) throw new Error(`You need ${s.rules.entryMinimum} in one turn to get on the board`);
  setAside(s, indices);
  const p = s.players[s.current];
  const points = s.turnTotal;
  p.score += points;
  p.onBoard = true;
  p.busts = 0;
  p.bestTurn = Math.max(p.bestTurn, points);
  const reachedTarget = s.finalRound === null && p.score >= s.rules.target;
  if (reachedTarget) s.finalRound = s.current;
  s.last = { type: 'bank', player: s.current, points, score: p.score, reachedTarget };
  return passTurn(s);
}

/** After a bust, hands the dice to the next player. */
export function nextTurn(g: Game): Game {
  if (g.phase !== 'bust') throw new Error(`Can't pass the turn now (${g.phase})`);
  return passTurn(clone(g));
}

/** The next player, or null if this turn completes the final round. */
export function nextPlayer(s: Game): number | null {
  const next = (s.current + 1) % s.players.length;
  return s.phase === 'over' || next === s.finalRound ? null : next;
}

function passTurn(s: Game): Game {
  const next = nextPlayer(s);
  if (next === null) return finish(s);
  s.current = next;
  s.dice = s.dice.map((d) => ({ face: d.face, kept: false }));
  s.turnTotal = 0;
  s.rolls = 0;
  s.phase = 'ready';
  s.turn++;
  // Keep the bank or bust event if it just happened, so the message line can show it.
  return s;
}

function finish(s: Game): Game {
  const best = Math.max(...s.players.map((p) => p.score));
  s.winners = s.players.flatMap((p, i) => (p.score === best ? [i] : []));
  s.phase = 'over';
  s.turnTotal = 0;
  s.last = { type: 'over', winners: s.winners };
  return s;
}

/** True during the last round, for players who still get their final turn. */
export const isFinalRound = (g: Game): boolean => g.finalRound !== null && g.phase !== 'over';

/** Highest score among everyone but this player. */
export const bestOther = (g: Game, index: number): number =>
  Math.max(0, ...g.players.filter((_, i) => i !== index).map((p) => p.score));
