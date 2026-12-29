/**
 * The game controller: holds the current game and the dice the player has
 * picked, tumbles the dice, runs the computer players, plays sounds and saves
 * the game so a refresh or a closed tab doesn't lose it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chooseBotAction } from '../engine/ai.ts';
import type { BotChoice } from '../engine/ai.ts';
import { bank, canBankWith, createGame, keep, nextTurn, roll, selectionScore } from '../engine/rules.ts';
import type { Game, Player, PlayerSetup, Rules } from '../engine/types.ts';
import { describe, turnLabel, type Message } from '../lib/messages.ts';
import { bestSelection, cleanIndices, selectionHint } from '../lib/play.ts';
import type { GuestMessage } from '../online/protocol.ts';
import { turnKeyOf } from '../online/protocol.ts';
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

const SAVE_KEY = 'ten-thousand:game';

export function loadSavedGame(): Saved | null {
  const saved = loadRaw<Saved>(SAVE_KEY);
  return saved?.version === 1 && canResume(saved.game, saved.setup) ? saved : null;
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A person at this device (not a computer, and not someone on their own phone). */
const atThisDevice = (p: Player) => p.kind === 'human' && !p.remote;

/** How long the game waits for a dropped player to come back before the computer plays their turn. */
export const AWAY_GRACE_MS = 20000;

/**
 * Runs a game on this device. In an online game this is the host's phone:
 * `connected` lists the joined phones that are connected, and a person whose
 * phone has dropped out is played by a normal computer until they're back.
 */
export function useGame(settings: Settings, connected: string[] | null = null) {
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
    } else if (e.type === 'bank') {
      sounds.bank();
      const up = next.players[next.current];
      // The dice pass to someone at this phone: a soft cue (and a buzz in online games, where the phone isn't handed over).
      if (next.phase !== 'over' && atThisDevice(up)) {
        later(() => {
          sounds.turn();
          if (settingsRef.current.vibrate && next.players.some((p) => p.remote)) buzz(40);
        }, 450);
      }
    } else if (e.type === 'over') sounds.win();
    else if (e.type === 'roll' && e.hot) sounds.hot();
  }, [later]);

  // Save after every change, so closing the tab keeps the game.
  useEffect(() => {
    // Online games aren't saved: the other phones can't be brought back with them.
    if (game && setup && game.phase !== 'over' && !rolling && !game.players.some((p) => p.remote)) save(SAVE_KEY, { game, setup, version: 1 } satisfies Saved);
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
      commit(createGame(cfg.players, cfg.rules));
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
      setMessage({ text: `Welcome back. ${turnLabel(g.players[g.current].name)}.`, tone: 'info' });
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
    if (next.phase !== 'over') {
      sounds.turn();
      if (settingsRef.current.vibrate && atThisDevice(next.players[next.current]) && next.players.some((p) => p.remote)) buzz(40);
    }
  }, [commit]);

  const current = game ? game.players[game.current] : null;
  const away = !!current?.remote && !(connected ?? []).includes(current.remote);
  // A dropped player gets a while to come back before the computer plays their turn.
  const awayKey = away && game && game.phase !== 'over' ? `${game.turn}:${current?.remote}` : '';
  const [graceOver, setGraceOver] = useState('');
  useEffect(() => {
    if (!awayKey) return;
    const id = window.setTimeout(() => setGraceOver(awayKey), AWAY_GRACE_MS);
    return () => window.clearTimeout(id);
  }, [awayKey]);
  const waiting = !!awayKey && graceOver !== awayKey;
  const botTurn = !!game && game.phase !== 'over' && (current?.kind === 'bot' || (away && !waiting));
  const humanTurn = !!game && game.phase !== 'over' && !!current && atThisDevice(current) && !rolling;

  // Computer players: roll, think, show which dice they keep, then act.
  useEffect(() => {
    if (!game || !botTurn || rolling) return;
    const t = timing(settings.speed);
    let id = 0;
    if (game.phase === 'ready') {
      id = window.setTimeout(doRoll, t.think * 0.6);
    } else if (game.phase === 'choosing') {
      if (!botPick) {
        const p = game.players[game.current];
        id = window.setTimeout(() => setBotPick(chooseBotAction(game, p.kind === 'bot' ? p.level : 'normal')), t.think);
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
    if (!g || !humanTurn) return;
    const best = bestSelection(g);
    if (best.length === 0) return;
    sounds.pick();
    setSelection(best);
  }, [humanTurn]);

  /** A tap from a joined phone. Only the phone whose turn it is can act, and only when this device could. */
  const remoteAction = useCallback(
    (token: string, m: Exclude<GuestMessage, { t: 'hello' }>) => {
      const g = gameRef.current;
      if (!g || g.phase === 'over' || rolling || g.players[g.current].remote !== token) return;
      if (m.t === 'select') {
        if (g.phase === 'choosing') setSelection(cleanIndices(m.indices).filter((i) => !g.dice[i].kept));
        return;
      }
      // A tap that was sent again after a drop may arrive when the first one has already counted.
      if (m.at !== undefined && m.at !== turnKeyOf(g)) return;
      const indices = cleanIndices(m.indices);
      if (m.act === 'roll') doRoll();
      else if (m.act === 'keep') doKeepAndRoll(indices);
      else if (m.act === 'bank') doBank(indices);
      else if (m.act === 'next') doNextTurn();
    },
    [rolling, doRoll, doKeepAndRoll, doBank, doNextTurn],
  );

  const score = useMemo(() => (game ? selectionScore(game, selection) : null), [game, selection]);
  const bankable = !!game && !!score && canBankWith(game, score.points);

  /** A hint for the player picking dice. */
  const hint = useMemo<Message | null>(
    () => (game && humanTurn ? selectionHint(game, selection, score, bankable) : null),
    [game, humanTurn, selection, score, bankable],
  );

  return {
    game,
    setup,
    selection,
    rolling,
    // A pick the computer made for a player who has since come back no longer applies.
    botPick: botTurn ? botPick : null,
    message: waiting && current
      ? { tone: 'info' as const, text: `Waiting for ${current.name} to come back. If they don’t, the computer plays for them in ${AWAY_GRACE_MS / 1000} seconds.` }
      : message,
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
    remoteAction,
  };
}
