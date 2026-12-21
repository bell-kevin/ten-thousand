import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

/** Pip positions on a 3 by 3 grid (0 to 8, left to right, top to bottom). */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six'];

export function DieFace({ face }: { face: number }) {
  return (
    <svg viewBox="0 0 60 60" className="die-face" aria-hidden="true">
      <rect x="1.5" y="1.5" width="57" height="57" rx="12" className="die-body" />
      {PIPS[face]?.map((p) => (
        <circle key={p} cx={13 + (p % 3) * 17} cy={13 + Math.floor(p / 3) * 17} r={face === 1 ? 7 : 5.6} className={`pip ${face === 1 ? 'pip-one' : ''}`} />
      ))}
    </svg>
  );
}

interface DieProps {
  face: number;
  /** Position in the row, used for the label and to stagger the tumble. */
  index: number;
  rolling?: boolean;
  selected?: boolean;
  /** Can score: glows when hints are on. */
  scoring?: boolean;
  /** Part of a bust. */
  dead?: boolean;
  /** Chosen by a computer player, shown before it acts. */
  picked?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

export function Die({ face, index, rolling, selected, scoring, dead, picked, disabled, onClick }: DieProps) {
  // While tumbling, flick through random faces.
  const [shown, setShown] = useState(face);
  useEffect(() => {
    if (!rolling) return;
    const id = window.setInterval(() => setShown(1 + Math.floor(Math.random() * 6)), 85);
    return () => window.clearInterval(id);
  }, [rolling]);

  const classes = ['die', rolling && 'tumbling', selected && 'selected', scoring && 'scoring', dead && 'dead', picked && 'picked'].filter(Boolean).join(' ');
  const style = { '--i': index } as CSSProperties;
  const label = rolling ? 'Rolling' : `Die ${index + 1}: ${WORDS[face]}${selected ? ', kept' : ''}`;
  return (
    <button
      type="button"
      className={classes}
      style={style}
      onClick={onClick}
      disabled={disabled || rolling}
      aria-pressed={onClick ? !!selected : undefined}
      aria-label={label}
    >
      <DieFace face={rolling ? shown : face} />
    </button>
  );
}
