/** "HH:MM" (or "H:MM") → minutes since midnight, or null if the text isn't a valid time yet. */
export function toMinutes(time: string | undefined | null): number | null {
  const match = (time ?? '').trim().match(/^(\d{1,2})[:h](\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h < 24 && m < 60 ? h * 60 + m : null;
}

/** "9:05" / "9h05" → "09:05". Returns null when the text isn't a valid time. */
export function normalizeTime(time: string | undefined | null): string | null {
  const minutes = toMinutes(time);
  if (minutes === null) return null;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** Normalizes when valid, otherwise keeps what was typed (so half-typed input isn't lost). */
export function tidyTime(time: string) {
  return normalizeTime(time) ?? time.trim();
}

/**
 * Orders times by the clock, not by text ("9:00" before "10:00").
 * Missing or invalid times go last.
 */
export function compareTimes(a: string | undefined | null, b: string | undefined | null) {
  return (toMinutes(a) ?? Number.MAX_SAFE_INTEGER) - (toMinutes(b) ?? Number.MAX_SAFE_INTEGER);
}

/** Problem with a start/end pair, or null when it's fine. */
export function rangeProblem(start: string, end: string, { allowOvernight = false } = {}) {
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (s === null || e === null) return 'Use o formato HH:MM, por exemplo 08:00.';
  if (!allowOvernight && e <= s) return 'O término precisa ser depois do início.';
  return null;
}

/** Where an "end" picker starts: one hour after the start (same day), if there is one. */
export function oneHourAfter(start: string) {
  const minutes = toMinutes(start);
  if (minutes === null) return undefined;
  const end = Math.min(minutes + 60, 23 * 60 + 59);
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}
