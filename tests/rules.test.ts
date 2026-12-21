import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bank, canBankWith, createGame, diceToRoll, keepAndRoll, nextPlayer, nextTurn, roll, rolledFaces, selectionScore } from '../src/engine/rules.ts';
import { dice, game, human, withDice } from './helpers.ts';

test('a new game starts with the first player to roll and nobody scored', () => {
  const g = game(3);
  assert.equal(g.phase, 'ready');
  assert.equal(g.current, 0);
  assert.equal(g.players.length, 3);
  assert.ok(g.players.every((p) => p.score === 0 && p.onBoard));
  assert.throws(() => createGame([]), /1 to 6/);
  assert.throws(() => createGame(Array.from({ length: 7 }, (_, i) => human(`${i}`))), /1 to 6/);
});

test('rolling throws all six dice at the start of a turn', () => {
  const g = roll(game(), dice(1, 2, 3, 4, 6, 6));
  assert.equal(g.phase, 'choosing');
  assert.deepEqual(rolledFaces(g), [1, 2, 3, 4, 6, 6]);
  assert.equal(g.rolls, 1);
  assert.throws(() => roll(g, dice(1)), /Can't roll/);
});

test('keeping dice sets them aside and rolls only the rest', () => {
  let g = roll(game(), dice(1, 2, 3, 4, 6, 6));
  g = keepAndRoll(g, [0], dice(5, 2, 3, 4, 6));
  assert.equal(g.turnTotal, 100);
  assert.equal(g.dice.filter((d) => d.kept).length, 1);
  assert.deepEqual(rolledFaces(g), [5, 2, 3, 4, 6]);
  assert.equal(g.rolls, 2);
});

test('dice that do not score cannot be kept', () => {
  const g = roll(game(), dice(1, 2, 3, 4, 6, 6));
  assert.equal(selectionScore(g, [1]), null);
  assert.equal(selectionScore(g, [0, 1]), null);
  assert.equal(selectionScore(g, []), null);
  assert.equal(selectionScore(g, [0, 0]), null);
  assert.throws(() => keepAndRoll(g, [1], dice(1)), /do not score/);
  assert.throws(() => bank(g, []), /do not score/);
});

test('dice set aside earlier cannot be chosen again', () => {
  const g = withDice(game(), [1, 5, 2, 3, 4, 6], 1, 100);
  assert.equal(selectionScore(g, [0]), null);
  assert.equal(selectionScore(g, [1])?.points, 50);
});

test('a combination has to come from a single roll', () => {
  // Two 5s set aside, then a third 5 rolled: it scores 50 on its own, not 500 as three 5s.
  const g = withDice(game(), [5, 5, 5, 2, 3, 4], 2, 100);
  assert.equal(selectionScore(g, [2])?.points, 50);
});

test('a bust loses the turn total and passes the dice on', () => {
  let g = roll(game(), dice(1, 2, 3, 4, 6, 6));
  g = keepAndRoll(g, [0], dice(2, 3, 4, 6, 2));
  assert.equal(g.phase, 'bust');
  assert.equal(g.turnTotal, 0);
  assert.deepEqual(g.last, { type: 'bust', player: 0, lost: 100, penalty: 0 });
  assert.equal(g.players[0].score, 0);
  g = nextTurn(g);
  assert.equal(g.current, 1);
  assert.equal(g.phase, 'ready');
  assert.equal(g.turnTotal, 0);
  assert.ok(g.dice.every((d) => !d.kept));
});

test('a final bust ends the game instead of passing back to the leader', () => {
  let g = bank(roll(game(3, { target: 2500 }), dice(6)), [0, 1, 2, 3, 4, 5]);
  g = roll(g, dice(2, 2, 3, 3, 4, 6));
  assert.equal(nextPlayer(g), 2);
  g = roll(nextTurn(g), dice(2, 2, 3, 3, 4, 6));
  assert.equal(nextPlayer(g), null);
  assert.deepEqual(nextTurn(g).last, { type: 'over', winners: [0] });
});

test('banking adds the turn total, including the dice just chosen', () => {
  let g = roll(game(), dice(1, 1, 1, 4, 6, 2));
  g = keepAndRoll(g, [0, 1, 2], dice(5, 3, 4));
  g = bank(g, [3]);
  assert.equal(g.players[0].score, 1050);
  assert.equal(g.players[0].bestTurn, 1050);
  assert.equal(g.current, 1);
  assert.equal(g.phase, 'ready');
  assert.deepEqual(g.last, { type: 'bank', player: 0, points: 1050, score: 1050, reachedTarget: false });
});

test('hot dice: scoring with all six lets you roll all six again', () => {
  let g = roll(game(), dice(1, 1, 5, 5, 2, 2));
  assert.equal(diceToRoll(g, 6), 6);
  g = keepAndRoll(g, [0, 1, 2, 3, 4, 5], dice(1, 3, 3, 4, 4, 6));
  assert.equal(g.turnTotal, 1500);
  assert.equal(g.phase, 'choosing');
  assert.equal(rolledFaces(g).length, 6, 'all six dice came back');
  assert.ok(g.last.type === 'roll' && g.last.hot);
  // Then keep the 1, roll five dice.
  assert.equal(diceToRoll(g, 1), 5);
});

test('hot dice after several rolls', () => {
  let g = roll(game(), dice(1, 2, 3, 4, 6, 6));
  g = keepAndRoll(g, [0], dice(5, 5, 5, 3, 4));
  g = keepAndRoll(g, [1, 2, 3], dice(1, 5));
  g = keepAndRoll(g, [4, 5], dice(2, 3, 4, 6, 6, 1));
  assert.equal(g.turnTotal, 100 + 500 + 150);
  assert.equal(rolledFaces(g).length, 6);
  assert.ok(g.last.type === 'roll' && g.last.hot);
});

test('the entry minimum has to be reached in one turn before banking', () => {
  let g = game(2, { entryMinimum: 500 });
  assert.equal(g.players[0].onBoard, false);
  g = roll(g, dice(1, 5, 2, 3, 4, 6));
  assert.equal(canBankWith(g, 150), false);
  assert.throws(() => bank(g, [0, 1]), /500/);
  g = keepAndRoll(g, [0, 1], dice(5, 5, 5, 2));
  assert.equal(canBankWith(g, 500), true);
  g = bank(g, [2, 3, 4]);
  assert.equal(g.players[0].score, 650);
  assert.equal(g.players[0].onBoard, true);
  // Player 1 is not on the board yet; player 0 can now bank any amount on later turns.
  g = roll(g, dice(5, 2, 3, 4, 6, 6));
  assert.equal(canBankWith(g, 50), false);
});

test('three busts in a row cost the penalty when it is on', () => {
  let g = game(2, { threeBustPenalty: 500 });
  g.players[0].score = 1200;
  for (let i = 0; i < 3; i++) {
    g = { ...g, current: 0, phase: 'ready', rolls: 0 };
    g = roll(g, dice(2, 3, 4, 6, 2, 3));
    assert.equal(g.phase, 'bust');
  }
  assert.equal(g.players[0].score, 700);
  assert.equal(g.players[0].busts, 0, 'the count starts over');
  assert.ok(g.last.type === 'bust' && g.last.penalty === 500);
});

test('the bust penalty never takes a score below zero, and a bank resets the count', () => {
  let g = game(2, { threeBustPenalty: 1000 });
  g.players[0].score = 300;
  g.players[0].busts = 2;
  g = roll(g, dice(2, 3, 4, 6, 2, 3));
  assert.equal(g.players[0].score, 0);
  let h = game(2, { threeBustPenalty: 1000 });
  h.players[0].busts = 2;
  h = roll(h, dice(1, 2, 3, 4, 6, 6));
  h = bank(h, [0]);
  assert.equal(h.players[0].busts, 0);
});

test('no penalty when the option is off', () => {
  let g = game(2);
  g.players[0].score = 1000;
  g.players[0].busts = 5;
  g = roll(g, dice(2, 3, 4, 6, 2, 3));
  assert.equal(g.players[0].score, 1000);
});

test('reaching the target gives everyone else one last turn', () => {
  let g = game(3, { target: 1000 });
  g.current = 1;
  g = roll(g, dice(1, 1, 1, 2, 3, 4));
  g = bank(g, [0, 1, 2]);
  assert.equal(g.finalRound, 1);
  assert.ok(g.last.type === 'bank' && g.last.reachedTarget);
  assert.equal(g.current, 2);
  // Player 2 busts.
  g = roll(g, dice(2, 3, 4, 6, 2, 3));
  g = nextTurn(g);
  assert.equal(g.current, 0);
  assert.equal(g.phase, 'ready');
  // Player 0 beats it with 1,500 and the game ends (player 1 does not roll again).
  g = roll(g, dice(1, 2, 3, 4, 5, 6));
  g = bank(g, [0, 1, 2, 3, 4, 5]);
  assert.equal(g.phase, 'over');
  assert.deepEqual(g.winners, [0]);
  assert.ok(g.last.type === 'over');
  assert.equal(g.finalRound, 1, 'passing the target again does not restart the last round');
});

test('a tie for the highest score is shared', () => {
  let g = game(2, { target: 1000 });
  g = roll(g, dice(1, 1, 1, 2, 3, 4));
  g = bank(g, [0, 1, 2]);
  g = roll(g, dice(1, 1, 1, 2, 3, 4));
  g = bank(g, [0, 1, 2]);
  assert.equal(g.phase, 'over');
  assert.deepEqual(g.winners, [0, 1]);
});

test('the player who set the target still wins when nobody passes them', () => {
  let g = game(2, { target: 500 });
  g = roll(g, dice(5, 5, 5, 2, 3, 4));
  g = bank(g, [0, 1, 2]);
  g = roll(g, dice(5, 2, 3, 4, 6, 6));
  g = bank(g, [0]);
  assert.equal(g.phase, 'over');
  assert.deepEqual(g.winners, [0]);
});

test('a solo game ends as soon as the target is banked', () => {
  let g = game(1, { target: 500 });
  g = roll(g, dice(5, 5, 5, 2, 3, 4));
  g = bank(g, [0, 1, 2]);
  assert.equal(g.phase, 'over');
});

test('actions do not change the state they were given', () => {
  const g = roll(game(), dice(1, 2, 3, 4, 6, 6));
  const before = JSON.stringify(g);
  keepAndRoll(g, [0], dice(1));
  bank(g, [0]);
  assert.equal(JSON.stringify(g), before);
});
