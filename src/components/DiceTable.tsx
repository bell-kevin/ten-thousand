import { Bot, Dices, Flag, Hand, PiggyBank, Sparkles, Wand2 } from 'lucide-react';
import { bestOther, diceToRoll, nextPlayer } from '../engine/rules.ts';
import { scoringPositions } from '../engine/scoring.ts';
import type { Game } from '../engine/types.ts';
import type { BotChoice } from '../engine/ai.ts';
import type { Score } from '../engine/scoring.ts';
import { turnLabel, type Message } from '../lib/messages.ts';
import { diceWord, fmt, SEAT_COLORS } from '../lib/format.ts';
import { Die } from './Die.tsx';

interface Props {
  game: Game;
  selection: number[];
  rolling: boolean;
  botPick: BotChoice | null;
  humanTurn: boolean;
  hints: boolean;
  message: Message | null;
  hint: Message | null;
  score: Score | null;
  bankable: boolean;
  onToggle: (i: number) => void;
  onBest: () => void;
  onRoll: () => void;
  onKeepAndRoll: () => void;
  onBank: () => void;
  onNext: () => void;
  /** Online: the player whose turn it is plays from this phone, so the header says "Your turn". */
  mine?: boolean;
  /** Online: whether this phone may pass the dice on after a bust. */
  canPass?: boolean;
}

export function DiceTable(props: Props) {
  const { game, selection, rolling, botPick, humanTurn, hints, message, hint, score, bankable } = props;
  const player = game.players[game.current];
  const color = SEAT_COLORS[game.current % SEAT_COLORS.length];
  const over = game.phase === 'over';

  // Hot dice: while all six tumble again, nothing sits aside.
  const allKept = game.dice.every((d) => d.kept);
  const hotRoll = rolling && allKept;
  const kept = hotRoll ? [] : game.dice.flatMap((d, i) => (d.kept ? [i] : []));
  const free = hotRoll ? [0, 1, 2, 3, 4, 5] : game.dice.flatMap((d, i) => (d.kept ? [] : [i]));
  const showFaces = game.rolls > 0 || rolling;

  const scoring = game.phase === 'choosing' && hints && humanTurn ? scoringPositions(free.map((i) => game.dice[i].face), game.rules.table) : null;
  const picked = new Set(botPick?.keep ?? []);
  const selectedPoints = score?.points ?? 0;
  const left = free.length - selection.length;
  const nextDice = left <= 0 ? 6 : left;

  const lastRound = game.finalRound !== null && !over;
  const toBeat = lastRound ? bestOther(game, game.current) : 0;
  // While a person picks dice the hint leads, except that news like hot dice stays until they pick one.
  const picking = game.phase === 'choosing' && humanTurn;
  const news = message && message.tone !== 'info' && selection.length === 0 ? message : null;
  const shown = (picking && (news ?? hint)) || message;

  return (
    <section className="table" style={{ ['--pc' as string]: color }} aria-label="Dice table">
      <header className="table-head">
        <div className="whose">
          <span className="whose-badge" aria-hidden="true">
            {player.kind === 'bot' ? <Bot size={18} /> : <Hand size={18} />}
          </span>
          <div className="whose-text">
            <strong>{over ? 'Game over' : (props.mine ? 'Your turn' : turnLabel(player.name))}</strong>
            <span>
              {over
                ? 'Thanks for playing'
                : player.kind === 'bot'
                  ? `Computer, ${player.level}`
                  : `Score ${fmt(player.score)}${!player.onBoard ? ` · minimum ${fmt(game.rules.entryMinimum)} to get on the board` : ''}`}
            </span>
          </div>
        </div>
        <div className="turn-total" aria-live="polite">
          <span>This turn</span>
          <strong>{fmt(game.turnTotal + selectedPoints)}</strong>
        </div>
      </header>

      {lastRound && (
        <p className="last-round">
          <Flag size={16} aria-hidden="true" /> Last round: {(props.mine ?? player.kind !== 'bot') ? 'you need' : `${player.name} needs`} more than {fmt(toBeat)} to win
        </p>
      )}

      <div className="aside-row" aria-label="Dice set aside this turn">
        {kept.length === 0 ? (
          <span className="aside-empty">Dice you keep go here</span>
        ) : (
          kept.map((i) => (
            <span key={i} className="aside-die">
              <Die face={game.dice[i].face} index={i} disabled />
            </span>
          ))
        )}
      </div>

      <div className={`tray ${game.phase === 'bust' ? 'tray-bust' : ''}`} role="group" aria-label="Dice just rolled">
        {free.map((i, position) => (
          <Die
            key={i}
            index={position}
            face={showFaces ? game.dice[i].face : ((i % 6) + 1)}
            rolling={rolling}
            selected={selection.includes(i)}
            scoring={!!scoring && scoring.has(position)}
            dead={game.phase === 'bust'}
            picked={picked.has(i)}
            disabled={!humanTurn || game.phase !== 'choosing'}
            onClick={() => props.onToggle(i)}
          />
        ))}
        {game.phase === 'bust' && !rolling && (
          <div className="bust-stamp" role="status">
            Bust!
          </div>
        )}
      </div>

      <p className={`message tone-${shown ? shown.tone : 'info'}`} aria-live="polite">
        {shown?.tone === 'hot' && <Sparkles size={16} aria-hidden="true" />}
        {shown ? shown.text : rolling ? 'Rolling…' : botPick ? `${player.name} keeps ${botPick.keep.length === 1 ? 'one die' : `${botPick.keep.length} dice`} and ${botPick.bank ? 'banks' : 'rolls on'}.` : '\u00a0'}
      </p>

      <div className="actions">{actions()}</div>
    </section>
  );

  function actions() {
    if (over) return null;
    if (game.phase === 'bust') {
      const next = nextPlayer(game);
      const name = next === null ? null : game.players[next].name;
      return (
        <button className="btn btn-big" onClick={props.onNext} disabled={rolling || props.canPass === false}>
          {name === null ? 'See results' : name === 'You' ? 'Take the dice' : `Pass the dice to ${name}`}
        </button>
      );
    }
    // A person's own roll: the message line already says it's rolling, so just hold the space.
    if (rolling && player.kind === 'human') return <div className="actions-hold" aria-hidden="true" />;
    if (!humanTurn) {
      return (
        <p className="waiting">
          {player.kind === 'bot' ? <Bot size={18} aria-hidden="true" /> : <Hand size={18} aria-hidden="true" />}
          {player.name === 'You' ? 'You are rolling…' : `${player.name} is ${rolling ? 'rolling' : 'playing'}…`}
        </p>
      );
    }
    if (game.phase === 'ready') {
      return (
        <button className="btn btn-primary btn-big" onClick={props.onRoll} autoFocus>
          <Dices size={22} aria-hidden="true" /> Roll {diceWord(diceToRoll(game))}
        </button>
      );
    }
    const valid = !!score;
    return (
      <>
        <div className="action-row">
          <button className="btn btn-primary btn-grow" onClick={props.onKeepAndRoll} disabled={!valid} title="Keep the picked dice and roll the rest (Space)">
            <Dices size={20} aria-hidden="true" />
            <span>Roll {nextDice === 6 && left <= 0 ? 'all 6' : diceWord(nextDice)}</span>
          </button>
          <button className="btn btn-bank btn-grow" onClick={props.onBank} disabled={!valid || !bankable} title="Bank this turn's points (B)">
            <PiggyBank size={20} aria-hidden="true" />
            <span>Bank {valid ? fmt(game.turnTotal + selectedPoints) : ''}</span>
          </button>
        </div>
        <button className="btn btn-ghost btn-small" onClick={props.onBest}>
          <Wand2 size={16} aria-hidden="true" /> Pick every scoring die
        </button>
      </>
    );
  }
}
