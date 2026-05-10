import React from 'react';
import { Box, Text } from 'ink';
import wrapAnsi from 'wrap-ansi';
import stripAnsi from 'strip-ansi';
import { theme } from './semanticColors.js';
import { renderInlineToAnsi } from './InlineMarkdownRenderer.js';
import { getCachedStringWidth } from './textUtils.js';

const MIN_COLUMN_WIDTH = 3;
const MAX_ROW_LINES = 4;
const SAFETY_MARGIN = 4;

export type ColumnAlign = 'left' | 'center' | 'right';

interface TableRendererProps {
  headers: string[];
  rows: string[][];
  contentWidth: number;
  aligns?: ColumnAlign[];
}

const INK_COLOR_TO_ANSI: Record<string, number> = {
  black: 30,
  red: 31,
  green: 32,
  yellow: 33,
  blue: 34,
  magenta: 35,
  cyan: 36,
  white: 37,
  gray: 90,
  grey: 90,
  blackbright: 90,
  redbright: 91,
  greenbright: 92,
  yellowbright: 93,
  bluebright: 94,
  magentabright: 95,
  cyanbright: 96,
  whitebright: 97,
};

function getColorCode(color: string): string {
  if (!color) return '';
  if (color.startsWith('#')) {
    const m = color.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return '';
    const hex = m[1]!.length === 3
      ? m[1]!.split('').map(c => c + c).join('')
      : m[1]!;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `\x1b[38;2;${r};${g};${b}m`;
  }
  const code = INK_COLOR_TO_ANSI[color.toLowerCase()];
  return code !== undefined ? `\x1b[${code}m` : '';
}

function applyColor(text: string, color: string): string {
  const code = getColorCode(color);
  return code ? `${code}${text}\x1b[39m` : text;
}

function recolorAfterResets(text: string, colorCode: string): string {
  return text
    .split('\x1b[39m')
    .join('\x1b[39m' + colorCode)
    .split('\x1b[0m')
    .join('\x1b[0m' + colorCode);
}

function wrapText(text: string, width: number, hard = false): string[] {
  if (width <= 0) return [''];
  const wrapped = wrapAnsi(text.trimEnd(), width, {
    hard,
    trim: false,
    wordWrap: true,
  });
  const lines = wrapped.split('\n');
  while (lines.length > 1 && lines[lines.length - 1]!.length === 0) lines.pop();
  return lines.length > 0 ? lines : [''];
}

function padAligned(content: string, displayWidth: number, width: number, align: ColumnAlign): string {
  const padding = Math.max(0, width - displayWidth);
  if (align === 'center') {
    const left = Math.floor(padding / 2);
    return ' '.repeat(left) + content + ' '.repeat(padding - left);
  }
  if (align === 'right') return ' '.repeat(padding) + content;
  return content + ' '.repeat(padding);
}

export const TableRenderer: React.FC<TableRendererProps> = ({
  headers,
  rows,
  contentWidth,
  aligns,
}) => {
  const colCount = headers.length;
  if (colCount === 0) return <Box />;

  const normalizeRow = (row: string[]) =>
    Array.from({ length: colCount }, (_, i) => row[i] ?? '');

  const renderedHeaders = headers.map(renderInlineToAnsi);
  const renderedRows = rows.map(normalizeRow).map(row => row.map(renderInlineToAnsi));

  const getMinWordWidth = (text: string) => {
    const plain = stripAnsi(text);
    const words = plain.split(/\s+/).filter(Boolean);
    if (words.length === 0) return MIN_COLUMN_WIDTH;
    return Math.max(...words.map(w => getCachedStringWidth(w)), MIN_COLUMN_WIDTH);
  };

  const idealWidths = headers.map((_, i) => {
    const headerWidth = Math.max(getCachedStringWidth(stripAnsi(renderedHeaders[i]!)), MIN_COLUMN_WIDTH);
    const rowWidth = Math.max(
      ...renderedRows.map(row => getCachedStringWidth(stripAnsi(row[i]!))),
      MIN_COLUMN_WIDTH,
    );
    return Math.max(headerWidth, rowWidth);
  });

  const minWidths = headers.map((_, i) => {
    const h = getMinWordWidth(renderedHeaders[i]!);
    const r = Math.max(...renderedRows.map(row => getMinWordWidth(row[i]!)), MIN_COLUMN_WIDTH);
    return Math.max(h, r);
  });

  const borderOverhead = 1 + colCount * 3;
  const availableWidth = Math.max(contentWidth - borderOverhead - SAFETY_MARGIN, colCount * MIN_COLUMN_WIDTH);
  const totalIdeal = idealWidths.reduce((a, b) => a + b, 0);
  const totalMin = minWidths.reduce((a, b) => a + b, 0);

  let needsHardWrap = false;
  let columnWidths: number[];

  if (totalIdeal <= availableWidth) {
    columnWidths = idealWidths;
  } else if (totalMin <= availableWidth) {
    const extra = availableWidth - totalMin;
    const overflows = idealWidths.map((w, i) => w - minWidths[i]!);
    const totalOverflow = overflows.reduce((a, b) => a + b, 0);
    columnWidths = minWidths.map((min, i) => (
      totalOverflow === 0 ? min : min + Math.floor((overflows[i]! / totalOverflow) * extra)
    ));
  } else {
    needsHardWrap = true;
    const scale = availableWidth / totalMin;
    columnWidths = minWidths.map(w => Math.max(Math.floor(w * scale), MIN_COLUMN_WIDTH));
    let excess = columnWidths.reduce((a, b) => a + b, 0) - availableWidth;
    while (excess > 0) {
      const maxW = Math.max(...columnWidths);
      if (maxW <= MIN_COLUMN_WIDTH) break;
      const idx = columnWidths.indexOf(maxW);
      const reduce = Math.min(excess, maxW - MIN_COLUMN_WIDTH);
      columnWidths[idx] = maxW - reduce;
      excess -= reduce;
    }
  }

  const getAlign = (i: number, isHeader: boolean): ColumnAlign =>
    aligns?.[i] ?? (isHeader ? 'center' : 'left');

  const borderColor = theme.border.default;
  const headerColor = theme.text.link;
  const textColor = theme.text.primary;
  const borderPipe = applyColor('│', borderColor);

  const renderBorder = (type: 'top' | 'middle' | 'bottom') => {
    const chars = type === 'top'
      ? ['┌', '─', '┬', '┐']
      : type === 'middle'
        ? ['├', '─', '┼', '┤']
        : ['└', '─', '┴', '┘'];
    let line = chars[0]!;
    columnWidths.forEach((w, i) => {
      line += chars[1]!.repeat(w + 2);
      line += i < colCount - 1 ? chars[2]! : chars[3]!;
    });
    return applyColor(line, borderColor);
  };

  const renderRowLines = (cells: string[], isHeader: boolean) => {
    const wrapped = cells.map((cell, i) => wrapText(cell, columnWidths[i]!, needsHardWrap));
    const maxLines = Math.max(...wrapped.map(w => w.length), 1);
    const offsets = wrapped.map(w => Math.floor((maxLines - w.length) / 2));
    const colorCode = getColorCode(isHeader ? headerColor : textColor);

    const out: string[] = [];
    for (let lineIdx = 0; lineIdx < maxLines; lineIdx++) {
      let line = borderPipe;
      for (let col = 0; col < colCount; col++) {
        const contentIdx = lineIdx - offsets[col]!;
        const raw = contentIdx >= 0 && contentIdx < wrapped[col]!.length
          ? wrapped[col]![contentIdx]!
          : '';
        const padded = padAligned(raw, getCachedStringWidth(stripAnsi(raw)), columnWidths[col]!, getAlign(col, isHeader));
        const recolored = colorCode ? recolorAfterResets(padded, colorCode) : padded;
        const styled = isHeader
          ? applyColor(`\x1b[1m${recolored}\x1b[22m`, headerColor)
          : applyColor(recolored, textColor);
        line += ` ${styled} ${borderPipe}`;
      }
      out.push(line);
    }
    return out;
  };

  const calcMaxRowLines = () => {
    let maxLines = 1;
    renderedHeaders.forEach((h, i) => {
      maxLines = Math.max(maxLines, wrapText(h, columnWidths[i]!, needsHardWrap).length);
    });
    renderedRows.forEach((r) => {
      r.forEach((c, i) => {
        maxLines = Math.max(maxLines, wrapText(c, columnWidths[i]!, needsHardWrap).length);
      });
    });
    return maxLines;
  };

  if (calcMaxRowLines() > MAX_ROW_LINES) {
    const text = renderedRows.map((row, rowIdx) => {
      const pairs = row.map((cell, colIdx) => {
        const label = applyColor(`\x1b[1m${headers[colIdx]}\x1b[22m`, headerColor);
        return `${label}: ${applyColor(cell, textColor)}`;
      }).join('\n');
      return rowIdx === 0 ? pairs : `\n${'─'.repeat(Math.max(20, Math.min(40, contentWidth - 1)))}\n${pairs}`;
    }).join('\n');
    return <Box marginY={1}><Text>{text}</Text></Box>;
  }

  const lines: string[] = [];
  lines.push(renderBorder('top'));
  lines.push(...renderRowLines(renderedHeaders, true));
  lines.push(renderBorder('middle'));
  renderedRows.forEach((row, idx) => {
    lines.push(...renderRowLines(row, false));
    if (idx < renderedRows.length - 1) lines.push(renderBorder('middle'));
  });
  lines.push(renderBorder('bottom'));

  const maxLineWidth = Math.max(...lines.map(line => getCachedStringWidth(stripAnsi(line))));
  if (maxLineWidth > contentWidth - SAFETY_MARGIN) {
    return (
      <Box marginY={1}>
        <Text>
          {renderedRows.map((row, rowIdx) => {
            const pairs = row.map((cell, colIdx) => `${headers[colIdx]}: ${stripAnsi(cell)}`).join('\n');
            return rowIdx === 0 ? pairs : `\n${'─'.repeat(Math.max(20, Math.min(40, contentWidth - 1)))}\n${pairs}`;
          }).join('\n')}
        </Text>
      </Box>
    );
  }

  return (
    <Box flexDirection="column" marginY={1}>
      <Text>{lines.join('\n')}</Text>
    </Box>
  );
};
