import React from 'react';
import { Box, Text } from 'ink';
import { Session } from '../db.js';

interface Props {
  sessions: Session[];
  currentSessionId: string;
  width?: number;
}

export function Sidebar({ sessions, currentSessionId, width = 24 }: Props) {
  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor="gray"
      width={width}
      paddingX={1}
    >
      <Text bold color="cyan">Sessions</Text>
      {sessions.length === 0 && <Text dimColor>No sessions</Text>}
      {sessions.map(s => {
        const isActive = s.id === currentSessionId;
        const label = (s.summary ?? s.id.slice(0, 12)).slice(0, width - 4);
        const date = new Date(s.updated_at).toLocaleDateString();
        return (
          <Box key={s.id} flexDirection="column">
            <Text color={isActive ? 'cyan' : 'white'} bold={isActive}>
              {isActive ? '▶ ' : '  '}{label}
            </Text>
            <Text dimColor>  {date}</Text>
          </Box>
        );
      })}
    </Box>
  );
}
