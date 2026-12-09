// Stage 6 — sanitization and validation. Unifies OCR variants of the same subject, fills in
// names/professors from the legend (fuzzy), merges back-to-back slots, validates times and
// flags conflicts. Every doubt becomes an `uncertain` field for the review screen.

import { isContinuation, WEEKDAYS } from '../schedule-model';
import { cleanText, minutesOf, normalizeKey, similarity } from './text';
import type { DraftClass, LegendEntry, RawClass, ReviewField } from './types';

/** Below this OCR confidence a field is shown as "confira". */
export const CONFIDENCE_THRESHOLD = 0.7;
/** Two subject texts this similar are treated as OCR variants of the same subject. */
const VARIANT_SIMILARITY = 0.8;
/** Minimum similarity to accept a legend entry for a cell abbreviation. */
const LEGEND_SIMILARITY = 0.75;

const EARLIEST = 5 * 60;
const MIN_DURATION = 10;
const MAX_DURATION = 6 * 60;

type Working = RawClass & { uncertain: Set<ReviewField>; issues: string[]; code?: string; title: string };

/** Picks one spelling per subject: the most frequent, then the most confident. */
function canonicalizeSubjects(classes: RawClass[]) {
  const groups: { canonical: string; variants: Map<string, { count: number; confidence: number }> }[] = [];
  for (const item of classes) {
    const group = groups.find((g) => similarity(g.canonical, item.subject) >= VARIANT_SIMILARITY);
    const target = group ?? { canonical: item.subject, variants: new Map() };
    if (!group) groups.push(target);
    const seen = target.variants.get(item.subject) ?? { count: 0, confidence: 0 };
    target.variants.set(item.subject, {
      count: seen.count + 1,
      confidence: Math.max(seen.confidence, item.confidence.title ?? 0),
    });
  }
  const canonicalOf = new Map<string, string>();
  for (const group of groups) {
    const [best] = [...group.variants.entries()].sort(
      (a, b) => b[1].count - a[1].count || b[1].confidence - a[1].confidence,
    );
    for (const variant of group.variants.keys()) canonicalOf.set(variant, best[0]);
  }
  return canonicalOf;
}

function findLegend(subject: string, legend: LegendEntry[]) {
  const key = normalizeKey(subject);
  const exact = legend.find((entry) => normalizeKey(entry.abbr) === key);
  if (exact) return { entry: exact, score: 1 };
  let best: { entry: LegendEntry; score: number } | null = null;
  for (const entry of legend) {
    const score = Math.max(similarity(entry.abbr, subject), entry.name ? similarity(entry.name, subject) : 0);
    if (score >= LEGEND_SIMILARITY && (!best || score > best.score)) best = { entry, score };
  }
  return best;
}

function overlaps(a: { start: string; end: string }, b: { start: string; end: string }) {
  return minutesOf(a.start) < minutesOf(b.end) && minutesOf(b.start) < minutesOf(a.end);
}

export function sanitize(raw: RawClass[], legend: LegendEntry[]): { classes: DraftClass[]; warnings: string[] } {
  const warnings: string[] = [];
  const canonicalOf = canonicalizeSubjects(raw);

  // 1. Normalize + legend.
  const items: Working[] = raw.map((item) => {
    const subject = canonicalOf.get(item.subject) ?? item.subject;
    const uncertain = new Set<ReviewField>();
    for (const field of Object.keys(item.confidence) as ReviewField[]) {
      const value = item.confidence[field];
      if (value !== undefined && value < CONFIDENCE_THRESHOLD) uncertain.add(field);
    }
    const match = findLegend(subject, legend);
    // An exact legend hit replaces a shaky OCR'd abbreviation with the printed full name.
    if (match?.score === 1) uncertain.delete('title');
    else if (match) uncertain.add('title');
    return {
      ...item,
      subject,
      title: cleanText(match?.entry.name ?? subject),
      professor: item.professor ?? match?.entry.professor,
      code: match?.entry.code,
      room: item.room ? cleanText(item.room) : undefined,
      uncertain,
      issues: [],
    };
  });

  // 2. Merge back-to-back slots of the same class (same day, subject and room).
  const sorted = items.sort(
    (a, b) =>
      WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday) || minutesOf(a.start) - minutesOf(b.start),
  );
  const merged: Working[] = [];
  for (const item of sorted) {
    const last = merged[merged.length - 1];
    // Consecutive periods of the same subject on the same day = one class, from the start of
    // the first to the end of the last (one notification instead of one per period).
    const sameSubject =
      last &&
      last.weekday === item.weekday &&
      (normalizeKey(last.subject) === normalizeKey(item.subject) || normalizeKey(last.title) === normalizeKey(item.title));
    const nextRow = sameSubject && item.rowStart >= 0 && item.rowStart === last.rowEnd + 1;
    if (last && sameSubject && (nextRow || isContinuation(last, item))) {
      if (minutesOf(item.end) > minutesOf(last.end)) last.end = item.end;
      last.rowEnd = Math.max(last.rowEnd, item.rowEnd);
      item.uncertain.forEach((field) => last.uncertain.add(field === 'start' ? 'end' : field));
      last.group ??= item.group;
      last.professor ??= item.professor;
      if (item.room && normalizeKey(item.room) !== normalizeKey(last.room ?? '')) {
        last.room = last.room ? `${last.room} / ${item.room}` : item.room;
      }
      continue;
    }
    // Same class read twice (e.g. a duplicated OCR line).
    const duplicate = merged.find(
      (m) =>
        m.weekday === item.weekday &&
        m.start === item.start &&
        m.end === item.end &&
        normalizeKey(m.subject) === normalizeKey(item.subject),
    );
    if (!duplicate) merged.push(item);
  }

  // 3. Validate times.
  for (const item of merged) {
    const duration = minutesOf(item.end) - minutesOf(item.start);
    if (duration < MIN_DURATION || duration > MAX_DURATION) {
      item.uncertain.add('start');
      item.uncertain.add('end');
      item.issues.push('Duração fora do comum; confira os horários.');
    }
    if (minutesOf(item.start) < EARLIEST) {
      item.uncertain.add('start');
      item.issues.push('Horário de início muito cedo; confira.');
    }
    if (item.title.length < 3) item.uncertain.add('title');
  }

  // 4. Conflicts: two different classes at the same time on the same day.
  for (let i = 0; i < merged.length; i += 1) {
    for (let j = i + 1; j < merged.length; j += 1) {
      const a = merged[i];
      const b = merged[j];
      if (a.weekday !== b.weekday || !overlaps(a, b)) continue;
      a.issues.push(`Conflito de horário com ${b.title}.`);
      b.issues.push(`Conflito de horário com ${a.title}.`);
      a.uncertain.add('start');
      b.uncertain.add('start');
    }
  }

  const uncertainCount = merged.filter((m) => m.uncertain.size || m.issues.length).length;
  if (uncertainCount) {
    warnings.push(
      uncertainCount === 1
        ? '1 aula tem campos para conferir (marcados em amarelo).'
        : `${uncertainCount} aulas têm campos para conferir (marcados em amarelo).`,
    );
  }
  if (merged.length && !legend.length) {
    warnings.push('Sem legenda no print: os nomes aparecem como estão na grade. Toque para editar.');
  }

  const stamp = Date.now();
  const classes: DraftClass[] = merged.map((item, index) => {
    const notes = [item.group && `Turma ${item.group}`, item.code].filter(Boolean).join(' · ');
    return {
      id: `${stamp}-${index}`,
      title: item.title,
      weekday: item.weekday,
      start: item.start,
      end: item.end,
      location: item.room || undefined,
      professor: item.professor || undefined,
      notes: notes || undefined,
      source: 'print',
      uncertain: [...item.uncertain],
      issues: item.issues,
    };
  });
  return { classes, warnings };
}
