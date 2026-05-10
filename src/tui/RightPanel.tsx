import React from 'react';
import { Box, Text } from 'ink';
import { theme } from './utils/semanticColors.js';

interface RoutingEntry {
  time: string;
  type: string;
  role: string;
}

interface RightPanelProps {
  tools: string[];
  activeAgent: string | null;
  agentStatus: 'idle' | 'running';
  activeSkills: { name: string; desc: string }[];
  routingLog: RoutingEntry[];
  width?: number;
}

export function RightPanel({
  tools,
  activeAgent,
  agentStatus,
  activeSkills,
  routingLog,
  width = 32,
}: RightPanelProps) {
  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor={theme.border.default}
      width={width}
      paddingX={1}
    >
      <Text bold color={theme.text.accent}>Monitor</Text>

      {/* Active Tools */}
      <Box flexDirection="column" marginTop={1}>
        <Text bold color={theme.text.secondary} dimColor>TOOLS</Text>
        {tools.length === 0 ? (
          <Text dimColor>none</Text>
        ) : (
          <Box flexDirection="row" flexWrap="wrap">
            {tools.map(t => (
              <Text key={t} color="cyan" dimColor>[{t}] </Text>
            ))}
          </Box>
        )}
      </Box>

      {/* Active Agent */}
      <Box flexDirection="column" marginTop={1}>
        <Text bold color={theme.text.secondary} dimColor>AGENT</Text>
        {activeAgent ? (
          <Box flexDirection="column">
            <Text>
              <Text color={agentStatus === 'running' ? theme.status.success : theme.text.primary}>
                {agentStatus === 'running' ? '◉' : '○'} {activeAgent}
              </Text>
            </Text>
          </Box>
        ) : (
          <Text dimColor>idle</Text>
        )}
      </Box>

      {/* Active Skills */}
      <Box flexDirection="column" marginTop={1}>
        <Text bold color={theme.text.secondary} dimColor>SKILLS</Text>
        {activeSkills.length === 0 ? (
          <Text dimColor>none</Text>
        ) : (
          activeSkills.map(s => (
            <Text key={s.name} color={theme.text.accent}>
              ⚡ {s.name}
            </Text>
          ))
        )}
      </Box>

      {/* Routing Log */}
      <Box flexDirection="column" marginTop={1} flexGrow={1}>
        <Text bold color={theme.text.secondary} dimColor>LOG</Text>
        {routingLog.length === 0 ? (
          <Text dimColor>no entries</Text>
        ) : (
          <Box flexDirection="column" flexGrow={1}>
            {routingLog.slice(-6).map((entry, i) => (
              <Text key={i} color={theme.text.secondary} dimColor>
                [{entry.time}] {entry.type} → {entry.role}
              </Text>
            ))}
          </Box>
        )}
      </Box>
    </Box>
  );
}