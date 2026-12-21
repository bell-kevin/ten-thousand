import { DICE, rolledFaces } from '../engine/rules.ts';
import { hasScore } from '../engine/scoring.ts';
import type { Game, PlayerSetup, Rules } from '../engine/types.ts';
import type { Setup } from '../hooks/useGame.ts';

export function validSeats(seats: PlayerSetup[]): boolean {
  return Array.isArray(seats) && seats.length >= 2 && seats.length <= 6 && seats.every((s) =>
    s && typeof s.name === 'string' && ['human', 'bot'].includes(s.kind) && ['easy', 'normal', 'hard'].includes(s.level));
}

export function validRules(r: Rules): boolean {
  return !!r && ['classic', 'standard'].includes(r.table) && r.target > 0
    && [r.target, r.threeBustPenalty, r.entryMinimum].every((v) => Number.isInteger(v) && v >= 0);
}

// Check the resume label, the turn that will run next and the rematch setup.
export function canResume(g: Game, setup: Setup): boolean {
  if (!g || !setup || !validSeats(g.players) || !validSeats(setup.players) ||
      !validRules(g.rules) || !validRules(setup.rules) || setup.players.length !== g.players.length) return false;
  const seated = (index: number) => Number.isInteger(index) && index >= 0 && index < g.players.length;
  if (!seated(g.current) || (g.finalRound !== null && !seated(g.finalRound)) ||
      ![g.rolls, g.turn, g.turnTotal].every(Number.isInteger) || !Array.isArray(g.winners) ||
      !g.players.every((p) => typeof p.onBoard === 'boolean' && [p.score, p.bestTurn, p.busts].every(Number.isInteger))) return false;
  if (!Array.isArray(g.dice) || g.dice.length !== DICE ||
      !g.dice.every((d) => d && Number.isInteger(d.face) && d.face >= 1 && d.face <= 6 && typeof d.kept === 'boolean')) return false;
  if (g.phase === 'choosing') return hasScore(rolledFaces(g), g.rules.table);
  return g.phase === 'ready' || g.phase === 'bust';
}
