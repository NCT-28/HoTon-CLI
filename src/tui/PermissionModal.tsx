import React, { useState } from 'react';
import { Box, Text, useInput, useApp, Key } from 'ink';
import * as path from 'path';
import { PermissionRequest } from '../permission/index.js';
import { DiffLine, countDiffStats } from '../utils/diffUtils.js';
import { theme } from './utils/semanticColors.js';

interface Props {
  request: PermissionRequest;
  onGrantOnce: () => void;
  onGrantSession: () => void;
  onDeny: () => void;
}

const OPTIONS = [
  { label: 'Yes' },
  { label: 'Yes, and approve all file operations for the rest of the running session' },
  { label: 'No, and tell HoTon what to do differently' },
];

function actionTitle(action: string): string {
  if (action === 'create') return 'New file';
  if (action === 'modify') return 'Edit file';
  if (action === 'delete') return 'Delete file';
  if (action === 'execute') return 'Run command';
  if (action === 'fetch') return 'Fetch URL';
  return 'Permission required';
}

function actionVerb(action: string): string {
  if (action === 'create') return 'create';
  if (action === 'modify') return 'edit';
  if (action === 'delete') return 'delete';
  if (action === 'execute') return 'run';
  if (action === 'fetch') return 'fetch';
  return 'proceed with';
}

function DiffView({ lines }: { lines: DiffLine[] }) {
  // Determine line number column width
  const maxNum = Math.max(...lines.map(l => l.lineNum ?? 0), 1);
  const numWidth = String(maxNum).length;

  return (
    <Box flexDirection="column">
      {lines.map((line, i) => {
        const isAdd = line.type === 'add';
        const isRemove = line.type === 'remove';
        const lineColor = isAdd ? 'green' : isRemove ? 'red' : undefined;
        const indicator = isAdd ? '+' : isRemove ? '-' : ' ';
        const numStr = line.lineNum != null
          ? String(line.lineNum).padStart(numWidth)
          : ' '.repeat(numWidth);

        return (
          <Box key={i} flexDirection="row">
            <Text color={theme.text.secondary}>{numStr} </Text>
            <Text color={lineColor ?? theme.text.secondary}>{indicator} </Text>
            <Text color={lineColor ?? theme.text.primary}>{line.content}</Text>
          </Box>
        );
      })}
    </Box>
  );
}

export function PermissionModal({ request, onGrantOnce, onGrantSession, onDeny }: Props) {
  const { exit } = useApp();
  const [selected, setSelected] = useState(0);
  const [exitConfirm, setExitConfirm] = useState(false);
  const [exitSelected, setExitSelected] = useState(0);

  const hasDiff = request.diffLines && request.diffLines.length > 0;
  const stats = hasDiff ? countDiffStats(request.diffLines!) : { adds: 0, removes: 0 };
  const fileName = path.basename(request.path);
  const dirName = path.dirname(request.path);

  useInput((input: string, key: Key) => {
    if (exitConfirm) {
      if (key.upArrow || key.downArrow) {
        setExitSelected(s => s === 0 ? 1 : 0);
        return;
      }
      if (key.return) {
        if (exitSelected === 0) {
          exit();
        } else {
          onDeny();
        }
        return;
      }
      if (key.escape) {
        setExitConfirm(false);
        return;
      }
      return;
    }

    if (key.upArrow) { setSelected(s => Math.max(0, s - 1)); return; }
    if (key.downArrow) { setSelected(s => Math.min(OPTIONS.length - 1, s + 1)); return; }

    if (key.return) {
      if (selected === 0) onGrantOnce();
      else if (selected === 1) onGrantSession();
      else setExitConfirm(true);
      return;
    }

    if (key.escape) {
      setExitConfirm(true);
      return;
    }
  });

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor={theme.border.default}
      paddingX={2}
      paddingY={1}
      marginY={1}
    >
      {/* Title */}
      <Text bold>{actionTitle(request.action)}</Text>
      <Text> </Text>

      {/* Filename + diff stats */}
      {hasDiff && (
        <Box flexDirection="row" gap={1}>
          <Text bold>{fileName}</Text>
          {stats.adds > 0 && <Text color="green">+{stats.adds}</Text>}
          {stats.removes > 0 && <Text color="red">-{stats.removes}</Text>}
        </Box>
      )}
      {!hasDiff && <Text bold>{fileName}</Text>}

      {/* Directory path */}
      <Text color={theme.text.secondary}>{dirName}</Text>
      <Text> </Text>

      {/* Diff view */}
      {hasDiff && (
        <>
          <DiffView lines={request.diffLines!} />
          <Text> </Text>
        </>
      )}

      {/* Fallback description for non-file operations */}
      {!hasDiff && (
        <>
          <Text color={theme.text.secondary}>{request.description}</Text>
          <Text> </Text>
        </>
      )}

      {/* Question */}
      {!exitConfirm && (
        <Text>
          Do you want to {actionVerb(request.action)}{' '}
          <Text bold>{request.path}</Text>?
        </Text>
      )}

      {exitConfirm && (
        <Text bold color="yellow">Do you want to exit HoTon?</Text>
      )}

      <Text> </Text>

      {/* Options */}
      {!exitConfirm && OPTIONS.map((opt, i) => (
        <Box key={i} flexDirection="row">
          <Text color={selected === i ? theme.text.accent : theme.text.secondary}>
            {selected === i ? '❯ ' : '  '}
          </Text>
          <Text color={selected === i ? theme.text.primary : theme.text.secondary}
            bold={selected === i}>
            {i + 1}. {opt.label}
          </Text>
        </Box>
      ))}

      {exitConfirm && (
        <>
          <Box flexDirection="row">
            <Text color={exitSelected === 0 ? theme.text.accent : theme.text.secondary}>
              {exitSelected === 0 ? '❯ ' : '  '}
            </Text>
            <Text color={exitSelected === 0 ? theme.text.primary : theme.text.secondary}
              bold={exitSelected === 0}>
              1. Yes, exit HoTon
            </Text>
          </Box>
          <Box flexDirection="row">
            <Text color={exitSelected === 1 ? theme.text.accent : theme.text.secondary}>
              {exitSelected === 1 ? '❯ ' : '  '}
            </Text>
            <Text color={exitSelected === 1 ? theme.text.primary : theme.text.secondary}
              bold={exitSelected === 1}>
              2. No, continue chatting
            </Text>
          </Box>
        </>
      )}

      <Text> </Text>

      {/* Navigation hint */}
      <Text color={theme.text.secondary}>
        {exitConfirm
          ? '↑↓ to navigate · Enter to select · Esc to go back'
          : '↑↓ to navigate · Enter to select · Esc to cancel'}
      </Text>
    </Box>
  );
}
