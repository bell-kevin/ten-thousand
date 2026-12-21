import { bestOther, canBankWith, DICE, freeIndices, isFinalRound } from './rules.ts';
import { keepOptions } from './scoring.ts';
import type { BotLevel, Game, Rng, ScoringTable } from './types.ts';

export interface BotChoice {
  /** Positions (0 to 5) of the dice to set aside. */
  keep: number[];
  /** Bank after setting them aside; otherwise roll on. */
  bank: boolean;
}

interface Option {
  keep: number[];
  points: number;
  /** Turn total once these dice are set aside. */
  total: number;
  /** Dice the next roll would use (6 after hot dice). */
  next: number;
  canBank: boolean;
}

function options(g: Game): Option[] {
  const free = freeIndices(g);
  const faces = free.map((i) => g.dice[i].face);
  return keepOptions(faces, g.rules.table).map((o) => {
    const keep = o.indices.map((i) => free[i]);
    const left = free.length - keep.length;
    return {
      keep,
      points: o.points,
      total: g.turnTotal + o.points,
      next: left === 0 ? DICE : left,
      canBank: canBankWith(g, o.points),
    };
  });
}

/* ---------- Expected value of a turn (the hard bot) ---------- */

/** Every distinct roll of n dice with its chance, and the scoring choices it offers. */
interface RollOutcome {
  p: number;
  keeps: { points: number; used: number }[];
}

const outcomeCache = new Map<string, RollOutcome[]>();

function factorial(n: number): number {
  return n <= 1 ? 1 : n * factorial(n - 1);
}

function outcomes(n: number, table: ScoringTable): RollOutcome[] {
  const key = `${table}:${n}`;
  const hit = outcomeCache.get(key);
  if (hit) return hit;
  const out: RollOutcome[] = [];
  const faces: number[] = [];
  const walk = (from: number) => {
    if (faces.length === n) {
      const counts = [0, 0, 0, 0, 0, 0, 0];
      faces.forEach((f) => counts[f]++);
      let ways = factorial(n);
      for (const c of counts) ways /= factorial(c);
      const keeps = keepOptions(faces, table).map((o) => ({ points: o.points, used: o.faces.length }));
      // Only the best score for each number of dice used matters.
      const byUsed = new Map<number, number>();
      for (const k of keeps) byUsed.set(k.used, Math.max(byUsed.get(k.used) ?? 0, k.points));
      out.push({ p: ways / 6 ** n, keeps: [...byUsed].map(([used, points]) => ({ used, points })) });
      return;
    }
    for (let f = from; f <= 6; f++) {
      faces.push(f);
      walk(f);
      faces.pop();
    }
  };
  walk(1);
  outcomeCache.set(key, out);
  return out;
}

/** Turn totals above this are banked without further thought. */
const CAP = 8000;
const STEP = 50;

/**
 * For a turn that must reach `minimum` before it can bank, the expected final
 * turn score of rolling n dice with `total` already set aside, playing on in
 * the way that makes that expectation largest.
 */
class TurnValues {
  private roll: Float64Array[] = [];
  private readonly minimum: number;
  private readonly table: ScoringTable;

  constructor(table: ScoringTable, minimum: number) {
    this.table = table;
    this.minimum = minimum;
    const levels = CAP / STEP + 1;
    for (let n = 0; n <= DICE; n++) this.roll.push(new Float64Array(levels));
    // Totals only grow within a turn, so fill from the cap downwards.
    for (let level = levels - 1; level >= 0; level--) {
      for (let n = 1; n <= DICE; n++) this.roll[n][level] = this.computeRoll(n, level * STEP);
    }
  }

  private bankValue(total: number): number {
    return total >= this.minimum ? total : -Infinity;
  }

  /** Value of having `total` set aside with n dice to roll next, choosing the better of banking and rolling. */
  stand(n: number, total: number): number {
    if (total >= CAP) return Math.max(this.bankValue(total), 0);
    return Math.max(this.bankValue(total), this.rollValue(n, total));
  }

  rollValue(n: number, total: number): number {
    if (total >= CAP) return total;
    return this.roll[n][Math.round(total / STEP)];
  }

  private computeRoll(n: number, total: number): number {
    let value = 0;
    for (const o of outcomes(n, this.table)) {
      let best = 0; // a bust scores nothing
      for (const k of o.keeps) {
        const left = n - k.used;
        best = Math.max(best, this.stand(left === 0 ? DICE : left, total + k.points));
      }
      value += o.p * best;
    }
    return value;
  }
}

const valueCache = new Map<string, TurnValues>();

export function turnValues(table: ScoringTable, minimum: number): TurnValues {
  const key = `${table}:${minimum}`;
  let v = valueCache.get(key);
  if (!v) {
    v = new TurnValues(table, minimum);
    valueCache.set(key, v);
  }
  return v;
}

/* ---------- Choosing ---------- */

/** Rough single-turn bank points by dice left, for the normal bot. */
const NORMAL_BANK_AT: Record<number, number> = { 1: 300, 2: 300, 3: 400, 4: 1000, 5: 2000, 6: 3500 };
/** What the normal bot thinks a die left to roll is worth when choosing what to keep. */
const DIE_WORTH: Record<number, number> = { 1: 0, 2: 50, 3: 100, 4: 200, 5: 300, 6: 500 };

/** What a computer player does with the dice in front of it. Only call it in the `choosing` phase. */
export function chooseBotAction(g: Game, level: BotLevel, rng: Rng = Math.random): BotChoice {
  const opts = options(g);
  if (opts.length === 0) throw new Error('No scoring dice to choose from');
  const me = g.players[g.current];
  const best = (score: (o: Option) => number) => opts.reduce((a, b) => (score(b) > score(a) ? b : a));

  // Last turn of the game: keep rolling until in front, then bank.
  if (isFinalRound(g) && g.finalRound !== g.current) {
    const need = bestOther(g, g.current) - me.score + 1;
    const winning = opts.filter((o) => o.canBank && o.total >= need);
    if (winning.length > 0) return { keep: best((o) => o.points).keep, bank: true };
    return { keep: best((o) => o.next * 10000 + o.points).keep, bank: false };
  }

  // Banking would reach the target: take it.
  const finishing = opts.filter((o) => o.canBank && me.score + o.total >= g.rules.target);
  if (finishing.length > 0 && level !== 'easy') return { keep: best((o) => o.points).keep, bank: true };

  if (level === 'easy') {
    // Keeps every scoring die and banks at a modest, slightly random total.
    const all = best((o) => o.points * 10 + o.keep.length);
    const stopAt = 250 + Math.floor(rng() * 8) * 50;
    const bankNow = all.canBank && (all.total >= stopAt || (all.next <= 2 && all.next !== DICE && all.total >= 150));
    return { keep: all.keep, bank: bankNow };
  }

  if (level === 'normal') {
    // Sensible bank points, but it doesn't always think about which dice to leave.
    const jitter = (Math.floor(rng() * 5) - 2) * 50;
    const banking = opts.filter((o) => o.canBank && o.total >= NORMAL_BANK_AT[o.next] + jitter);
    if (banking.length > 0) return { keep: best((o) => o.points).keep, bank: true };
    const careful = rng() < 0.5;
    return { keep: best((o) => (careful ? o.points + DIE_WORTH[o.next] : o.points * 10 + o.keep.length)).keep, bank: false };
  }

  // Hard: the choice with the best expected turn score, adjusted for the game.
  const minimum = me.onBoard ? 0 : g.rules.entryMinimum;
  const values = turnValues(g.rules.table, minimum);
  const leader = bestOther(g, g.current);
  // Far behind someone close to winning: bank only big turns.
  const desperate = leader >= g.rules.target * 0.8 && me.score + 2000 < leader;
  let choice: BotChoice | null = null;
  let bestValue = -Infinity;
  for (const o of opts) {
    const rollOn = values.rollValue(o.next, o.total);
    const bankValue = o.canBank ? (desperate ? o.total * 0.6 : o.total) : -Infinity;
    const v = Math.max(rollOn, o.canBank ? o.total : -Infinity);
    const bankIt = bankValue >= rollOn;
    if (v > bestValue) {
      bestValue = v;
      choice = { keep: o.keep, bank: bankIt };
    }
  }
  return choice!;
}
