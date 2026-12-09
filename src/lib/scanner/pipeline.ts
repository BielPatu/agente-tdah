// Stages 4–6 glued together. Pure TypeScript (no React Native imports), so the whole reading
// logic can be tested in Node with recorded OCR output.

import { extractFromGrid, extractFromList, readLegend } from './extract';
import { detectGrid } from './layout';
import { sanitize } from './sanitize';
import type { PageScan, ScanOutcome } from './types';

export function readTimetable(scan: PageScan): ScanOutcome {
  const lines = scan.lines.filter((line) => line.text.trim());
  const stats = {
    lines: lines.length,
    rulings: scan.rulings.horizontal.length + scan.rulings.vertical.length,
    usedRulings: false,
  };
  if (!lines.length) {
    return {
      classes: [],
      warnings: ['Não encontramos texto na imagem. Tente um print mais nítido.'],
      layout: 'none',
      stats,
    };
  }

  const legend = readLegend(lines);
  const grid = detectGrid(scan);
  if (grid) {
    stats.usedRulings = grid.usedRulings;
    const raw = extractFromGrid(grid);
    if (raw.length) {
      const { classes, warnings } = sanitize(raw, legend);
      return { classes, warnings: [...grid.warnings, ...warnings], layout: 'grid', stats };
    }
  }

  const raw = extractFromList(lines);
  if (raw.length) {
    const { classes, warnings } = sanitize(raw, legend);
    return { classes, warnings, layout: 'list', stats };
  }

  return {
    classes: [],
    warnings: [
      grid
        ? 'Achamos a grade, mas nenhuma aula dentro dela. Recorte só a tabela e tente de novo.'
        : 'Não reconhecemos uma grade de horários. Recorte só a tabela, com os dias e horários visíveis.',
    ],
    layout: 'none',
    stats,
  };
}
