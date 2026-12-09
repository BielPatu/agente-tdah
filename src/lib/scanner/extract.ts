// Stage 5 — academic data extraction. Turns grid cells (or list rows) into class slots with
// subject, room, class group, professor and per-field confidence, and reads the legend.

import type { Weekday } from '../schedule-model';
import type { Grid } from './layout';
import {
  boxHeight,
  cleanText,
  isRoom,
  matchGroup,
  matchProfessor,
  matchTimeRange,
  matchWeekday,
  median,
  normalizeKey,
  toBox,
} from './text';
import type { Box, LegendEntry, OcrLine, RawClass } from './types';

// ---------- cells ----------

/** Joins boxes that sit on the same visual line (words split across columns get rejoined). */
function toTextLines(boxes: Box[]) {
  const tolerance = Math.max(4, median(boxes.map(boxHeight)) * 0.5);
  const sorted = [...boxes].sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  const lines: Box[][] = [];
  for (const box of sorted) {
    const line = lines.find((l) => Math.abs(l[0].cy - box.cy) <= tolerance);
    if (line) line.push(box);
    else lines.push([box]);
  }
  return lines.map((parts) => {
    const ordered = parts.sort((a, b) => a.cx - b.cx);
    return {
      text: cleanText(ordered.map((p) => p.text).join(' ')),
      confidence: Math.min(...ordered.map((p) => p.confidence)),
    };
  });
}

type CellContent = {
  subject: string;
  subjectConfidence: number;
  room?: string;
  roomConfidence?: number;
  group?: string;
  professor?: string;
  professorConfidence?: number;
};

export function readCell(boxes: Box[]): CellContent | null {
  const subject: string[] = [];
  let subjectConfidence = 1;
  const content: Omit<CellContent, 'subject' | 'subjectConfidence'> = {};
  for (const line of toTextLines(boxes)) {
    if (!line.text || matchTimeRange(line.text)) continue;
    const group = matchGroup(line.text);
    const professor = matchProfessor(line.text);
    if (group) {
      content.group ??= group;
    } else if (professor) {
      content.professor ??= professor;
      content.professorConfidence ??= line.confidence;
    } else if (isRoom(line.text)) {
      content.room ??= line.text;
      content.roomConfidence ??= line.confidence;
    } else if (/[A-Za-zÀ-ú]{2,}/.test(line.text)) {
      subject.push(line.text);
      subjectConfidence = Math.min(subjectConfidence, line.confidence);
    }
  }
  if (!subject.length) return null;
  return { subject: subject.join(' '), subjectConfidence, ...content };
}

export function extractFromGrid(grid: Grid): RawClass[] {
  const result: RawClass[] = [];
  const contents = grid.cells.map((cell) => ({ cell, content: readCell(cell.boxes) }));

  contents.forEach(({ cell, content }, i) => {
    if (!content) return;
    let rowEnd = cell.rowEnd;
    // Text-only layouts: a merged cell's text can straddle a row line, leaving room/group
    // (but no subject) in the row below. Pull that piece back into this class.
    const below = contents.find(
      (other, j) =>
        j !== i && other.cell.column === cell.column && other.cell.rowStart === cell.rowEnd + 1,
    );
    if (!grid.usedRulings && below && !below.content && !content.room && !content.group) {
      const extra = toTextLines(below.cell.boxes);
      for (const line of extra) {
        const group = matchGroup(line.text);
        if (group) content.group ??= group;
        else if (isRoom(line.text)) {
          content.room ??= line.text;
          content.roomConfidence ??= line.confidence;
        }
      }
      if (content.room || content.group) rowEnd = below.cell.rowEnd;
    }

    const column = grid.columns[cell.column];
    const first = grid.rows[cell.rowStart];
    const last = grid.rows[rowEnd];
    result.push({
      weekday: column.weekday,
      start: first.start,
      end: last.end,
      rowStart: cell.rowStart,
      rowEnd,
      subject: content.subject,
      room: content.room,
      group: content.group,
      professor: content.professor,
      confidence: {
        title: content.subjectConfidence,
        weekday: column.confidence,
        start: first.confidence,
        end: last.confidence,
        location: content.roomConfidence,
        professor: content.professorConfidence,
      },
    });
  });
  return result;
}

// ---------- list layouts ----------

/**
 * Fallback for prints that aren't a grid: either day headings followed by "08:00 - 09:40 Subject"
 * lines, or one row per class ("Segunda | 08:00-09:40 | Cálculo | Sala 3").
 */
export function extractFromList(lines: OcrLine[]): RawClass[] {
  const boxes = lines.map(toBox).filter((b) => b.text);
  if (!boxes.length) return [];
  const tolerance = Math.max(4, median(boxes.map(boxHeight)) * 0.6);
  const sorted = [...boxes].sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  const rows: Box[][] = [];
  for (const box of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].cy - box.cy) <= tolerance) row.push(box);
    else rows.push([box]);
  }

  const result: RawClass[] = [];
  let currentDay: Weekday | null = null;
  let dayConfidence = 0.9;
  rows.forEach((row, index) => {
    const parts = row.sort((a, b) => a.cx - b.cx);
    let rowDay: Weekday | null = null;
    let time: { start: string; end: string; confidence: number } | null = null;
    const rest: Box[] = [];
    for (const part of parts) {
      let text = part.text;
      // "Quarta 13:30-15:10 Física" / "Segunda-feira": a weekday word at the start of the text.
      if (!rowDay) {
        const whole = matchWeekday(text);
        const [first, ...others] = text.split(' ');
        const leading = whole ? null : matchWeekday(first.replace(/[,:|]$/, ''));
        if (whole) {
          rowDay = whole;
          dayConfidence = part.confidence;
          continue;
        }
        if (leading) {
          rowDay = leading;
          dayConfidence = part.confidence;
          text = others.join(' ');
        }
      }
      const range: ReturnType<typeof matchTimeRange> = time ? null : matchTimeRange(text);
      if (range) {
        time = { start: range.start, end: range.end, confidence: part.confidence };
        text = range.rest;
      }
      if (text) rest.push({ ...part, text, key: normalizeKey(text) });
    }
    if (rowDay && !time) {
      currentDay = rowDay;
      return;
    }
    const day = rowDay ?? currentDay;
    if (!time || !day) return;

    let content = readCell(rest);
    // The line below may hold the subject ("08:00 - 09:40" / "Cálculo I") or just the room.
    const next = rows[index + 1];
    const nextIsDetail = next && !next.some((b) => matchTimeRange(b.text) || matchWeekday(b.text));
    if (nextIsDetail) {
      const below = readCell(next);
      if (!content) content = below;
      else if (!below) {
        const extra = readCell([...rest, ...next]);
        if (extra) content = { ...extra, subject: content.subject, subjectConfidence: content.subjectConfidence };
      }
    }
    if (!content) return;
    result.push({
      weekday: day,
      start: time.start,
      end: time.end,
      rowStart: -1,
      rowEnd: -1,
      subject: content.subject,
      room: content.room,
      group: content.group,
      professor: content.professor,
      confidence: {
        title: content.subjectConfidence,
        weekday: dayConfidence,
        start: time.confidence,
        end: time.confidence,
        location: content.roomConfidence,
        professor: content.professorConfidence,
      },
    });
  });
  return result;
}

// ---------- legend ----------

const SEPARATOR_RE = /\s+[-–—]\s+/;

/** "PROJ PRÁT - TADS.22 - Projeto e Prática I - Bruno ..." → abbr, code, name, professor. */
export function parseLegendLine(text: string): LegendEntry | null {
  const parts = cleanText(text)
    .split(SEPARATOR_RE)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 3) {
    const [abbr, second, ...rest] = parts;
    if (/\d/.test(second) && !/\s/.test(second)) {
      return { abbr, code: second, name: rest[0], professor: rest.slice(1).join(' - ') || undefined };
    }
    return { abbr, name: second, professor: rest.join(' - ') || undefined };
  }
  // "CALC1: Cálculo I"
  const colon = cleanText(text).match(/^([A-ZÀ-Ú0-9][A-ZÀ-Ú0-9 .]{0,14}?)\s*[:=]\s+(.{4,})$/);
  if (colon && /[a-zà-ú]/.test(colon[2])) return { abbr: colon[1], name: colon[2] };
  return null;
}

export function readLegend(lines: OcrLine[]): LegendEntry[] {
  const boxes = lines.map(toBox).sort((a, b) => a.cy - b.cy);
  const entries: { entry: LegendEntry; box: Box }[] = [];
  for (const box of boxes) {
    const entry = parseLegendLine(box.text);
    if (entry) {
      entries.push({ entry, box });
      continue;
    }
    // A long professor name wrapped to the next line.
    const last = entries[entries.length - 1];
    if (
      last &&
      last.entry.professor &&
      box.cy - last.box.cy <= boxHeight(last.box) * 1.8 &&
      box.frame.left >= last.box.frame.left - 10 &&
      /^[A-ZÀ-Ú][a-zà-ú]/.test(box.text) &&
      box.text.split(' ').length <= 4
    ) {
      last.entry.professor = `${last.entry.professor} ${box.text}`;
    }
  }
  return entries.map((e) => e.entry);
}
