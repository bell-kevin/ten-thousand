import type { Rules } from '../engine/types.ts';
import { BUST_PENALTIES, ENTRY_MINIMUMS, TARGETS } from '../engine/types.ts';
import { fmt } from '../lib/format.ts';

interface Props {
  rules: Rules;
  onChange: (rules: Rules) => void;
}

/** The house-rule choices, shared by the setup screen and the online waiting room. */
export function RuleFields({ rules, onChange }: Props) {
  const setRule = <K extends keyof Rules>(key: K, value: Rules[K]) => onChange({ ...rules, [key]: value });
  return (
    <>
      <div className="field">
        <span className="field-label">Play to</span>
        <div className="segmented" role="radiogroup" aria-label="Play to">
          {TARGETS.map((t) => (
            <button key={t} role="radio" aria-checked={rules.target === t} className={rules.target === t ? 'on' : ''} onClick={() => setRule('target', t)}>
              {fmt(t)}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label">Scoring table</span>
        <div className="segmented" role="radiogroup" aria-label="Scoring table">
          {(['standard', 'classic'] as const).map((t) => (
            <button key={t} role="radio" aria-checked={rules.table === t} className={rules.table === t ? 'on' : ''} onClick={() => setRule('table', t)}>
              {t === 'standard' ? 'Standard' : 'Classic'}
            </button>
          ))}
        </div>
        <small className="muted">
          {rules.table === 'standard'
            ? 'Four, five and six of a kind score 1,000, 2,000 and 3,000. Three pairs and a straight score 1,500.'
            : 'Each die past three of a kind doubles its score. Three pairs score 1,000 and a straight 1,500.'}
        </small>
      </div>
      <label className="field field-inline">
        <span className="field-label">To get on the board</span>
        <select value={rules.entryMinimum} onChange={(e) => setRule('entryMinimum', Number(e.target.value))}>
          {ENTRY_MINIMUMS.map((m) => (
            <option key={m} value={m}>
              {m === 0 ? 'Any score' : `${fmt(m)} in one turn`}
            </option>
          ))}
        </select>
      </label>
      <label className="field field-inline">
        <span className="field-label">Three busts in a row</span>
        <select value={rules.threeBustPenalty} onChange={(e) => setRule('threeBustPenalty', Number(e.target.value))}>
          {BUST_PENALTIES.map((m) => (
            <option key={m} value={m}>
              {m === 0 ? 'No penalty' : `Lose ${fmt(m)}`}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
