import React, { useState } from 'react';
import { Box, Text } from 'ink';

interface Props {
  content: string;
  expanded?: boolean;  // controlled externally; falls back to internal state
}

export function ThinkingBlock({ content, expanded: externalExpanded }: Props) {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isExpanded = externalExpanded !== undefined ? externalExpanded : internalExpanded;
  const preview = content.slice(0, 100) + (content.length > 100 ? '...' : '');
  const lines = content.split('\n');

  return (
    <Box flexDirection="column" marginBottom={1} paddingLeft={2}>
      <Box>
        <Text color="magenta" dimColor>
          {'💭 Thinking '}
        </Text>
        <Text color="magenta" dimColor bold>
          {isExpanded ? '▲' : '▼'}
        </Text>
        {!isExpanded && (
          <Text color="magenta" dimColor>
            {' '}{preview}
          </Text>
        )}
      </Box>
      {isExpanded && (
        <Box flexDirection="column" paddingLeft={2} borderStyle="single" borderColor="magenta">
          {lines.map((line, i) => (
            <Text key={i} color="gray">{line}</Text>
          ))}
        </Box>
      )}
    </Box>
  );
}
