import { scoringTable } from '../engine/scoring.ts';
import type { Rules } from '../engine/types.ts';
import { fmt } from '../lib/format.ts';
import { Dialog } from './Dialog.tsx';

interface Props {
  open: boolean;
  onClose: () => void;
  rules: Rules;
}

export function RulesDialog({ open, onClose, rules }: Props) {
  return (
    <Dialog title="How to play" open={open} onClose={onClose} wide>
      <div className="prose">
        <p>
          Take turns rolling six dice. Keep the ones that score, then either roll the rest to try for more or bank what you have. The first player to bank {fmt(rules.target)} points sets the
          mark, and everyone else gets one last turn to beat it.
        </p>

        <h3>Your turn</h3>
        <ol>
          <li>Roll all six dice.</li>
          <li>Set aside at least one scoring die. You choose which: keeping fewer dice leaves more to roll.</li>
          <li>Then either roll the dice that are left, or bank the points you've set aside this turn and pass the dice on.</li>
          <li>
            <strong>Bust:</strong> if a roll has nothing that scores, you lose every point from this turn and your turn ends.
          </li>
          <li>
            <strong>Hot dice:</strong> if all six dice end up set aside, you get all six back and can keep rolling, adding to the same turn.
          </li>
        </ol>
        <p>Combinations only count within a single roll. Two 5s kept earlier plus a 5 on the next roll are three single 5s, not three of a kind.</p>

        <h3>Scoring ({rules.table === 'standard' ? 'standard' : 'classic'} table)</h3>
        <table className="score-table">
          <tbody>
            {scoringTable(rules.table).map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td>{r.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">Dice that don't fit a combination, like a single 3, don't score. When dice could be counted more than one way, you get the higher score.</p>

        <h3>Rules in this game</h3>
        <ul>
          <li>Play to {fmt(rules.target)}.</li>
          <li>{rules.entryMinimum > 0 ? `You need ${fmt(rules.entryMinimum)} in a single turn before your first score counts. After that, you can bank any amount.` : 'You can bank any amount, even on your first turn.'}</li>
          <li>{rules.threeBustPenalty > 0 ? `Three busts in a row cost ${fmt(rules.threeBustPenalty)} points (never below zero).` : 'There is no penalty for busting several times in a row.'}</li>
          <li>Once someone banks {fmt(rules.target)} or more, everyone else gets one more turn. The highest score then wins, and a tie is shared.</li>
        </ul>

        <h3>Playing online</h3>
        <ul>
          <li>One person taps Host a game and shares the code or link. Everyone else taps Join with a code on their own phone.</li>
          <li>The host’s phone runs the game, so keep it open with the screen on until the end. If it closes anyway, open the game again on that phone and tap Resume online game.</li>
          <li>If someone’s connection drops, their phone gets back in by itself, and the computer plays their turns until it does. Keep the game open on the host’s phone the whole time.</li>
          <li>Phones connect to each other directly when they can. When a network blocks that, which is common on mobile data, the game passes the moves through a free relay instead. If joining still fails, try with both phones on the same Wi-Fi.</li>
        </ul>

        <h3>Controls</h3>
        <ul>
          <li>Tap the dice to keep, then Roll or Bank.</li>
          <li>Keyboard: 1 to 6 pick the dice in the tray, A picks every scoring die, Space rolls, and B banks.</li>
        </ul>

        <h3>About the game</h3>
        <p>Ten Thousand is a traditional dice game with many names around the world, including Dix Mille, Zilch, Greed and Hot Dice, and many house rules. This version uses the common ones.</p>
      </div>
    </Dialog>
  );
}
