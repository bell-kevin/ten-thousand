/** The faces of one six-sided die. */
export type Face = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Which scoring table to use.
 *
 * - `standard`: the table most printed and online versions use today. Four,
 *   five and six of a kind score 1,000, 2,000 and 3,000; three pairs and a
 *   straight score 1,500; two triplets 2,500; four of a kind with a pair 1,500.
 * - `classic`: the older table. Each die past three of a kind doubles the
 *   triple's score; three pairs score 1,000 and a straight 1,500.
 */
export type ScoringTable = 'standard' | 'classic';

export interface Rules {
  /** First to bank this many points ends the game, after one last turn for everyone else. */
  target: number;
  /** Points a player has to bank in a single turn before their first score counts. 0 turns it off. */
  entryMinimum: number;
  table: ScoringTable;
  /** Points lost for three busts in a row. 0 turns it off. */
  threeBustPenalty: number;
}

export const DEFAULT_RULES: Rules = {
  target: 10000,
  entryMinimum: 0,
  table: 'standard',
  threeBustPenalty: 0,
};

export const TARGETS = [2500, 5000, 10000] as const;
export const ENTRY_MINIMUMS = [0, 350, 500, 1000] as const;
export const BUST_PENALTIES = [0, 500, 1000] as const;

export type BotLevel = 'easy' | 'normal' | 'hard';

export interface PlayerSetup {
  name: string;
  kind: 'human' | 'bot';
  level: BotLevel;
  /** In an online game, the token of the phone this person plays from. Absent for people at the host's phone. */
  remote?: string;
}

export interface Player extends PlayerSetup {
  score: number;
  /** Has banked a first score (only matters when there is an entry minimum). */
  onBoard: boolean;
  /** Busts in a row, for the three-bust penalty. */
  busts: number;
  /** Most points banked in one turn, for the end-of-game summary. */
  bestTurn: number;
}

export interface Die {
  face: Face;
  /** Set aside earlier this turn, so it is no longer rolled. */
  kept: boolean;
}

/**
 * - `ready`: the current player has to roll (start of a turn).
 * - `choosing`: the dice have landed with something to score; pick dice to keep, then roll on or bank.
 * - `bust`: nothing on the dice scored; the turn total is lost and the turn passes on `nextTurn`.
 * - `over`: the game has ended.
 */
export type Phase = 'ready' | 'choosing' | 'bust' | 'over';

/** What just happened, for the message line and sounds. */
export type GameEvent =
  | { type: 'start' }
  | { type: 'roll'; player: number; dice: number; hot: boolean }
  | { type: 'keep'; player: number; points: number; total: number }
  | { type: 'bank'; player: number; points: number; score: number; reachedTarget: boolean }
  | { type: 'bust'; player: number; lost: number; penalty: number }
  | { type: 'turn'; player: number; finalRound: boolean }
  | { type: 'over'; winners: number[] };

export interface Game {
  rules: Rules;
  players: Player[];
  current: number;
  /** Always six dice. Kept dice sit aside; the rest are the latest roll. */
  dice: Die[];
  /** Points set aside so far this turn (lost on a bust). */
  turnTotal: number;
  /** Rolls made this turn. */
  rolls: number;
  phase: Phase;
  /** Set once someone banks to the target: the index of that player. Everyone else then has one last turn. */
  finalRound: number | null;
  /** Counts turns started, from 1. */
  turn: number;
  winners: number[];
  last: GameEvent;
}

/** Random numbers in [0, 1). Tests pass a seeded one; the browser uses crypto. */
export type Rng = () => number;
