import React from 'react';
import { Box, Text } from 'ink';

interface DiffLine {
  type: 'add' | 'del' | 'context' | 'hunk' | 'other';
  oldLine?: number;
  newLine?: number;
  content: string;
}

function parseDiff(diffContent: string): DiffLine[] {
  const lines = diffContent.split('\n');
  const result: DiffLine[] = [];
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;
  const hunkRe = /^@@ -(\d+),?\d* \+(\d+),?\d* @@/;

  for (const line of lines) {
    const hunkMatch = line.match(hunkRe);
    if (hunkMatch) {
      oldLine = parseInt(hunkMatch[1], 10) - 1;
      newLine = parseInt(hunkMatch[2], 10) - 1;
      inHunk = true;
      result.push({ type: 'hunk', content: line });
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith('+')) {
      newLine++;
      result.push({ type: 'add', newLine, content: line.slice(1) });
    } else if (line.startsWith('-')) {
      oldLine++;
      result.push({ type: 'del', oldLine, content: line.slice(1) });
    } else if (line.startsWith(' ')) {
      oldLine++;
      newLine++;
      result.push({ type: 'context', oldLine, newLine, content: line.slice(1) });
    } else if (line.startsWith('\\')) {
      result.push({ type: 'other', content: line });
    }
  }
  return result;
}

interface DiffRendererProps {
  diffContent: string;
  filename?: string;
  maxLines?: number;
}

/**
 * Renders a unified diff with colored +/- lines and line numbers.
 * Adapted from qwen-cli (Apache-2.0).
 */
export const DiffRenderer: React.FC<DiffRendererProps> = ({ diffContent, filename, maxLines = 60 }) => {
  if (!diffContent?.trim()) {
    return <Text dimColor>No diff content.</Text>;
  }

  const parsed = parseDiff(diffContent);
  const displayable = parsed.filter(l => l.type !== 'hunk' && l.type !== 'other');

  if (displayable.length === 0) {
    return <Text dimColor>No changes detected.</Text>;
  }

  const truncated = displayable.length > maxLines;
  const lines = truncated ? displayable.slice(0, maxLines) : displayable;

  const maxLineNum = Math.max(0, ...lines.map(l => l.oldLine ?? 0), ...lines.map(l => l.newLine ?? 0));
  const gutterW = Math.max(1, maxLineNum.toString().length);

  return (
    <Box flexDirection="column">
      {filename && (
        <Box marginBottom={0}>
          <Text bold color="cyan">── {filename} ──</Text>
        </Box>
      )}
      {lines.map((line, i) => {
        const gutterNum = (line.type === 'del' ? line.oldLine : line.newLine) ?? '';
        const prefix = line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ';
        const lineColor = line.type === 'add' ? 'green' : line.type === 'del' ? 'red' : undefined;

        return (
          <Box key={i} flexDirection="row">
            <Text dimColor>{gutterNum.toString().padStart(gutterW)} </Text>
            <Text color={lineColor}>{prefix} {line.content}</Text>
          </Box>
        );
      })}
      {truncated && (
        <Text dimColor>  ... {displayable.length - maxLines} more lines</Text>
      )}
    </Box>
  );
};

/** Returns true if a string looks like a unified diff */
export function looksLikeDiff(text: string): boolean {
  return /^@@\s+-\d/.test(text) || /^[-+]{3}\s/.test(text);
}
