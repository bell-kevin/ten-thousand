/** Fair dice in the browser: crypto random numbers when available. */
export function cryptoRng(): number {
  try {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  } catch {
    return Math.random();
  }
}
