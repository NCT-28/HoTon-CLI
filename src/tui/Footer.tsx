/**
 * @license
 * Copyright 2026 HoTon Team
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import { Box, Text } from 'ink';
import { theme } from './utils/semanticColors.js';
import { useTerminalSize } from './hooks/useTerminalSize.js';
import { useAppLayoutContext } from './contexts/AppLayoutContext.js';

interface FooterColumn {
  id: string;
  header: string;
  element: React.ReactNode;
  width: number;
  isHighPriority: boolean;
}

const COLUMN_GAP = 3;

function shortenPath(input: string, max = 48): string {
  if (input.length <= max) return input;
  return `...${input.slice(input.length - max + 3)}`;
}

function shortenModel(input: string, max = 24): string {
  if (input.length <= max) return input;
  return input.slice(0, max - 3) + '...';
}

/**
 * Dynamic Footer with width-fitting algorithm.
 * Drops low-priority columns when terminal is too narrow.
 */
export function Footer() {
  const { columns } = useTerminalSize();
  const { state } = useAppLayoutContext();
  const { tokens, status, model, cwd, themeName, thinkingExpanded, compactMode, isRunning } = state;

  const shortModel = shortenModel(model, 24);
  const total = tokens.input + tokens.output;
  const tokenStr = total > 0
    ? `${total > 999 ? `${Math.round(total / 100) / 10}k` : total} tokens`
    : '';
  const statusLabel = status !== 'ready' ? status : isRunning ? 'thinking...' : '';

  // Define all potential columns
  const potentialColumns: FooterColumn[] = useMemo(() => {
    const cols: FooterColumn[] = [];
    const shortCwd = shortenPath(cwd, 20);

    // Workspace path (high priority - always show if possible)
    cols.push({
      id: 'workspace',
      header: '',
      element: <Text color={theme.text.secondary}>{shortCwd}</Text>,
      width: shortCwd.length,
      isHighPriority: false,
    });

    // Model name
    if (shortModel) {
      cols.push({
        id: 'model',
        header: '',
        element: <Text color={theme.text.secondary}>{shortModel}</Text>,
        width: shortModel.length,
        isHighPriority: false,
      });
    }

    // Token count
    if (tokenStr) {
      cols.push({
        id: 'tokens',
        header: '',
        element: <Text color={theme.text.secondary}>{tokenStr}</Text>,
        width: tokenStr.length,
        isHighPriority: false,
      });
    }

    // Status
    if (statusLabel) {
      cols.push({
        id: 'status',
        header: '',
        element: <Text color={theme.text.secondary}>{statusLabel}</Text>,
        width: statusLabel.length,
        isHighPriority: false,
      });
    }

    // Theme (only if not default)
    if (themeName && themeName !== 'dark') {
      cols.push({
        id: 'theme',
        header: '',
        element: <Text color={theme.text.secondary}>{themeName}</Text>,
        width: themeName.length,
        isHighPriority: false,
      });
    }

    // Compact mode indicator
    if (compactMode) {
      cols.push({
        id: 'compact',
        header: '',
        element: <Text color={theme.text.secondary}>compact</Text>,
        width: 7,
        isHighPriority: false,
      });
    }

    // Thinking expanded indicator
    if (thinkingExpanded) {
      cols.push({
        id: 'thinking',
        header: '',
        element: <Text color={theme.text.secondary}>thinking</Text>,
        width: 8,
        isHighPriority: false,
      });
    }

    return cols;
  }, [shortModel, tokenStr, statusLabel, themeName, compactMode, thinkingExpanded, cwd]);

  // Width-fitting algorithm
  const { columnsToRender, droppedAny } = useMemo(() => {
    const columnsToRender: FooterColumn[] = [];
    let droppedAny = false;
    let currentUsedWidth = 2; // Initial padding

    for (const col of potentialColumns) {
      const gap = columnsToRender.length > 0 ? COLUMN_GAP : 0;

      if (currentUsedWidth + gap + col.width <= columns - 2) {
        columnsToRender.push(col);
        currentUsedWidth += gap + col.width;
      } else {
        droppedAny = true;
      }
    }

    return { columnsToRender, droppedAny };
  }, [potentialColumns, columns]);

  // Build row items
  const rowItems = useMemo(() => {
    return columnsToRender.map((col, index) => ({
      key: col.id,
      element: col.element,
      isLast: index === columnsToRender.length - 1,
    }));
  }, [columnsToRender]);

  return (
    <Box
      width={columns}
      paddingX={1}
      flexWrap="nowrap"
      justifyContent="space-between"
    >
      <Box flexDirection="row" gap={COLUMN_GAP}>
        {rowItems.map((item, index) => (
          <React.Fragment key={item.key}>
            {index > 0 && (
              <Text color={theme.ui.comment}>·</Text>
            )}
            {item.element}
          </React.Fragment>
        ))}
        {droppedAny && (
          <>
            <Text color={theme.ui.comment}>·</Text>
            <Text color={theme.ui.comment}>…</Text>
          </>
        )}
      </Box>
      <Box>
        <Text color={theme.text.secondary}>
          <Text bold color={theme.text.accent}>Ctrl+T</Text>
          {' think '}
          <Text color={theme.ui.comment}>·</Text>
          {' '}
          <Text bold color={theme.text.accent}>Ctrl+S</Text>
          {' side '}
          <Text color={theme.ui.comment}>·</Text>
          {' '}
          <Text bold color={theme.text.accent}>Ctrl+M</Text>
          {' compact '}
          <Text color={theme.ui.comment}>·</Text>
          {' '}
          <Text bold color={theme.text.accent}>/cmds</Text>
        </Text>
      </Box>
    </Box>
  );
}

/**
 * Simple shortcut hint bar (shown in InputBox area)
 */
export function ShortcutHint() {
  const { columns } = useTerminalSize();

  if (columns < 60) {
    return null; // Hide on very narrow terminals
  }

  return (
    <Box paddingX={1}>
      <Text color={theme.text.secondary}>
        <Text bold color={theme.text.accent}>Ctrl+T</Text>
        {' think '}
        <Text color={theme.ui.comment}>·</Text>
        {' '}
        <Text bold color={theme.text.accent}>Ctrl+S</Text>
        {' side '}
        <Text color={theme.ui.comment}>·</Text>
        {' '}
        <Text bold color={theme.text.accent}>Ctrl+M</Text>
        {' compact '}
        <Text color={theme.ui.comment}>·</Text>
        {' '}
        <Text bold color={theme.text.accent}>/cmds</Text>
      </Text>
    </Box>
  );
}
