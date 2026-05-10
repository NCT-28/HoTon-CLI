import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './utils/semanticColors.js';

interface Props {
  suggestions: string[];
  selectedIdx: number;
}

/**
 * Displays a list of AI-generated follow-up suggestions below the chat.
 * Navigation (↑↓, Enter, Esc) is handled by App.tsx's useInput.
 * "Other" is always the last option — selecting it dismisses the bar
 * and lets the user type freely.
 */
export function SuggestionsBar({ suggestions, selectedIdx }: Props) {
  if (suggestions.length === 0) return null;

  // suggestions + 1 "Other" option at the end
  const items: Array<{ label: string; isOther: boolean }> = [
    ...suggestions.map(s => ({ label: s, isOther: false })),
    { label: 'Other (type your own…)', isOther: true },
  ];

  return (
    <Box flexDirection="column" paddingX={2} marginBottom={0}>
      <Text color={theme.text.secondary} dimColor>
        💡 Suggested follow-up:
      </Text>
      {items.map((item, i) => {
        const isSelected = i === selectedIdx;
        const prefix = isSelected ? '▶ ' : '  ';
        const number = item.isOther ? '·' : String(i + 1);

        return (
          <Box key={i} flexDirection="row">
            <Text
              color={isSelected ? theme.text.accent : theme.text.primary}
              bold={isSelected && !item.isOther}
            >
              {prefix}
            </Text>
            <Text
              color={isSelected ? theme.text.accent : theme.text.secondary}
              bold={false}
            >
              {number}{'  '}
            </Text>
            <Text
              color={
                item.isOther
                  ? isSelected ? theme.text.accent : theme.text.secondary
                  : isSelected ? theme.text.accent : theme.text.primary
              }
              bold={isSelected && !item.isOther}
              italic={item.isOther}
            >
              {item.label}
            </Text>
          </Box>
        );
      })}
      <Text color={theme.text.secondary} dimColor>
        {'  '}↑↓ select · Enter submit · Esc dismiss
      </Text>
    </Box>
  );
}
