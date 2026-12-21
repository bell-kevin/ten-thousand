import { load, save } from './storage.ts';

export type Speed = 'relaxed' | 'normal' | 'fast';
export type ThemeChoice = 'system' | 'light' | 'dark';

export interface Settings {
  sound: boolean;
  vibrate: boolean;
  speed: Speed;
  /** Glow on the dice that can score. */
  hints: boolean;
  theme: ThemeChoice;
}

export const DEFAULT_SETTINGS: Settings = {
  sound: true,
  vibrate: true,
  speed: 'normal',
  hints: true,
  theme: 'system',
};

const KEY = 'ten-thousand:settings';

export const loadSettings = (): Settings => load(KEY, DEFAULT_SETTINGS);
export const saveSettings = (s: Settings): void => save(KEY, s);

/** Milliseconds for the dice to tumble, for a computer to think, and to show a bust or a bank. */
export function timing(speed: Speed): { roll: number; think: number; hold: number } {
  switch (speed) {
    case 'relaxed':
      return { roll: 900, think: 1100, hold: 1900 };
    case 'fast':
      return { roll: 450, think: 380, hold: 900 };
    default:
      return { roll: 700, think: 750, hold: 1400 };
  }
}
