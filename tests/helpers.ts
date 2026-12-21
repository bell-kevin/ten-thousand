import { createGame } from '../src/engine/rules.ts';
import type { BotLevel, Face, Game, PlayerSetup, Rng, Rules } from '../src/engine/types.ts';
import { DEFAULT_RULES } from '../src/engine/types.ts';

export const human = (name: string): PlayerSetup => ({ name, kind: 'human', level: 'normal' });
export const bot = (level: BotLevel, name: string = level): PlayerSetup => ({ name, kind: 'bot', level });

export function game(count = 2, rules: Partial<Rules> = {}): Game {
  return createGame(
    Array.from({ length: count }, (_, i) => human(`P${i + 1}`)),
    { ...DEFAULT_RULES, ...rules },
  );
}

/** An rng that makes the dice show exactly these faces, in order, then repeats them. */
export function dice(...faces: number[]): Rng {
  let i = 0;
  return () => {
    const f = faces[i++ % faces.length];
    return (f - 1) / 6 + 0.01;
  };
}

/** Seeded random numbers (mulberry32), so bot games are repeatable. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sets the dice to these faces (first ones set aside if `kept` says so) in the choosing phase. */
export function withDice(g: Game, faces: number[], kept = 0, turnTotal = 0): Game {
  return {
    ...g,
    phase: 'choosing',
    rolls: 1,
    turnTotal,
    dice: faces.map((f, i) => ({ face: f as Face, kept: i < kept })),
  };
}
