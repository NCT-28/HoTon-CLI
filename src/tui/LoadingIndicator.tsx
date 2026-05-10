import React from 'react';
import { Box, Text } from 'ink';
import Spinner from 'ink-spinner';
import { usePhraseCycler } from './hooks/usePhraseCycler.js';
import { useTimer } from './hooks/useTimer.js';
import { theme } from './utils/semanticColors.js';

interface LoadingIndicatorProps {
  isActive: boolean;
  isWaiting?: boolean;
  status?: string;
}

/**
 * Animated loading indicator with spinner, cycling phrases, and self-managed elapsed timer.
 * Self-contained: manages its own elapsed time to avoid re-rendering the parent App.
 * Adapted from qwen-cli (Apache-2.0).
 */
export function LoadingIndicator({ isActive, isWaiting = false, status }: LoadingIndicatorProps) {
  const phrase = usePhraseCycler(isActive, isWaiting);
  const elapsedSeconds = useTimer(isActive, isActive);

  if (!isActive && !isWaiting) return null;

  const displayText = status && status !== 'thinking...' && status !== 'ready'
    ? status
    : phrase;

  const timeStr = elapsedSeconds > 0 ? `${elapsedSeconds}s` : '0s';

  return (
    <Box paddingLeft={2} flexDirection="column">
      <Box flexDirection="row" alignItems="center">
        <Box marginRight={1}>
          <Text color={theme.text.accent}><Spinner type="dots" /></Text>
        </Box>
        <Text color={theme.text.accent}>✦ {displayText}</Text>
        <Text color={theme.text.secondary}> ({timeStr} · esc to cancel)</Text>
      </Box>
    </Box>
  );
}
