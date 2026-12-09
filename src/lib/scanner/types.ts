// Shared types of the on-device timetable reader.
// Stages: acquire → preprocess → OCR → layout → extract → sanitize → human review.

import type { ClassEvent, Weekday } from '../schedule-model';

export type Rect = { left: number; top: number; right: number; bottom: number };
export type OcrWord = { text: string; frame: Rect; confidence?: number };
export type OcrLine = OcrWord & { elements?: OcrWord[] };
/** A straight line drawn in the image. `pos` is y for horizontal lines, x for vertical ones. */
export type Ruling = { pos: number; start: number; end: number };

/** Output of stage 3 (OCR) in a plain shape the rest of the pipeline can test without a phone. */
export type PageScan = {
  width: number;
  height: number;
  lines: OcrLine[];
  rulings: { horizontal: Ruling[]; vertical: Ruling[] };
};

/** A text box with derived geometry. Coordinates are pixels of the preprocessed image. */
export type Box = {
  text: string;
  /** Uppercase, accent-free, single-spaced: for matching only. */
  key: string;
  cx: number;
  cy: number;
  frame: Rect;
  /** 0..1. Missing confidence (e.g. older OCR) counts as fairly sure. */
  confidence: number;
};

export type ReviewField = 'title' | 'weekday' | 'start' | 'end' | 'location' | 'professor';

/** Stage 5 output: one class slot as read from the image, before cleanup. */
export type RawClass = {
  weekday: Weekday;
  start: string;
  end: string;
  /** Index range of grid rows; used to merge back-to-back slots. -1 when not from a grid. */
  rowStart: number;
  rowEnd: number;
  subject: string;
  room?: string;
  group?: string;
  professor?: string;
  confidence: Partial<Record<ReviewField, number>>;
};

export type LegendEntry = { abbr: string; code?: string; name?: string; professor?: string };

/** Stage 6 output, shown in the review screen (stage 7). */
export type DraftClass = Omit<ClassEvent, 'id'> & {
  id: string;
  /** Fields the user should double-check (low OCR confidence, fuzzy match, failed checks). */
  uncertain: ReviewField[];
  /** Human-readable problems, e.g. a time conflict. */
  issues: string[];
};

export type ScanOutcome = {
  classes: DraftClass[];
  warnings: string[];
  layout: 'grid' | 'list' | 'none';
  stats: { lines: number; rulings: number; usedRulings: boolean };
};
