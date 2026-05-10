export type DiffLineType = 'context' | 'add' | 'remove';

export interface DiffLine {
  type: DiffLineType;
  /** Original file line number (1-based). Undefined for pure-add lines. */
  lineNum?: number;
  content: string;
}

const MAX_DIFF_LINES = 14;
const CONTEXT_LINES = 3;

/**
 * Produce a diff for an edit operation (old_string → new_string inside fileContent).
 * Shows CONTEXT_LINES of surrounding context, then the removed / added lines.
 */
export function computeEditDiff(
  fileContent: string,
  oldString: string,
  newString: string,
): DiffLine[] {
  const fileLines = fileContent.split('\n');
  const oldLines = oldString.split('\n');
  const newLines = newString.split('\n');

  const idx = fileContent.indexOf(oldString);
  if (idx === -1) return [];

  // startLine is 1-based line number of the first removed line
  const startLine = fileContent.slice(0, idx).split('\n').length;
  const ctxStart = Math.max(0, startLine - 1 - CONTEXT_LINES);

  const result: DiffLine[] = [];

  // Context before
  for (let i = ctxStart; i < startLine - 1; i++) {
    result.push({ type: 'context', lineNum: i + 1, content: fileLines[i] ?? '' });
  }

  // Removed lines
  oldLines.forEach((line, i) => {
    result.push({ type: 'remove', lineNum: startLine + i, content: line });
  });

  // Added lines (no original lineNum)
  newLines.forEach((line) => {
    result.push({ type: 'add', content: line });
  });

  // Context after
  const afterStart = startLine - 1 + oldLines.length;
  for (let i = afterStart; i < Math.min(fileLines.length, afterStart + CONTEXT_LINES); i++) {
    result.push({ type: 'context', lineNum: i + 1, content: fileLines[i] ?? '' });
  }

  return result.slice(0, MAX_DIFF_LINES);
}

/**
 * Produce a diff for creating a brand-new file (all lines are additions).
 */
export function computeNewFileDiff(content: string): DiffLine[] {
  const lines = content.split('\n');
  const shown = lines.slice(0, MAX_DIFF_LINES);
  const result: DiffLine[] = shown.map((line, i) => ({
    type: 'add' as DiffLineType,
    lineNum: i + 1,
    content: line,
  }));
  if (lines.length > MAX_DIFF_LINES) {
    result.push({ type: 'context', content: `... +${lines.length - MAX_DIFF_LINES} more lines` });
  }
  return result;
}

export function countDiffStats(lines: DiffLine[]): { adds: number; removes: number } {
  return {
    adds: lines.filter(l => l.type === 'add').length,
    removes: lines.filter(l => l.type === 'remove').length,
  };
}
