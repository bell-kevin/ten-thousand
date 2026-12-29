/**
 * Online play: one phone hosts the game and runs the rules; the others join
 * with a room code, send what they tap, and show what the host sends back.
 * These are the messages between them, as plain JSON.
 */
import type { BotChoice } from '../engine/ai.ts';
import type { BotLevel, Game, Rules } from '../engine/types.ts';
import type { Message } from '../lib/messages.ts';

export const PROTOCOL = 1;
/** Peer ids on the free public signalling server are shared by every app, so ours carry a prefix. */
export const PEER_PREFIX = 'ten-thousand-bk-';
/** Letters and digits that can't be mistaken for each other when read aloud or typed. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;
export const MAX_SEATS = 6;
export const NAME_MAX = 14;

export function newCode(rng: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[Math.floor(rng() * CODE_ALPHABET.length)];
  return code;
}

/** Upper-cases a typed code and drops anything that can't be in one, like spaces and dashes. */
export function normalizeCode(text: string): string {
  return text
    .toUpperCase()
    .split('')
    .filter((c) => CODE_ALPHABET.includes(c))
    .join('')
    .slice(0, CODE_LENGTH);
}

export const isCode = (text: string): boolean => normalizeCode(text) === text && text.length === CODE_LENGTH;

/** A seat in the waiting room. */
export interface LobbySeat {
  kind: 'host' | 'guest' | 'bot';
  name: string;
  level: BotLevel;
  /** For guests: the token of their phone. */
  token?: string;
  connected: boolean;
}

/** Everything a joined phone needs to draw the game. */
export interface Snapshot {
  game: Game;
  rolling: boolean;
  botPick: BotChoice | null;
  message: Message | null;
  selection: number[];
  /** Guest tokens that are connected right now. */
  connected: string[];
}

export type GuestMessage =
  | { t: 'hello'; v: number; name: string; token: string }
  | { t: 'select'; indices: number[] }
  | {
      t: 'act';
      act: 'roll' | 'keep' | 'bank' | 'next';
      indices?: number[];
      /** Where the game stood when the player tapped (see turnKeyOf). Older versions leave it out. */
      at?: string;
    };

export type HostMessage =
  | { t: 'welcome'; token: string }
  | { t: 'lobby'; seats: LobbySeat[]; rules: Rules }
  | { t: 'state'; snap: Snapshot }
  | { t: 'refused'; reason: string }
  | { t: 'closed' };

/** Where a game stands: a tap is spent once any of these change, so one that arrives twice counts once. */
export const turnKeyOf = (g: Game): string => `${g.turn}:${g.rolls}:${g.phase}`;

export const cleanName = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '');

/** Reads a message from a guest, or returns null if it isn't one we understand. */
export function readGuestMessage(raw: unknown): GuestMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'hello') {
    if (typeof m.token !== 'string' || m.token.length < 8 || m.token.length > 64) return null;
    return { t: 'hello', v: Number(m.v) || 0, name: cleanName(m.name), token: m.token };
  }
  if (m.t === 'select') return { t: 'select', indices: Array.isArray(m.indices) ? (m.indices as number[]) : [] };
  if (m.t === 'act' && (m.act === 'roll' || m.act === 'keep' || m.act === 'bank' || m.act === 'next')) {
    return {
      t: 'act',
      act: m.act,
      indices: Array.isArray(m.indices) ? (m.indices as number[]) : undefined,
      ...(typeof m.at === 'string' ? { at: m.at.slice(0, 40) } : {}),
    };
  }
  return null;
}

/** Reads a message from the host, or returns null if it isn't one we understand. */
export function readHostMessage(raw: unknown): HostMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  switch (m.t) {
    case 'welcome':
      return typeof m.token === 'string' ? { t: 'welcome', token: m.token } : null;
    case 'lobby':
      return Array.isArray(m.seats) && m.rules && typeof m.rules === 'object' ? (m as unknown as HostMessage) : null;
    case 'state': {
      const snap = m.snap as Snapshot | undefined;
      const ok = !!snap && !!snap.game && Array.isArray(snap.game.players) && Array.isArray(snap.game.dice) && snap.game.dice.length === 6;
      return ok ? (m as unknown as HostMessage) : null;
    }
    case 'refused':
      return { t: 'refused', reason: typeof m.reason === 'string' ? m.reason.slice(0, 200) : 'The host turned the request down.' };
    case 'closed':
      return { t: 'closed' };
    default:
      return null;
  }
}

/** A random token that tells the host this phone is the same one coming back after a dropped connection. */
export function newToken(): string {
  const bytes = new Uint8Array(12);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The address a friend opens to land on the join screen with the code filled in. */
export function joinLink(code: string, here: string = window.location.href): string {
  const url = new URL(here);
  url.search = `?join=${code}`;
  url.hash = '';
  return url.toString();
}
