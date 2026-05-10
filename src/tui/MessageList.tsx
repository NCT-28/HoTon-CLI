import React from 'react';
import { Box, Text } from 'ink';
import * as path from 'path';
import stringWidth from 'string-width';
import { MarkdownDisplay } from './utils/MarkdownDisplay.js';
import { ThinkingBlock } from './ThinkingBlock.js';
import { DiffRenderer, looksLikeDiff } from './DiffRenderer.js';
import { theme } from './utils/semanticColors.js';
import { useTerminalSize } from './hooks/useTerminalSize.js';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool_call' | 'tool_result' | 'tool_stream' | 'thinking' | 'info' | 'error';
  content: string;
  toolName?: string;
  isError?: boolean;
}

interface Props {
  messages: ChatMessage[];
  thinkingExpanded?: boolean;
  compactMode?: boolean;
}

function truncateLines(text: string, maxLines = 10): { visible: string; extra: number } {
  const lines = text.split('\n');
  if (lines.length <= maxLines) return { visible: text, extra: 0 };
  return { visible: lines.slice(0, maxLines).join('\n'), extra: lines.length - maxLines };
}

/** Per-tool max result lines shown in the chat feed. 0 = hide body entirely. */
function maxResultLines(toolName = ''): number {
  switch (toolName) {
    case 'view': return 0;       // content visible in permission diff or too verbose
    case 'ls': return 4;
    case 'glob': return 4;
    case 'grep': return 5;
    case 'edit': return 1;
    case 'write': return 1;
    case 'bash': return 8;
    case 'fetch': return 4;
    case 'diagnostics': return 6;
    default: return 6;
  }
}

/** Format tool call input JSON into a readable one-liner. */
function formatToolParams(toolName = '', content: string): string {
  try {
    const p = JSON.parse(content) as Record<string, unknown>;
    switch (toolName) {
      case 'view':
        return p['path'] as string ?? '';
      case 'ls':
        return `${p['path'] ?? '.'}${p['recursive'] ? '  recursive' : ''}`;
      case 'glob':
        return `${p['pattern'] ?? '**'}${p['path'] ? `  in ${p['path']}` : ''}`;
      case 'grep':
        return `"${String(p['pattern'] ?? '').slice(0, 30)}"${p['path'] ? `  in ${p['path']}` : ''}`;
      case 'edit':
        return path.basename(String(p['file_path'] ?? ''));
      case 'write':
        return path.basename(String(p['path'] ?? ''));
      case 'bash':
        return String(p['command'] ?? '').slice(0, 60);
      case 'fetch':
        return String(p['url'] ?? '').slice(0, 60);
      default:
        return Object.entries(p)
          .slice(0, 3)
          .map(([k, v]) => `${k}: ${String(v).slice(0, 25)}`)
          .join('  ');
    }
  } catch {
    return content.slice(0, 60);
  }
}

function getPrefixWidth(prefix: string): number {
  return stringWidth(prefix) + 1;
}

function PrefixedTextMessage({
  text,
  prefix,
  prefixColor,
  textColor,
}: {
  text: string;
  prefix: string;
  prefixColor: string;
  textColor: string;
}) {
  const prefixWidth = getPrefixWidth(prefix);
  return (
    <Box flexDirection="row" marginBottom={1}>
      <Box width={prefixWidth}>
        <Text color={prefixColor}>{prefix}</Text>
      </Box>
      <Box flexGrow={1}>
        <Text color={textColor} wrap="wrap">{text}</Text>
      </Box>
    </Box>
  );
}

function PrefixedMarkdownMessage({
  text,
  prefix,
  prefixColor,
  textColor,
  isPending = false,
}: {
  text: string;
  prefix: string;
  prefixColor: string;
  textColor: string;
  isPending?: boolean;
}) {
  const { columns } = useTerminalSize();
  const prefixWidth = getPrefixWidth(prefix);
  const contentWidth = Math.max(columns - prefixWidth - 1, 20);
  return (
    <Box flexDirection="row" marginBottom={1}>
      <Box width={prefixWidth}>
        <Text color={prefixColor}>{prefix}</Text>
      </Box>
      <Box flexGrow={1} flexDirection="column">
        <MarkdownDisplay
          text={text}
          isPending={isPending}
          contentWidth={contentWidth}
          textColor={textColor}
        />
      </Box>
    </Box>
  );
}

export const MessageRow = React.memo(function MessageRow({
  msg,
  thinkingExpanded,
  compactMode,
  isPending = false,
}: {
  msg: ChatMessage;
  thinkingExpanded?: boolean;
  compactMode?: boolean;
  isPending?: boolean;
}) {
  switch (msg.role) {
    case 'user':
      return (
        <PrefixedTextMessage
          text={msg.content}
          prefix=">"
          prefixColor={theme.text.accent}
          textColor={theme.text.accent}
        />
      );

    case 'assistant':
      return (
        <PrefixedMarkdownMessage
          text={msg.content}
          prefix="✦"
          prefixColor={theme.text.accent}
          textColor={theme.text.primary}
          isPending={isPending}
        />
      );

    case 'thinking':
      if (compactMode) return null;
      return <ThinkingBlock content={msg.content} expanded={thinkingExpanded} />;

    case 'tool_call':
      if (compactMode) {
        return (
          <Box marginBottom={0} paddingLeft={2}>
            <Text color={theme.text.secondary}>⚡ {msg.toolName ?? ''}</Text>
          </Box>
        );
      }
      return (
        <Box marginBottom={0} paddingLeft={2} flexDirection="row" gap={1}>
          <Text color={theme.status.warning}>⚡</Text>
          <Text color={theme.status.warning} bold>{msg.toolName ?? ''}</Text>
          {msg.content && (
            <Text color={theme.text.secondary}>
              {formatToolParams(msg.toolName, msg.content)}
            </Text>
          )}
        </Box>
      );

    case 'tool_result': {
      if (compactMode) {
        return (
          <Box marginBottom={1} paddingLeft={2}>
            <Text color={msg.isError ? theme.status.error : theme.status.success}>
              {'  '}{msg.isError ? '✗' : '✓'} {msg.toolName}
            </Text>
          </Box>
        );
      }
      if (!msg.isError && looksLikeDiff(msg.content)) {
        return (
          <Box marginBottom={1} paddingLeft={2} flexDirection="column">
            <Box flexDirection="row" gap={1}>
              <Text color={theme.status.success}>✓</Text>
              <Text color={theme.status.success}>{msg.toolName}</Text>
            </Box>
            <Box paddingLeft={3}>
              <DiffRenderer diffContent={msg.content} filename={msg.toolName} />
            </Box>
          </Box>
        );
      }
      const maxLines = maxResultLines(msg.toolName);
      if (maxLines === 0) {
        return (
          <Box marginBottom={1} paddingLeft={2} flexDirection="row" gap={1}>
            <Text color={msg.isError ? theme.status.error : theme.status.success}>
              {msg.isError ? '✗' : '✓'}
            </Text>
            <Text color={msg.isError ? theme.status.error : theme.status.success}>
              {msg.toolName}
            </Text>
          </Box>
        );
      }
      const { visible, extra } = truncateLines(msg.content, maxLines);
      // For single-line results (edit, write), show inline with the ✓ header
      const resultLines = visible.split('\n').filter(l => l.trim());
      const isOneLiner = maxLines === 1 || resultLines.length === 1;
      return (
        <Box marginBottom={1} paddingLeft={2} flexDirection="column">
          <Box flexDirection="row" gap={1}>
            <Text color={msg.isError ? theme.status.error : theme.status.success}>
              {msg.isError ? '✗' : '✓'}
            </Text>
            <Text color={msg.isError ? theme.status.error : theme.status.success}>
              {msg.toolName}
            </Text>
            {isOneLiner && resultLines[0] && (
              <Text color={theme.text.secondary}>{resultLines[0]}</Text>
            )}
          </Box>
          {!isOneLiner && (
            <Box paddingLeft={3} flexDirection="column">
              <Text color={theme.text.secondary} wrap="wrap">{visible}</Text>
              {extra > 0 && (
                <Text color={theme.text.secondary}>… {extra} more lines</Text>
              )}
            </Box>
          )}
        </Box>
      );
    }

    case 'tool_stream':
      return (
        <Box marginBottom={0} paddingLeft={2} flexDirection="row" gap={1}>
          <Text color={theme.status.warning}>⚡</Text>
          <Text color={theme.text.secondary}>{msg.toolName}:</Text>
          <Text color={theme.text.secondary} wrap="wrap">{msg.content.slice(-100)}</Text>
        </Box>
      );

    case 'error':
      return (
        <Box marginBottom={1} paddingLeft={1}>
          <Text color={theme.status.error} bold>✖ Error: </Text>
          <Text color={theme.status.error} wrap="wrap">{msg.content}</Text>
        </Box>
      );

    default:
      return (
        <Box marginBottom={1} paddingLeft={2}>
          <Text color={theme.text.secondary}>ℹ </Text>
          <Text color={theme.text.secondary} wrap="wrap">{msg.content}</Text>
        </Box>
      );
  }
});

export function MessageList({ messages, thinkingExpanded, compactMode }: Props) {
  // Memoize the mapped rows to prevent re-computation when parent re-renders
  // but messages array reference hasn't changed (only liveContent updated)
  const messageRows = React.useMemo(
    () => messages.map(msg => (
      <MessageRow key={msg.id} msg={msg} thinkingExpanded={thinkingExpanded} compactMode={compactMode} />
    )),
    [messages, thinkingExpanded, compactMode],
  );
  return (
    <Box flexDirection="column" flexGrow={1}>
      {messageRows}
    </Box>
  );
}
