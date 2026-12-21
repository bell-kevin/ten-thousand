import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bank, createGame } from '../src/engine/rules.ts';
import { describe, resultText, turnLabel } from '../src/lib/messages.ts';
import { bot, human, withDice } from './helpers.ts';

test('default and named seats get natural opening and turn labels', () => {
  assert.equal(turnLabel('You'), 'Your turn');
  assert.equal(turnLabel('Ada'), 'Ada’s turn');
  assert.equal(turnLabel('Chris'), 'Chris’ turn');
  assert.equal(describe(createGame([human('You'), bot('normal', 'Ada')]))?.text, 'You go first. Play to 10,000.');
  assert.equal(describe(createGame([human('Chris'), human('Mia')]))?.text, 'Chris goes first. Play to 10,000.');
});

test('banking names the player who scored even after the dice pass', () => {
  const g = createGame([human('You'), bot('normal', 'Ada')]);
  const rolled = [5, 2, 3, 2, 6, 4];
  const first = bank(withDice(g, rolled), [0]);
  assert.equal(first.current, 1);
  assert.equal(describe(first)?.text, 'You bank 50.');
  const second = bank(withDice(first, rolled), [0]);
  assert.equal(describe(second)?.text, 'Ada banks 50.');
  second.players[0].score = 9950;
  const last = bank(withDice(second, rolled), [0]);
  assert.equal(describe(last)?.text, 'You bank 50 for a total of 10,000! Everyone else gets one last turn to beat it.');
});

test('bust messages reflect lost points and penalties for each seat', () => {
  const g = createGame([human('You'), human('Mia')]);
  g.last = { type: 'bust', player: 0, lost: 0, penalty: 0 };
  assert.equal(describe(g)?.text, 'Bust! Your turn ends without scoring.');
  g.last = { ...g.last, lost: 100 };
  assert.equal(describe(g)?.text, 'Bust! You lose 100.');
  g.last = { ...g.last, player: 1, penalty: 500 };
  assert.equal(describe(g)?.text, 'Bust! Mia loses 100. Three busts in a row cost 500 points.');
});

test('win and tie notices match the results dialog', () => {
  const g = createGame([human('You'), human('Mia')]);
  g.last = { type: 'over', winners: [0] };
  assert.equal(describe(g)?.text, 'You win!');
  assert.equal(resultText(['Mia']), 'Mia wins!');
  assert.equal(resultText(['You', 'Mia']), 'A tie between you and Mia!');
});
