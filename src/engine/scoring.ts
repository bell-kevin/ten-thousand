import type { ScoringTable } from './types.ts';

/** One part of a score, for showing how a set of dice adds up. */
export interface Combo {
  label: string;
  points: number;
  /** How many dice this part uses. */
  dice: number;
}

export interface Score {
  points: number;
  combos: Combo[];
}

const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const plural = (n: number, face: number) => `${WORDS[n]} ${face}${n === 1 ? '' : 's'}`;

/** Points for three of a kind with this face. */
export const tripleValue = (face: number): number => (face === 1 ? 1000 : face * 100);

/** Points for `count` (3 to 6) of a kind. */
export function ofAKindValue(face: number, count: number, table: ScoringTable): number {
  const base = tripleValue(face);
  if (count === 3) return base;
  if (table === 'classic') return base * 2 ** (count - 3);
  return count === 4 ? 1000 : count === 5 ? 2000 : 3000;
}

const singleValue = (face: number): number => (face === 1 ? 100 : face === 5 ? 50 : 0);

function countsOf(faces: readonly number[]): number[] {
  const c = [0, 0, 0, 0, 0, 0, 0];
  for (const f of faces) c[f]++;
  return c;
}

/** The six-dice patterns, which only score when all six dice are in them. */
function specials(counts: number[], table: ScoringTable): Score[] {
  const out: Score[] = [];
  const groups = counts.slice(1).filter((n) => n > 0).sort((a, b) => b - a);
  const key = groups.join('');
  if (key === '111111') out.push({ points: 1500, combos: [{ label: 'Straight', points: 1500, dice: 6 }] });
  if (key === '222') {
    const points = table === 'standard' ? 1500 : 1000;
    out.push({ points, combos: [{ label: 'Three pairs', points, dice: 6 }] });
  }
  if (key === '42') {
    // Most tables count four of a kind with a pair as three pairs.
    const points = table === 'standard' ? 1500 : 1000;
    out.push({ points, combos: [{ label: table === 'standard' ? 'Four of a kind and a pair' : 'Three pairs', points, dice: 6 }] });
  }
  if (key === '33' && table === 'standard') {
    out.push({ points: 2500, combos: [{ label: 'Two triplets', points: 2500, dice: 6 }] });
  }
  return out;
}

/**
 * The score for setting aside exactly these dice, or null if any of them
 * doesn't score. When dice can be counted more than one way, the best is used.
 */
export function scoreDice(faces: readonly number[], table: ScoringTable): Score | null {
  if (faces.length === 0) return null;
  const counts = countsOf(faces);
  let best: Score | null = null;
  const consider = (s: Score) => {
    if (!best || s.points > best.points) best = s;
  };

  if (faces.length === 6) specials(counts, table).forEach(consider);

  // Otherwise every face is scored on its own: some of a kind, and any spare 1s and 5s singly.
  const combos: Combo[] = [];
  let total = 0;
  for (let face = 1; face <= 6; face++) {
    const n = counts[face];
    if (n === 0) continue;
    let faceBest: { points: number; combos: Combo[] } | null = null;
    if (singleValue(face) > 0) {
      faceBest = { points: n * singleValue(face), combos: [{ label: plural(n, face), points: n * singleValue(face), dice: n }] };
    }
    for (let k = 3; k <= n; k++) {
      const spare = n - k;
      if (spare > 0 && singleValue(face) === 0) continue;
      const kind = ofAKindValue(face, k, table);
      const points = kind + spare * singleValue(face);
      if (!faceBest || points > faceBest.points) {
        const parts: Combo[] = [{ label: plural(k, face), points: kind, dice: k }];
        if (spare > 0) parts.push({ label: plural(spare, face), points: spare * singleValue(face), dice: spare });
        faceBest = { points, combos: parts };
      }
    }
    if (!faceBest) {
      total = -1;
      break;
    }
    total += faceBest.points;
    combos.push(...faceBest.combos);
  }
  if (total > 0) consider({ points: total, combos });
  return best;
}

export interface KeepOption {
  /** Positions in the roll that are kept. */
  indices: number[];
  faces: number[];
  points: number;
}

/**
 * Every way to set aside scoring dice from a roll, one per distinct set of
 * faces (so two 5s on different dice don't count as two options).
 */
export function keepOptions(roll: readonly number[], table: ScoringTable): KeepOption[] {
  const seen = new Set<string>();
  const out: KeepOption[] = [];
  for (let mask = 1; mask < 1 << roll.length; mask++) {
    const indices: number[] = [];
    for (let i = 0; i < roll.length; i++) if (mask & (1 << i)) indices.push(i);
    const faces = indices.map((i) => roll[i]);
    const key = [...faces].sort().join('');
    if (seen.has(key)) continue;
    seen.add(key);
    const s = scoreDice(faces, table);
    if (s) out.push({ indices, faces, points: s.points });
  }
  return out;
}

/** True when at least one die in the roll scores (otherwise it's a bust). */
export function hasScore(roll: readonly number[], table: ScoringTable): boolean {
  const counts = countsOf(roll);
  if (counts[1] > 0 || counts[5] > 0) return true;
  if (counts.some((n) => n >= 3)) return true;
  return roll.length === 6 && specials(counts, table).length > 0;
}

/** Positions in the roll that can be part of some score, for hints. */
export function scoringPositions(roll: readonly number[], table: ScoringTable): Set<number> {
  const out = new Set<number>();
  for (const o of keepOptions(roll, table)) o.indices.forEach((i) => out.add(i));
  // keepOptions keeps one option per set of faces, so mark matching faces too.
  const faces = new Set([...out].map((i) => roll[i]));
  roll.forEach((f, i) => {
    if (faces.has(f) && (f === 1 || f === 5)) out.add(i);
  });
  return out;
}

/** The rows of the scoring table, for the help sheet. */
export function scoringTable(table: ScoringTable): { label: string; points: string }[] {
  const rows = [
    { label: 'Each 1', points: '100' },
    { label: 'Each 5', points: '50' },
    { label: 'Three 1s', points: '1,000' },
    { label: 'Three 2s, 3s, 4s, 5s or 6s', points: '100 × the number' },
  ];
  if (table === 'standard') {
    rows.push(
      { label: 'Four of a kind', points: '1,000' },
      { label: 'Five of a kind', points: '2,000' },
      { label: 'Six of a kind', points: '3,000' },
      { label: 'Straight (1 to 6)', points: '1,500' },
      { label: 'Three pairs', points: '1,500' },
      { label: 'Four of a kind and a pair', points: '1,500' },
      { label: 'Two triplets', points: '2,500' },
    );
  } else {
    rows.push(
      { label: 'Four of a kind', points: 'Double three of a kind' },
      { label: 'Five of a kind', points: '4 × three of a kind' },
      { label: 'Six of a kind', points: '8 × three of a kind' },
      { label: 'Straight (1 to 6)', points: '1,500' },
      { label: 'Three pairs (four of a kind and a pair counts)', points: '1,000' },
    );
  }
  return rows;
}
