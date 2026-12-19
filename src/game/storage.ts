/** Per-map best scores and clears, kept in localStorage. */

const bestKey = (id: string) => `kakachu.best.${id}`;
const clearedKey = (id: string) => `kakachu.cleared.${id}`;

export function getBest(id: string): number {
  const value = Number(localStorage.getItem(bestKey(id)));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Saves the score if it beats the best; returns true for a new record. */
export function recordScore(id: string, score: number): boolean {
  if (score <= getBest(id)) return false;
  localStorage.setItem(bestKey(id), String(score));
  return true;
}

export function isCleared(id: string): boolean {
  return localStorage.getItem(clearedKey(id)) === '1';
}

export function markCleared(id: string): void {
  localStorage.setItem(clearedKey(id), '1');
}
