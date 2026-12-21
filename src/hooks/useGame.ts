/**
 * The game controller: holds the current game and the dice the player has
 * picked, tumbles the dice, runs the computer players, plays sounds and saves
 * the game so a refresh or a closed tab doesn't lose it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chooseBotAction } from '../engine/ai.ts';
import type { BotChoice } from '../engine/ai.ts';
import { bank, canBankWith, createGame, keep, nextTurn, roll, selectionScore } from '../engine/rules.ts';
import { keepOptions } from '../engine/scoring.ts';
import type { Game, PlayerSetup, Rules } from '../engine/types.ts';
import { diceWord, fmt } from '../lib/format.ts';
import { cryptoRng } from '../lib/random.ts';
import type { Settings } from '../lib/settings.ts';
import { timing } from '../lib/settings.ts';
import { buzz, sounds } from '../lib/sound.ts';
import { canResume } from '../lib/validateSave.ts';
import { loadRaw, remove, save } from '../lib/storage.ts';

export interface Setup {
  players: PlayerSetup[];
  rules: Rules;
}

interface Saved {
  game: Game;
  setup: Setup;
  version: 1;
}

export type Tone = 'info' | 'good' | 'bad' | 'hot';
export interface Message {
  text: string;
  tone: Tone;
}

const SAVE_KEY = 'ten-thousand:game';

export function loadSavedGame(): Saved | null {
  const saved = loadRaw<Saved>(SAVE_KEY);
  return saved?.version === 1 && canResume(saved.game, saved.setup) ? saved : null;
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The message line for a game that has just changed. */
function describe(g: Game): Message | null {
  const name = (i: number) => g.players[i].name;
  const e = g.last;
  switch (e.type) {
    case 'bust': {
      const lost = e.lost > 0 ? ` and loses ${fmt(e.lost)}` : '';
      const penalty = e.penalty > 0 ? ` Three busts in a row: ${fmt(e.penalty)} off the score.` : '';
      return { text: `Bust! Nothing scores, so ${name(e.player)} stops${lost}.${penalty}`, tone: 'bad' };
    }
    case 'bank':
      if (e.reachedTarget) {
        return { text: `${name(e.player)} banks ${fmt(e.points)} and reaches ${fmt(e.score)}! Everyone else gets one last turn to beat it.`, tone: 'good' };
      }
      return { text: `${name(e.player)} banks ${fmt(e.points)}.`, tone: 'good' };
    case 'roll':
      if (e.hot) return { text: 'Hot dice! Every die scored, so all six are back.', tone: 'hot' };
      return null;
    case 'over': {
      const winners = e.winners.map(name);
      return { text: winners.length > 1 ? `It's a tie between ${winners.join(' and ')}!` : `${winners[0]} wins!`, tone: 'good' };
    }
    default:
      return null;
  }
}

export function useGame(settings: Settings) {
  const [game, setGame] = useState<Game | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [selection, setSelection] = useState<number[]>([]);
  const [rolling, setRolling] = useState(false);
  const [botPick, setBotPick] = useState<BotChoice | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  const gameRef = useRef<Game | null>(null);
  const epoch = useRef(0);
  const timers = useRef<number[]>([]);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const later = useCallback((fn: () => void, ms: number) => {
    const mine = epoch.current;
    const id = window.setTimeout(() => {
      if (epoch.current === mine) fn();
    }, ms);
    timers.current.push(id);
  }, []);

  const commit = useCallback((next: Game, announce = true) => {
    gameRef.current = next;
    setGame(next);
    setSelection([]);
    setBotPick(null);
    if (next.phase === 'over') remove(SAVE_KEY);
    if (!announce) return;
    setMessage(describe(next));
    const e = next.last;
    if (e.type === 'bust') {
      sounds.bust();
      if (settingsRef.current.vibrate) buzz([60, 40, 60]);
    } else if (e.type === 'bank') sounds.bank();
    else if (e.type === 'over') sounds.win();
    else if (e.type === 'roll' && e.hot) sounds.hot();
  }, []);

  // Save after every change, so closing the tab keeps the game.
  useEffect(() => {
    if (game && setup && game.phase !== 'over' && !rolling) save(SAVE_KEY, { game, setup, version: 1 } satisfies Saved);
  }, [game, setup, rolling]);

  const reset = useCallback(() => {
    epoch.current++;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setRolling(false);
    setBotPick(null);
    setSelection([]);
  }, []);

  const start = useCallback(
    (cfg: Setup) => {
      reset();
      setSetup(cfg);
      commit(createGame(cfg.players, cfg.rules), false);
      setMessage({ text: `${cfg.players[0].name} goes first. First to ${fmt(cfg.rules.target)} wins.`, tone: 'info' });
    },
    [commit, reset],
  );

  const resume = useCallback(
    (saved: Saved) => {
      reset();
      setSetup(saved.setup);
      const g = saved.game;
      // A game saved mid-roll comes back ready to roll.
      commit(g, false);
      setMessage({ text: `Welcome back. It's ${g.players[g.current].name}'s turn.`, tone: 'info' });
    },
    [commit, reset],
  );

  const quit = useCallback(() => {
    reset();
    gameRef.current = null;
    setGame(null);
    setMessage(null);
    remove(SAVE_KEY);
  }, [reset]);

  /** Tumbles the free dice, then shows what they landed on. */
  const throwDice = useCallback(
    (from: Game) => {
      const next = roll(from, cryptoRng);
      const free = from.dice.filter((d) => !d.kept).length;
      sounds.roll(free === 0 ? 6 : free);
      if (settingsRef.current.vibrate) buzz(15);
      const ms = reducedMotion() ? 0 : timing(settingsRef.current.speed).roll;
      if (ms === 0) {
        commit(next);
        return;
      }
      gameRef.current = from;
      setGame(from);
      setSelection([]);
      setBotPick(null);
      setRolling(true);
      setMessage(null);
      later(() => {
        setRolling(false);
        commit(next);
      }, ms);
    },
    [commit, later],
  );

  const doRoll = useCallback(() => {
    const g = gameRef.current;
    if (!g || g.phase !== 'ready' || rolling) return;
    sounds.unlock();
    throwDice(g);
  }, [rolling, throwDice]);

  const doKeepAndRoll = useCallback(
    (indices: number[]) => {
      const g = gameRef.current;
      if (!g || g.phase !== 'choosing' || !selectionScore(g, indices)) return;
      sounds.unlock();
      throwDice(keep(g, indices));
    },
    [throwDice],
  );

  const doBank = useCallback(
    (indices: number[]) => {
      const g = gameRef.current;
      if (!g || g.phase !== 'choosing') return;
      const s = selectionScore(g, indices);
      if (!s || !canBankWith(g, s.points)) return;
      sounds.unlock();
      commit(bank(g, indices));
    },
    [commit],
  );

  const doNextTurn = useCallback(() => {
    const g = gameRef.current;
    if (!g || g.phase !== 'bust') return;
    const next = nextTurn(g);
    // A final bust ends the game just as a final bank does.
    commit(next, next.phase === 'over');
    if (next.phase !== 'over') sounds.turn();
  }, [commit]);

  const current = game ? game.players[game.current] : null;
  const botTurn = !!game && game.phase !== 'over' && current?.kind === 'bot';
  const humanTurn = !!game && game.phase !== 'over' && current?.kind === 'human' && !rolling;

  // Computer players: roll, think, show which dice they keep, then act.
  useEffect(() => {
    if (!game || !botTurn || rolling) return;
    const t = timing(settings.speed);
    let id = 0;
    if (game.phase === 'ready') {
      id = window.setTimeout(doRoll, t.think * 0.6);
    } else if (game.phase === 'choosing') {
      if (!botPick) {
        id = window.setTimeout(() => setBotPick(chooseBotAction(game, game.players[game.current].level)), t.think);
      } else {
        id = window.setTimeout(() => (botPick.bank ? doBank(botPick.keep) : doKeepAndRoll(botPick.keep)), t.think * 0.8);
      }
    }
    return () => window.clearTimeout(id);
  }, [game, botTurn, rolling, botPick, settings.speed, doRoll, doBank, doKeepAndRoll]);

  // After a bust, show it for a moment, then pass the dice on.
  useEffect(() => {
    if (!game || game.phase !== 'bust' || rolling) return;
    const id = window.setTimeout(doNextTurn, timing(settings.speed).hold * 1.3);
    return () => window.clearTimeout(id);
  }, [game, rolling, settings.speed, doNextTurn]);

  const toggle = useCallback(
    (index: number) => {
      const g = gameRef.current;
      if (!g || g.phase !== 'choosing' || g.dice[index].kept || !humanTurn) return;
      const on = selection.includes(index);
      if (on) sounds.unpick();
      else sounds.pick();
      setSelection(on ? selection.filter((i) => i !== index) : [...selection, index]);
    },
    [humanTurn, selection],
  );

  /** Picks every scoring die (the most points this roll can make). */
  const selectBest = useCallback(() => {
    const g = gameRef.current;
    if (!g || g.phase !== 'choosing' || !humanTurn) return;
    const free = g.dice.flatMap((d, i) => (d.kept ? [] : [i]));
    const opts = keepOptions(
      free.map((i) => g.dice[i].face),
      g.rules.table,
    );
    if (opts.length === 0) return;
    const best = opts.reduce((a, b) => (b.points > a.points || (b.points === a.points && b.indices.length > a.indices.length) ? b : a));
    sounds.pick();
    setSelection(best.indices.map((i) => free[i]));
  }, [humanTurn]);

  const score = useMemo(() => (game ? selectionScore(game, selection) : null), [game, selection]);
  const bankable = !!game && !!score && canBankWith(game, score.points);

  /** A hint for the player picking dice. */
  const hint = useMemo<Message | null>(() => {
    if (!game || !humanTurn || game.phase !== 'choosing') return null;
    if (selection.length === 0) return { text: 'Tap the dice you want to keep. At least one has to score.', tone: 'info' };
    if (!score) return { text: 'One or more of those dice don’t score on their own.', tone: 'bad' };
    const left = game.dice.filter((d) => !d.kept).length - selection.length;
    const roll = left === 0 ? 'all six dice again (hot dice)' : diceWord(left);
    if (!bankable) {
      return { text: `Worth ${fmt(score.points)}. You need ${fmt(game.rules.entryMinimum)} in one turn to get on the board, so roll ${roll}.`, tone: 'info' };
    }
    return { text: `Worth ${fmt(score.points)}. Roll ${roll}, or bank ${fmt(game.turnTotal + score.points)}.`, tone: 'info' };
  }, [game, humanTurn, selection, score, bankable]);

  return {
    game,
    setup,
    selection,
    rolling,
    botPick,
    message,
    hint,
    score,
    bankable,
    humanTurn,
    botTurn,
    start,
    resume,
    quit,
    toggle,
    selectBest,
    clearSelection: () => setSelection([]),
    roll: doRoll,
    keepAndRoll: () => doKeepAndRoll(selection),
    bank: () => doBank(selection),
    nextTurn: doNextTurn,
  };
}
