import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './semanticColors.js';

export const MINIMUM_MAX_HEIGHT = 2;

interface MaxSizedBoxProps {
  children?: React.ReactNode;
  maxWidth?: number;
  maxHeight?: number;
  overflowDirection?: 'top' | 'bottom';
  additionalHiddenLinesCount?: number;
}

export const MaxSizedBox: React.FC<MaxSizedBoxProps> = ({
  children,
  maxWidth,
  maxHeight,
  overflowDirection = 'top',
  additionalHiddenLinesCount = 0,
}) => {
  const rows = React.Children.toArray(children);
  const limit =
    maxHeight === undefined
      ? Number.MAX_SAFE_INTEGER
      : Math.max(Math.floor(maxHeight), MINIMUM_MAX_HEIGHT);

  const contentWillOverflow = rows.length > limit || additionalHiddenLinesCount > 0;
  const visibleLimit = contentWillOverflow ? Math.max(limit - 1, 1) : limit;

  const hiddenFromRows = Math.max(rows.length - visibleLimit, 0);
  const hiddenTotal = hiddenFromRows + additionalHiddenLinesCount;

  const visibleRows =
    hiddenFromRows > 0
      ? overflowDirection === 'top'
        ? rows.slice(hiddenFromRows)
        : rows.slice(0, visibleLimit)
      : rows;

  return (
    <Box flexDirection="column" width={maxWidth}>
      {hiddenTotal > 0 && overflowDirection === 'top' && (
        <Text color={theme.text.secondary}>
          ... first {hiddenTotal} line{hiddenTotal === 1 ? '' : 's'} hidden ...
        </Text>
      )}
      {visibleRows}
      {hiddenTotal > 0 && overflowDirection === 'bottom' && (
        <Text color={theme.text.secondary}>
          ... last {hiddenTotal} line{hiddenTotal === 1 ? '' : 's'} hidden ...
        </Text>
      )}
    </Box>
  );
};
