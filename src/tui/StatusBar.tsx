import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './utils/semanticColors.js';

interface Props {
  cwd: string;
  model: string;
  tokens: { input: number; output: number };
  maxTokens?: number;
  status: string;
  thinkingExpanded?: boolean;
  compactMode?: boolean;
  themeName?: string;
}

function fmt(n: number): string {
  if (n >= 1000) return `${Math.round(n / 100) / 10}k`;
  return String(n);
}

export function StatusBar({ cwd, model, tokens, maxTokens = 8096, status, compactMode, themeName }: Props) {
  const shortModel = model.includes('/') ? model.split('/').pop()! : model;
  const total = tokens.input + tokens.output;
  const tokenStr = total > 0 ? `${fmt(tokens.input)} + ${fmt(tokens.output)} / ${fmt(maxTokens)}` : '';
  const usagePercent = total > 0 && maxTokens > 0
    ? ` (${Math.round((total / maxTokens) * 100)}%)`
    : '';
  const modeLabel = compactMode ? 'compact' : '';
  const statusLabel = status !== 'ready' ? status : '';
  const themeLabel = themeName && themeName !== 'dark' ? themeName : '';
  const rightParts = [shortModel, tokenStr + usagePercent, modeLabel, themeLabel, statusLabel].filter(Boolean).join(' | ');

  return (
    <Box
      justifyContent="space-between"
      paddingX={2}
      marginTop={0}
      flexDirection="row"
    >
      <Box>
        <Text color={theme.text.secondary}>? for shortcuts</Text>
      </Box>
      <Box>
        <Text color={theme.text.secondary}>{rightParts}</Text>
      </Box>
    </Box>
  );
}
