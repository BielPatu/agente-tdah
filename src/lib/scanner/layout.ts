// Stage 4 — layout detection. Finds the timetable grid: weekday columns, time rows, cell
// boundaries and merged cells. Uses the table's ruling lines when the image has them and
// falls back to text positions alone (e.g. borderless tables or iOS, where lines aren't detected).

import { WEEKDAYS, type Weekday } from '../schedule-model';
import {
  boxHeight,
  fromMinutes,
  isRoom,
  matchGroup,
  matchSingleTime,
  matchTimeRange,
  matchWeekday,
  median,
  minutesOf,
  toBox,
} from './text';
import type { Box, OcrLine, PageScan, Ruling } from './types';

export type GridColumn = { weekday: Weekday; cx: number; x0: number; x1: number; confidence: number };
export type GridRow = {
  start: string;
  end: string;
  cy: number;
  y0: number;
  y1: number;
  confidence: number;
};
/** A visual cell: one column, one or more rows (merged cell / rowspan). */
export type GridCell = { column: number; rowStart: number; rowEnd: number; boxes: Box[] };

export type Grid = {
  columns: GridColumn[];
  rows: GridRow[];
  cells: GridCell[];
  usedRulings: boolean;
  warnings: string[];
};

type WeekdayHit = { weekday: Weekday; box: Box };

// ---------- header ----------

function findWeekdayHits(lines: OcrLine[]): WeekdayHit[] {
  const hits: WeekdayHit[] = [];
  for (const line of lines) {
    const weekday = matchWeekday(line.text);
    if (weekday) {
      hits.push({ weekday, box: toBox(line) });
      continue;
    }
    // Several headers glued into one OCR line: look at the words.
    for (const element of line.elements ?? []) {
      const w = matchWeekday(element.text);
      if (w) hits.push({ weekday: w, box: toBox(element) });
    }
  }
  return hits;
}

/** The header is the horizontal band holding the most distinct weekdays (topmost on ties). */
function findHeader(hits: WeekdayHit[]) {
  if (!hits.length) return null;
  const tolerance = Math.max(8, median(hits.map((h) => boxHeight(h.box))));
  let best: WeekdayHit[] = [];
  let bestDistinct = 0;
  for (const anchor of hits) {
    const band = hits.filter((h) => Math.abs(h.box.cy - anchor.box.cy) <= tolerance);
    const distinct = new Set(band.map((h) => h.weekday)).size;
    if (distinct > bestDistinct || (distinct === bestDistinct && anchor.box.cy < best[0].box.cy)) {
      best = band;
      bestDistinct = distinct;
    }
  }
  const byDay = new Map<Weekday, WeekdayHit>();
  for (const hit of [...best].sort((a, b) => a.box.cx - b.box.cx)) {
    if (!byDay.has(hit.weekday)) byDay.set(hit.weekday, hit);
  }
  const found = [...byDay.values()].sort((a, b) => a.box.cx - b.box.cx);
  // Columns must read left-to-right in weekday order; drop hits that break the order.
  const ordered: WeekdayHit[] = [];
  for (const hit of found) {
    const last = ordered[ordered.length - 1];
    if (!last || WEEKDAYS.indexOf(hit.weekday) > WEEKDAYS.indexOf(last.weekday)) ordered.push(hit);
  }
  return {
    columns: ordered.map((h) => ({ weekday: h.weekday, cx: h.box.cx, confidence: h.box.confidence })),
    cy: median(best.map((h) => h.box.cy)),
    bottom: Math.max(...best.map((h) => h.box.frame.bottom)),
    lineHeight: median(best.map((h) => boxHeight(h.box))),
  };
}

type HeaderColumn = { weekday: Weekday; cx: number; confidence: number };

/** Missing header between two found ones (e.g. 2ª, 3ª, 5ª): place it evenly in between. */
function fillMissingColumns(columns: HeaderColumn[]): HeaderColumn[] {
  const result: HeaderColumn[] = [];
  columns.forEach((current, i) => {
    result.push(current);
    const next = columns[i + 1];
    if (!next) return;
    const a = WEEKDAYS.indexOf(current.weekday);
    const b = WEEKDAYS.indexOf(next.weekday);
    for (let k = 1; k < b - a; k += 1) {
      result.push({
        weekday: WEEKDAYS[a + k],
        cx: current.cx + ((next.cx - current.cx) * k) / (b - a),
        confidence: 0.6,
      });
    }
  });
  return result;
}

function columnSpacing(columns: { cx: number }[]) {
  if (columns.length < 2) return 200;
  return median(columns.slice(1).map((c, i) => c.cx - columns[i].cx));
}

/** Missing first/last header but text where that column would be: add it one column away. */
function extendEdgeColumns(columns: HeaderColumn[], spacing: number, gridLeft: number, boxes: Box[]) {
  const result = [...columns];
  const hasTextNear = (cx: number) => boxes.some((box) => Math.abs(box.cx - cx) <= spacing / 2);
  for (;;) {
    const first = result[0];
    const index = WEEKDAYS.indexOf(first.weekday);
    const cx = first.cx - spacing;
    if (index === 0 || cx - spacing / 2 < gridLeft - spacing * 0.2 || !hasTextNear(cx)) break;
    result.unshift({ weekday: WEEKDAYS[index - 1], cx, confidence: 0.5 });
  }
  for (;;) {
    const last = result[result.length - 1];
    const index = WEEKDAYS.indexOf(last.weekday);
    const cx = last.cx + spacing;
    if (index === WEEKDAYS.length - 1 || !hasTextNear(cx)) break;
    result.push({ weekday: WEEKDAYS[index + 1], cx, confidence: 0.5 });
  }
  return result;
}

// ---------- time rows ----------

type TimeMark = { start: string; end: string; cy: number; right: number; confidence: number };

function findTimeMarks(boxes: Box[], headerBottom: number, leftLimit: number, warnings: string[]) {
  const candidates = boxes.filter((box) => box.cy > headerBottom && box.cx < leftLimit);

  const ranges: TimeMark[] = [];
  for (const box of candidates) {
    const range = matchTimeRange(box.text);
    if (range) {
      ranges.push({ ...range, cy: box.cy, right: box.frame.right, confidence: box.confidence });
    }
  }
  if (ranges.length) return dedupeMarks(ranges);

  // Start and end stacked in the same cell ("08:00" above "08:50"), or only start times.
  const singles = candidates
    .map((box) => {
      const time = matchSingleTime(box.text);
      return time ? { time, box } : null;
    })
    .filter((s): s is { time: string; box: Box } => s !== null)
    .sort((a, b) => a.box.cy - b.box.cy);
  if (!singles.length) return [];

  const lineHeight = median(singles.map((s) => boxHeight(s.box)));
  const marks: TimeMark[] = [];
  const used = new Set<number>();
  singles.forEach((s, i) => {
    if (used.has(i)) return;
    const next = singles[i + 1];
    const stacked =
      next &&
      next.box.cy - s.box.cy <= lineHeight * 1.8 &&
      minutesOf(next.time) > minutesOf(s.time) &&
      minutesOf(next.time) - minutesOf(s.time) <= 240;
    if (stacked) {
      used.add(i + 1);
      marks.push({
        start: s.time,
        end: next.time,
        cy: (s.box.cy + next.box.cy) / 2,
        right: Math.max(s.box.frame.right, next.box.frame.right),
        confidence: Math.min(s.box.confidence, next.box.confidence),
      });
    } else {
      marks.push({ start: s.time, end: '', cy: s.box.cy, right: s.box.frame.right, confidence: s.box.confidence });
    }
  });

  // Only start times printed: each row ends where the next one starts.
  if (marks.some((m) => !m.end)) {
    const durations = marks
      .slice(1)
      .map((m, i) => minutesOf(m.start) - minutesOf(marks[i].start))
      .filter((d) => d > 0);
    const typical = median(durations) || 50;
    marks.forEach((m, i) => {
      if (m.end) return;
      const next = marks[i + 1];
      m.end =
        next && minutesOf(next.start) > minutesOf(m.start) ? next.start : fromMinutes(minutesOf(m.start) + typical);
      m.confidence = Math.min(m.confidence, 0.6);
    });
    warnings.push('A grade só mostra o horário de início; confira os horários de término.');
  }
  return dedupeMarks(marks);
}

function dedupeMarks(marks: TimeMark[]) {
  const sorted = [...marks].sort((a, b) => a.cy - b.cy);
  return sorted.filter((m, i) => i === 0 || m.start !== sorted[i - 1].start);
}

// ---------- ruling lines ----------

/** Groups segments at (almost) the same position; long total length = a real table line. */
function clusterRulings(segments: Ruling[], tolerance = 6) {
  const sorted = [...segments].sort((a, b) => a.pos - b.pos);
  const clusters: { pos: number; segments: Ruling[] }[] = [];
  for (const segment of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && segment.pos - last.pos <= tolerance) {
      last.segments.push(segment);
      last.pos = median(last.segments.map((s) => s.pos));
    } else {
      clusters.push({ pos: segment.pos, segments: [segment] });
    }
  }
  return clusters;
}

function coverage(segments: Ruling[], from: number, to: number) {
  if (to <= from) return 0;
  const parts = segments
    .map((s) => [Math.max(s.start, from), Math.min(s.end, to)] as const)
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let covered = 0;
  let cursor = from;
  for (const [a, b] of parts) {
    if (b <= cursor) continue;
    covered += b - Math.max(a, cursor);
    cursor = b;
  }
  return covered / (to - from);
}

// ---------- main ----------

export function detectGrid(scan: PageScan): Grid | null {
  const warnings: string[] = [];
  const lines = scan.lines.filter((line) => line.text.trim());
  const header = findHeader(findWeekdayHits(lines));
  if (!header || header.columns.length < 2) return null;

  const boxes = lines.map(toBox);
  const headerColumns = fillMissingColumns(header.columns);
  const spacing = columnSpacing(headerColumns);

  const marks = findTimeMarks(boxes, header.bottom, headerColumns[0].cx - spacing / 2, warnings);
  if (!marks.length) return null;

  const markGap = median(marks.slice(1).map((m, i) => m.cy - marks[i].cy)) || header.lineHeight * 4;
  const timeRight = Math.max(...marks.map((m) => m.right));
  const gridTop = Math.max(header.bottom, marks[0].cy - markGap / 2);
  const gridBottom = marks[marks.length - 1].cy + markGap / 2;
  const contentBoxes = boxes.filter(
    (box) => box.cy >= gridTop && box.cy <= gridBottom && box.frame.left >= timeRight,
  );
  const headerCols = extendEdgeColumns(headerColumns, spacing, timeRight, contentBoxes);

  // Vertical table lines are the ones crossing the header band.
  const verticals = clusterRulings(scan.rulings.vertical).filter((cluster) =>
    cluster.segments.some((s) => s.start <= header.cy + 2 && s.end >= header.bottom),
  );
  const tableLeft = headerCols[0].cx - spacing;
  const tableRight = headerCols[headerCols.length - 1].cx + spacing;
  const horizontals = clusterRulings(scan.rulings.horizontal).filter(
    (cluster) =>
      cluster.pos > header.cy &&
      cluster.segments.some((s) => s.end > tableLeft && s.start < tableRight && s.end - s.start >= spacing * 0.5),
  );
  const usedRulings = verticals.length >= 2 && horizontals.length >= 2;

  // Columns: between the vertical lines around each header, else halfway to the neighbors.
  const xs = verticals.map((v) => v.pos);
  const columns: GridColumn[] = headerCols.map((col, i) => {
    const prev = headerCols[i - 1];
    const next = headerCols[i + 1];
    let x0 = prev ? (prev.cx + col.cx) / 2 : col.cx - spacing / 2;
    let x1 = next ? (next.cx + col.cx) / 2 : col.cx + spacing / 2;
    if (usedRulings) {
      const left = xs.filter((x) => x < col.cx && x > col.cx - spacing).pop();
      const right = xs.find((x) => x > col.cx && x < col.cx + spacing);
      if (left !== undefined) x0 = left;
      if (right !== undefined) x1 = right;
    }
    return { ...col, x0, x1 };
  });

  // Rows: between the horizontal lines around each time mark, else halfway to the neighbors.
  const ys = horizontals.map((h) => h.pos);
  const rows: GridRow[] = marks.map((mark, i) => {
    const prev = marks[i - 1];
    const next = marks[i + 1];
    let y0 = prev ? (prev.cy + mark.cy) / 2 : Math.max(header.bottom, mark.cy - markGap / 2);
    let y1 = next ? (next.cy + mark.cy) / 2 : mark.cy + markGap / 2;
    if (usedRulings) {
      const top = ys.filter((y) => y < mark.cy && y > mark.cy - markGap).pop();
      const bottom = ys.find((y) => y > mark.cy && y < mark.cy + markGap);
      if (top !== undefined) y0 = top;
      if (bottom !== undefined) y1 = bottom;
    }
    return { start: mark.start, end: mark.end, cy: mark.cy, y0, y1, confidence: mark.confidence };
  });

  // Is there a drawn border between row r and r+1 inside column c? null = can't tell.
  const separated = (c: number, r: number): boolean | null => {
    if (!usedRulings) return null;
    const a = rows[r];
    const b = rows[r + 1];
    if (Math.abs(a.y1 - b.y0) > 6) return true;
    const near = horizontals.filter((h) => Math.abs(h.pos - a.y1) <= 6).flatMap((h) => h.segments);
    const { x0, x1 } = columns[c];
    const inset = (x1 - x0) * 0.1;
    return coverage(near, x0 + inset, x1 - inset) >= 0.5;
  };

  // Put every text box inside the table into its (column, row).
  const tableTop = rows[0].y0;
  const tableBottom = rows[rows.length - 1].y1;
  const firstX = columns[0].x0;
  const lastX = columns[columns.length - 1].x1;
  const columnOf = (x: number) => columns.findIndex((c) => x >= c.x0 && x < c.x1);
  const rowOf = (y: number) => rows.findIndex((r) => y >= r.y0 && y < r.y1);
  const slots = new Map<string, Box[]>();
  const place = (box: Box) => {
    if (box.cy < tableTop || box.cy > tableBottom || box.cx < firstX || box.cx > lastX) return;
    if (matchWeekday(box.text)) return;
    const c = columnOf(box.cx);
    const r = rowOf(box.cy);
    if (c < 0 || r < 0) return;
    const id = `${c}:${r}`;
    slots.set(id, [...(slots.get(id) ?? []), box]);
  };
  for (const line of lines) {
    const box = toBox(line);
    const spansColumns =
      columnOf(box.frame.left + 2) !== columnOf(box.frame.right - 2) && (line.elements?.length ?? 0) > 1;
    // OCR glued text from neighboring cells into one line: place each word on its own.
    if (spansColumns) line.elements!.forEach((element) => place(toBox(element)));
    else place(box);
  }

  // A merged cell's text is centered, so it may straddle the missing border: the lower part
  // then holds only room/group lines. A part with its own subject is a separate class.
  const hasOwnSubject = (c: number, r: number) =>
    (slots.get(`${c}:${r}`) ?? []).some(
      (box) => !isRoom(box.text) && !matchGroup(box.text) && /[A-Za-zÀ-ú]{2,}/.test(box.text),
    );

  // Build visual cells, joining the rows of merged cells (no border between them).
  const cells: GridCell[] = [];
  columns.forEach((_, c) => {
    let r = 0;
    while (r < rows.length) {
      let boxesHere = slots.get(`${c}:${r}`);
      if (!boxesHere) {
        r += 1;
        continue;
      }
      let end = r;
      while (end + 1 < rows.length && separated(c, end) === false && !hasOwnSubject(c, end + 1)) {
        boxesHere = [...boxesHere, ...(slots.get(`${c}:${end + 1}`) ?? [])];
        end += 1;
      }
      // Merged cell whose text sits in the lower part: extend upwards over empty rows.
      let start = r;
      while (start - 1 >= 0 && separated(c, start - 1) === false && !slots.has(`${c}:${start - 1}`)) {
        const claimed = cells.some((cell) => cell.column === c && cell.rowEnd >= start - 1);
        if (claimed) break;
        start -= 1;
      }
      cells.push({ column: c, rowStart: start, rowEnd: end, boxes: boxesHere });
      r = end + 1;
    }
  });

  return { columns, rows, cells, usedRulings, warnings };
}
