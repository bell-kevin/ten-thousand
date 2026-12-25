import { useState } from 'react';
import { Activity, Bot, LogIn, Play, Plus, RotateCcw, Trash2, User, Users, Wifi } from 'lucide-react';
import type { BotLevel, PlayerSetup, Rules } from '../engine/types.ts';
import { DEFAULT_RULES } from '../engine/types.ts';
import type { Setup } from '../hooks/useGame.ts';
import { SEAT_COLORS } from '../lib/format.ts';
import { validSeats, validRules } from '../lib/validateSave.ts';
import { load, save } from '../lib/storage.ts';
import { ConnectionCheck } from './ConnectionCheck.tsx';
import { DieFace } from './Die.tsx';
import { RuleFields } from './RuleFields.tsx';

const KEY = 'ten-thousand:setup';

interface Seat {
  kind: 'human' | 'bot';
  name: string;
  level: BotLevel;
}

const BOT_NAMES = ['Ada', 'Bo', 'Cass', 'Dex', 'Eve', 'Finn'];
const you = (): Seat => ({ kind: 'human', name: '', level: 'normal' });
const comp = (level: BotLevel = 'normal'): Seat => ({ kind: 'bot', name: '', level });
const person = (): Seat => ({ kind: 'human', name: '', level: 'normal' });

const PRESETS: { id: string; label: string; icon: typeof User; seats: () => Seat[] }[] = [
  { id: 'vs1', label: 'You vs 1 computer', icon: Bot, seats: () => [you(), comp()] },
  { id: 'vs3', label: 'You vs 3 computers', icon: Bot, seats: () => [you(), comp('easy'), comp(), comp('hard')] },
  { id: 'pass2', label: 'Pass and play, 2', icon: Users, seats: () => [person(), person()] },
  { id: 'pass4', label: 'Pass and play, 4', icon: Users, seats: () => [person(), person(), person(), person()] },
];

interface Stored {
  seats: Seat[];
  rules: Rules;
}

const DEFAULTS: Stored = { seats: PRESETS[0].seats(), rules: DEFAULT_RULES };

/** The default name for a seat that was left blank. */
function seatName(seats: Seat[], i: number): string {
  const s = seats[i];
  if (s.name.trim()) return s.name.trim();
  if (s.kind === 'bot') {
    const n = seats.slice(0, i).filter((x) => x.kind === 'bot').length;
    return BOT_NAMES[n % BOT_NAMES.length];
  }
  const humans = seats.filter((x) => x.kind === 'human').length;
  const n = seats.slice(0, i + 1).filter((x) => x.kind === 'human').length;
  return humans === 1 ? 'You' : `Player ${n}`;
}

interface Props {
  onStart: (setup: Setup) => void;
  onResume?: () => void;
  resumeLabel?: string;
  /** Pick back up a room this phone was hosting when its page closed. */
  onResumeOnline?: () => void;
  resumeOnlineLabel?: string;
  /** Opens a room for friends on their own phones. */
  onHost: () => void;
  /** Joins a friend's room with a code. */
  onJoin: () => void;
}

export function SetupScreen({ onStart, onResume, resumeLabel, onResumeOnline, resumeOnlineLabel, onHost, onJoin }: Props) {
  const [checking, setChecking] = useState(false);
  const [state, setState] = useState<Stored>(() => {
    const saved = load<Stored>(KEY, DEFAULTS);
    const seats = validSeats(saved.seats) ? saved.seats : DEFAULTS.seats;
    const rules = { ...DEFAULT_RULES, ...saved.rules };
    return { seats, rules: validRules(rules) ? rules : DEFAULT_RULES };
  });
  const update = (next: Stored) => {
    setState(next);
    save(KEY, next);
  };
  const setSeat = (i: number, patch: Partial<Seat>) => update({ ...state, seats: state.seats.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  const start = () => {
    const players: PlayerSetup[] = state.seats.map((s, i) => ({ kind: s.kind, level: s.level, name: seatName(state.seats, i) }));
    save(KEY, state);
    onStart({ players, rules: state.rules });
  };

  const { seats, rules } = state;
  return (
    <div className="setup">
      <div className="setup-hero">
        <Logo size={64} />
        <h1>Ten Thousand</h1>
        <p>The classic push-your-luck dice game. Keep scoring dice, roll the rest, and bank before you bust.</p>
      </div>

      {onResumeOnline && (
        <button className="btn btn-primary btn-big" onClick={onResumeOnline}>
          <RotateCcw size={20} aria-hidden="true" /> {resumeOnlineLabel ?? 'Resume online game'}
        </button>
      )}

      {onResume && (
        <button className="btn btn-primary btn-big" onClick={onResume}>
          <RotateCcw size={20} aria-hidden="true" /> {resumeLabel ?? 'Resume game'}
        </button>
      )}

      <section className="card online-card">
        <h2>Play online</h2>
        <p className="muted small">Each person plays on their own phone. One hosts and shares a code; the others join with it. Free, no accounts.</p>
        <div className="presets">
          <button className="preset" onClick={onHost}>
            <Wifi size={18} aria-hidden="true" /> <span>Host a game</span>
          </button>
          <button className="preset" onClick={onJoin}>
            <LogIn size={18} aria-hidden="true" /> <span>Join with a code</span>
          </button>
        </div>
        <button className="btn btn-ghost check-open" onClick={() => setChecking(true)}>
          <Activity size={18} aria-hidden="true" /> Check this phone’s connection
        </button>
        <ConnectionCheck open={checking} onClose={() => setChecking(false)} />
      </section>

      <section className="card">
        <h2>Quick start</h2>
        <div className="presets">
          {PRESETS.map((p) => {
            const Icon = p.icon;
            return (
              <button key={p.id} className="preset" onClick={() => update({ ...state, seats: p.seats() })}>
                <Icon size={18} aria-hidden="true" /> <span>{p.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h2>Players</h2>
        <ol className="seats">
          {seats.map((s, i) => (
            <li key={i} className="seat" style={{ ['--pc' as string]: SEAT_COLORS[i] }}>
              <div className="seat-top">
                <span className="seat-num" aria-hidden="true">
                  {i + 1}
                </span>
                <div className="segmented seat-kind" role="radiogroup" aria-label={`Player ${i + 1} is`}>
                  {(['human', 'bot'] as const).map((k) => (
                    <button key={k} role="radio" aria-checked={s.kind === k} className={s.kind === k ? 'on' : ''} onClick={() => setSeat(i, { kind: k })}>
                      {k === 'human' ? <User size={15} aria-hidden="true" /> : <Bot size={15} aria-hidden="true" />}
                      <span>{k === 'human' ? 'Person' : 'Computer'}</span>
                    </button>
                  ))}
                </div>
                {seats.length > 2 && (
                  <button className="icon-btn seat-remove" onClick={() => update({ ...state, seats: seats.filter((_, j) => j !== i) })} aria-label={`Remove player ${i + 1}`}>
                    <Trash2 size={18} />
                  </button>
                )}
              </div>
              <div className="seat-detail">
                <input aria-label={`Player ${i + 1}'s name`} placeholder={seatName(seats.map((x, j) => (j === i ? { ...x, name: '' } : x)), i)} maxLength={14} value={s.name} onChange={(e) => setSeat(i, { name: e.target.value })} />
                {s.kind === 'bot' && (
                  <select aria-label={`Player ${i + 1}'s level`} value={s.level} onChange={(e) => setSeat(i, { level: e.target.value as BotLevel })}>
                    <option value="easy">Easy</option>
                    <option value="normal">Normal</option>
                    <option value="hard">Hard</option>
                  </select>
                )}
              </div>
            </li>
          ))}
        </ol>
        {seats.length < 6 && (
          <button className="btn btn-ghost add-seat" onClick={() => update({ ...state, seats: [...seats, comp()] })}>
            <Plus size={18} aria-hidden="true" /> Add a player
          </button>
        )}
        <p className="muted small">2 to 6 players. Pass one device around for the people, and the computers play themselves.</p>
      </section>

      <section className="card">
        <h2>Rules</h2>
        <RuleFields rules={rules} onChange={(r) => update({ ...state, rules: r })} />
      </section>

      <button className="btn btn-primary btn-big start-btn" onClick={start}>
        <Play size={20} aria-hidden="true" /> Start game
      </button>
    </div>
  );
}

/** Two dice, for the header and the home screen. */
export function Logo({ size = 32 }: { size?: number }) {
  return (
    <span className="logo" style={{ width: size, height: size }} aria-hidden="true">
      <span className="logo-die logo-a">
        <DieFace face={5} />
      </span>
      <span className="logo-die logo-b">
        <DieFace face={1} />
      </span>
    </span>
  );
}
