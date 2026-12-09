// Text helpers shared by the layout, extraction and sanitization stages. No AI: patterns,
// small dictionaries and edit distance.

import type { Weekday } from '../schedule-model';
import type { Box, OcrWord } from './types';

/** Uppercase, no accents, single spaces. For matching only, never shown to the user. */
export function normalizeKey(text: string) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Table borders often come back as "|" or "¦" glued to cell text. */
export function cleanText(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .replace(/^[|¦!_\s]+|[|¦!_\s]+$/g, '')
    .trim();
}

const DEFAULT_CONFIDENCE = 0.9;

export function toBox(word: OcrWord): Box {
  const { frame } = word;
  const text = cleanText(word.text);
  return {
    text,
    key: normalizeKey(text),
    cx: (frame.left + frame.right) / 2,
    cy: (frame.top + frame.bottom) / 2,
    frame,
    confidence: word.confidence ?? DEFAULT_CONFIDENCE,
  };
}

export function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function boxHeight(box: Box) {
  return box.frame.bottom - box.frame.top;
}

// ---------- fuzzy matching ----------

export function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current.push(Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost));
    }
    previous = current;
  }
  return previous[b.length];
}

/** 1 = same text, 0 = nothing in common. Compares normalized keys. */
export function similarity(a: string, b: string) {
  const x = normalizeKey(a);
  const y = normalizeKey(b);
  const longest = Math.max(x.length, y.length);
  return longest ? 1 - levenshtein(x, y) / longest : 1;
}

// ---------- weekdays ----------

const ORDINAL = String.raw`\s*[AOº°ª.*'"]?\s*`;
const FEIRA = String.raw`(\s*(-|–)?\s*(F|FEIRA|FEIRA\.))?`;

const WEEKDAY_PATTERNS: [Weekday, RegExp][] = [
  // "2ª-FEIRA", "2a feira", "2º-F": OCR reads ª as a, º, °, o, * or '.
  ['mon', new RegExp(`^2${ORDINAL}${FEIRA}\\.?$`)],
  ['tue', new RegExp(`^3${ORDINAL}${FEIRA}\\.?$`)],
  ['wed', new RegExp(`^4${ORDINAL}${FEIRA}\\.?$`)],
  ['thu', new RegExp(`^5${ORDINAL}${FEIRA}\\.?$`)],
  ['fri', new RegExp(`^6${ORDINAL}${FEIRA}\\.?$`)],
  ['mon', new RegExp(`^SEG(UNDA)?${FEIRA}\\.?$`)],
  ['tue', new RegExp(`^TER(CA)?${FEIRA}\\.?$`)],
  ['wed', new RegExp(`^QUA(RTA)?${FEIRA}\\.?$`)],
  ['thu', new RegExp(`^QUI(NTA)?${FEIRA}\\.?$`)],
  ['fri', new RegExp(`^SEX(TA)?${FEIRA}\\.?$`)],
  ['sat', /^SAB(ADO)?\.?$/],
  ['sun', /^DOM(INGO)?\.?$/],
  ['mon', /^MON(DAY)?\.?$/],
  ['tue', /^TUE(SDAY)?\.?$/],
  ['wed', /^WED(NESDAY)?\.?$/],
  ['thu', /^THU(RSDAY)?\.?$/],
  ['fri', /^FRI(DAY)?\.?$/],
  ['sat', /^SAT(URDAY)?\.?$/],
  ['sun', /^SUN(DAY)?\.?$/],
];

export function matchWeekday(text: string): Weekday | null {
  const key = normalizeKey(cleanText(text));
  if (!key || key.length > 14) return null;
  for (const [weekday, pattern] of WEEKDAY_PATTERNS) {
    if (pattern.test(key)) return weekday;
  }
  return null;
}

// ---------- times ----------

/**
 * OCR swaps look-alike characters inside numbers ("1B:3O" → "18:30"). Only applied to text that
 * is mostly digits, so subject names are never touched.
 */
export function fixDigits(text: string) {
  // Token by token, swapping characters 1:1 (callers rely on the length staying the same).
  return text.replace(/\S+/g, (token) => {
    const digits = (token.match(/\d/g) ?? []).length;
    const letters = (token.match(/[A-Za-z|]/g) ?? []).length;
    if (digits < 2 || letters > digits) return token;
    return token
      .replace(/[Oo]/g, '0')
      .replace(/[lI|]/g, '1')
      .replace(/S/g, '5')
      .replace(/B/g, '8')
      .replace(/Z/g, '2');
  });
}

const TIME = String.raw`(\d{1,2})\s*[:hH.]\s*(\d{2})`;
const SEPARATOR = String.raw`\s*(?:~|-|–|—|_|às|as|a|até|ate|to)?\s*`;
const RANGE_RE = new RegExp(`${TIME}${SEPARATOR}${TIME}`, 'i');
const SINGLE_RE = new RegExp(`^${TIME}$`);

export function toTime(h: string | number, m: string | number) {
  const hours = Number(h);
  const minutes = Number(m);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) {
    return null;
  }
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function minutesOf(time: string) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function fromMinutes(total: number) {
  const clamped = Math.max(0, Math.min(total, 23 * 60 + 59));
  return toTime(Math.floor(clamped / 60), clamped % 60)!;
}

export function matchTimeRange(text: string): { start: string; end: string; rest: string } | null {
  // Digit fixes only on the time part: "08:00 - 09:40 Cálculo I" must keep its subject intact.
  // fixDigits swaps characters 1:1, so match indexes still point into the original text.
  const match = text.match(RANGE_RE) ?? fixDigits(text).match(RANGE_RE);
  if (!match || match.index === undefined) return null;
  const start = toTime(match[1], match[2]);
  const end = toTime(match[3], match[4]);
  if (!start || !end || minutesOf(end) <= minutesOf(start)) return null;
  const outside = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;
  const rest = cleanText(outside.replace(/^[\s\-–|:]+|[\s\-–|:]+$/g, ''));
  return { start, end, rest };
}

export function matchSingleTime(text: string) {
  const match = normalizeKey(fixDigits(text)).match(SINGLE_RE);
  return match ? toTime(match[1], match[2]) : null;
}

// ---------- cell content ----------

const ROOM_RE =
  /^(LAB|LABORATORIO|SALA|SL|SA|S|AUD|AUDITORIO|BLOCO|BL|AULA|AMBIENTE|AMB|ANF|ANFITEATRO)\s*[-.:]?\s*\d{1,4}\s*[A-Z]?$|^[A-Z]{1,3}\s?-?\d{1,4}[A-Z]?$|^(SALA|LAB|BLOCO|BL)\b.{0,20}\d/;
const GROUP_RE = /^(TURMA\s*:?\s*)?(\d{4}\s*\.\s*\d+\s*\.\s*[A-Z0-9.]+)$|^TURMA\s*:?\s*\S+$/;
const PROFESSOR_RE = /^(PROF(A|ESSOR|ESSORA|\(A\))?|DOCENTE|DR|DRA)\.?\s*:?\s+/;

export function isRoom(text: string) {
  return ROOM_RE.test(normalizeKey(text));
}

export function matchGroup(text: string) {
  return GROUP_RE.test(normalizeKey(text))
    ? cleanText(text.replace(/^turma\s*:?\s*/i, '').replace(/\s*\.\s*/g, '.'))
    : null;
}

export function matchProfessor(text: string) {
  return PROFESSOR_RE.test(normalizeKey(text)) ? cleanText(text.replace(/^\S+\s*:?\s+/, '')) : null;
}
