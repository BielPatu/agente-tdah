/** Local calendar date as "YYYY-MM-DD". */
export function toISODate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Local midnight `days` after `date` (negative goes back). */
export function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** "YYYY-MM-DD" → local midnight of that day. */
export function fromISODate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/**
 * Parses what the user typed as a due date: "hoje", "amanhã", "12/11", "12/11/26" or "12/11/2026".
 * Returns "YYYY-MM-DD", or null when the text isn't a valid date.
 */
export function parseDueInput(text: string, now = new Date()): string | null {
  const value = text.trim().toLowerCase();
  if (value === 'hoje') return toISODate(now);
  if (value === 'amanhã' || value === 'amanha') return toISODate(addDays(now, 1));

  const match = value.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  let year = match[3] ? Number(match[3]) : now.getFullYear();
  if (year < 100) year += 2000;

  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return toISODate(date);
}

/** "YYYY-MM-DD" → "dd/mm/aaaa", for editing. */
export function formatDueInput(iso: string) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Deadline text: "Hoje às 23:59", or just "Hoje" without a time. */
export function formatDeadline(iso: string, time?: string, now = new Date()) {
  const day = formatDueLabel(iso, now);
  return time ? `${day} às ${time}` : day;
}

/** "YYYY-MM-DD" → "Hoje", "Amanhã", "Ontem" or "12 nov". */
export function formatDueLabel(iso: string, now = new Date()) {
  if (iso === toISODate(now)) return 'Hoje';
  if (iso === toISODate(addDays(now, 1))) return 'Amanhã';
  if (iso === toISODate(addDays(now, -1))) return 'Ontem';
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const label = date
    .toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
    .replace('.', '')
    .replace(' de ', ' ');
  return y === now.getFullYear() ? label : `${label} ${y}`;
}
