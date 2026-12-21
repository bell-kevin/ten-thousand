import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseBotAction, turnValues } from '../src/engine/ai.ts';
import { bank, createGame, keepAndRoll, nextTurn, roll, selectionScore } from '../src/engine/rules.ts';
import type { BotLevel, Game, Rng } from '../src/engine/types.ts';
import { DEFAULT_RULES } from '../src/engine/types.ts';
import { bot, game, seeded, withDice } from './helpers.ts';

const LEVELS: BotLevel[] = ['easy', 'normal', 'hard'];

/** Plays one whole game with the given bots; returns the final state. */
function playOut(levels: BotLevel[], rng: Rng, rules = DEFAULT_RULES, maxTurns = 2000): Game {
  let g = createGame(
    levels.map((l, i) => bot(l, `${l}${i}`)),
    rules,
  );
  let steps = 0;
  while (g.phase !== 'over') {
    if (++steps > maxTurns * 20) throw new Error('game did not finish');
    if (g.phase === 'ready') g = roll(g, rng);
    else if (g.phase === 'bust') g = nextTurn(g);
    else {
      const p = g.players[g.current];
      const c = chooseBotAction(g, p.level, rng);
      assert.ok(selectionScore(g, c.keep), `${p.level} chose dice that do not score`);
      g = c.bank ? bank(g, c.keep) : keepAndRoll(g, c.keep, rng);
    }
  }
  return g;
}

test('every level always makes a legal choice and finishes games', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const g = playOut(LEVELS, seeded(seed));
    assert.equal(g.phase, 'over');
    assert.ok(g.winners.length >= 1);
    assert.ok(Math.max(...g.players.map((p) => p.score)) >= g.rules.target);
  }
});

test('bots respect the entry minimum, the classic table and the bust penalty', () => {
  const rules = { target: 5000, entryMinimum: 1000, table: 'classic' as const, threeBustPenalty: 500 };
  for (let seed = 1; seed <= 6; seed++) {
    const g = playOut(LEVELS, seeded(seed * 7), rules);
    assert.equal(g.phase, 'over');
    for (const p of g.players) assert.ok(p.bestTurn === 0 || p.bestTurn >= 1000, `${p.name} banked ${p.bestTurn} before getting on the board`);
  }
});

test('the hard bot banks a big total with one die left', () => {
  const g = withDice(game(2), [1, 5, 5, 5, 3, 4], 4, 2000);
  // Dice 0 to 3 are aside; free dice show 3 and 4... give it a scoring die instead.
  g.dice[4].face = 1;
  const c = chooseBotAction(g, 'hard');
  assert.deepEqual(c, { keep: [4], bank: true });
});

test('the hard bot rolls on with six fresh dice and a small total', () => {
  const g = withDice(game(2), [1, 1, 5, 5, 2, 2]);
  // Three pairs: 1,500 and hot dice. Rolling six dice again is worth more than banking 1,500.
  const c = chooseBotAction(g, 'hard');
  assert.equal(c.keep.length, 6);
  assert.equal(c.bank, false);
});

test('the hard bot keeps one 1 rather than every scoring die early in a turn', () => {
  const g = withDice(game(2), [1, 5, 2, 3, 4, 4]);
  const c = chooseBotAction(g, 'hard');
  assert.deepEqual(c, { keep: [0], bank: false });
});

test('turn values grow with more dice and are never below what is already set aside when banking is allowed', () => {
  const v = turnValues('standard', 0);
  // (One die is the exception: scoring with it brings all six back.)
  for (let n = 2; n < 6; n++) assert.ok(v.rollValue(n + 1, 0) > v.rollValue(n, 0));
  assert.ok(v.stand(1, 1000) >= 1000);
  // Rolling six dice from nothing is worth roughly 500 to 600 points a turn.
  const six = v.rollValue(6, 0);
  assert.ok(six > 400 && six < 700, `six dice from zero is worth ${six}`);
});

test('in the last round a bot behind the leader keeps rolling until it is ahead', () => {
  let g = game(2, { target: 1000 });
  g.players[0].score = 1200;
  g.finalRound = 0;
  g.current = 1;
  g.players[1].score = 500;
  // 650 set aside with one die left and a 5 showing: banking makes 1,200, a tie, which is not a win.
  g = withDice(g, [1, 1, 1, 5, 5, 5], 5, 650);
  for (const level of LEVELS) assert.equal(chooseBotAction(g, level).bank, false, level);
  // With 1,000 set aside it banks 1,550 and wins.
  g = { ...g, turnTotal: 1000 };
  for (const level of LEVELS) assert.equal(chooseBotAction(g, level).bank, true, level);
});

test('normal and hard bots bank when it reaches the target', () => {
  const g = withDice(game(2, { target: 1000 }), [5, 2, 3, 4, 6, 6]);
  g.players[0].score = 950;
  for (const level of ['normal', 'hard'] as const) assert.deepEqual(chooseBotAction(g, level), { keep: [0], bank: true });
});

test('a bot not yet on the board does not bank below the entry minimum', () => {
  const g = withDice(game(2, { entryMinimum: 500 }), [1, 5, 2, 3, 4, 4]);
  for (const level of LEVELS) assert.equal(chooseBotAction(g, level, () => 0.99).bank, false, level);
});

test('hard beats easy over many games', () => {
  const rng = seeded(2026);
  let hard = 0;
  const games = 120;
  for (let i = 0; i < games; i++) {
    const order: BotLevel[] = i % 2 ? ['hard', 'easy'] : ['easy', 'hard'];
    const g = playOut(order, rng, { ...DEFAULT_RULES, target: 5000 });
    if (g.winners.length === 1 && g.players[g.winners[0]].level === 'hard') hard++;
  }
  assert.ok(hard / games > 0.55, `hard won ${hard} of ${games}`);
});
