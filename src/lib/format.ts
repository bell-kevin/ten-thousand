/** 10000 -> "10,000" */
export const fmt = (n: number): string => n.toLocaleString('en-US');

/** "1 die" or "4 dice" */
export const diceWord = (n: number): string => `${n} ${n === 1 ? 'die' : 'dice'}`;

/** A colour for each seat, used for the player's badge. */
export const SEAT_COLORS = ['#2f7de1', '#e0483e', '#1f9d55', '#d9a400', '#8b5cf6', '#e0679e'];
