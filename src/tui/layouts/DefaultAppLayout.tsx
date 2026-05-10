import React from 'react';
import { Box, Text } from 'ink';
import { MessageRow } from '../MessageList.js';
import { InputBox } from '../InputBox.js';
import { StatusBar } from '../StatusBar.js';
import { Sidebar } from '../Sidebar.js';
import { RightPanel } from '../RightPanel.js';
import { PermissionModal } from '../PermissionModal.js';
import { LoadingIndicator } from '../LoadingIndicator.js';
import { SuggestionsBar } from '../SuggestionsBar.js';
import { theme } from '../utils/semanticColors.js';
import { useTerminalSize } from '../hooks/useTerminalSize.js';
import { isNarrowWidth } from '../utils/isNarrowWidth.js';
import { useAppLayoutContext } from '../contexts/AppLayoutContext.js';

const LOGO_LINES = [
  ' ██╗  ██╗ ██████╗ ████████╗ ██████╗ ███╗  ██╗',
  ' ██║  ██║██╔═══██╗╚══██╔══╝██╔═══██╗████╗ ██║',
  ' ███████║██║   ██║   ██║   ██║   ██║██╔██╗██║',
  ' ██╔══██║██║   ██║   ██║   ██║   ██║██║╚████║',
  ' ██║  ██║╚██████╔╝   ██║    ╚████╔╝ ██║ ╚███║',
  ' ╚═╝  ╚═╝ ╚═════╝    ╚═╝    ╚════╝  ╚═╝  ╚══╝',
];

function GradientLogo() {
  return (
    <Box flexDirection="column">
      {LOGO_LINES.map((line, i) => (
        <Box key={i}>
          <Text color={theme.text.link}>{line.slice(0, 16)}</Text>
          <Text color={theme.text.accent}>{line.slice(16, 32)}</Text>
          <Text color={theme.status.warning}>{line.slice(32)}</Text>
        </Box>
      ))}
    </Box>
  );
}

function shortenPath(input: string, max = 48): string {
  if (input.length <= max) return input;
  return `...${input.slice(input.length - max + 3)}`;
}

function WelcomeScreen({
  memoryFile,
  model,
  cwd,
}: {
  memoryFile: string | null;
  model: string;
  cwd: string;
}) {
  const { columns } = useTerminalSize();
  const narrow = isNarrowWidth(columns);
  const shortModel = model.includes('/') ? model.split('/').pop()! : model;
  const shortCwd = shortenPath(cwd.replace(process.env.HOME || '', '~'));

  return (
    <Box flexDirection="column" paddingX={1} paddingTop={1}>
      <Box flexDirection="row" gap={2}>
        {!narrow && <GradientLogo />}
        <Box
          flexDirection="column"
          borderStyle="single"
          borderColor={theme.border.default}
          paddingX={1}
          width={narrow ? Math.max(columns - 4, 20) : 56}
        >
          <Text>
            <Text bold color={theme.text.accent}>&gt;_ HoTon CLI</Text>
          </Text>
          <Text> </Text>
          <Text color={theme.text.secondary}>Model: {shortModel}</Text>
          <Text color={theme.text.secondary}>{shortCwd}</Text>
        </Box>
      </Box>

      <Box flexDirection="column" marginTop={1}>
        <Text color={theme.text.primary}>Tips for getting started:</Text>
        <Text color={theme.text.secondary}>1. Ask questions, edit files, or run commands.</Text>
        <Text color={theme.text.secondary}>2. Be specific for the best results.</Text>
        <Box>
          <Text color={theme.text.secondary}>3. </Text>
          <Text color={theme.text.accent}>/help</Text>
          <Text color={theme.text.secondary}> for more information.</Text>
        </Box>
      </Box>
      {memoryFile && (
        <Box marginTop={1}>
          <Text color={theme.text.secondary}>Using: {memoryFile}</Text>
        </Box>
      )}
    </Box>
  );
}

export function DefaultAppLayout() {
  const { state, actions } = useAppLayoutContext();
  const {
    staticKey,
    messages,
    thinkingExpanded,
    compactMode,
    sidebarOpen,
    rightPanelOpen,
    sessions,
    sessionId,
    bottomAnchorMargin,
    showWelcome,
    memoryFile,
    model,
    cwd,
    hiddenLines,
    constrainHeight,
    visibleMessages,
    isRunning,
    pendingPermission,
    status,
    footerRef,
    suggestions,
    suggestSelectedIdx,
    availableSkillsForInput,
    tokens,
    themeName,
    activeAgent,
    agentStatus,
    routingLog,
    registeredTools,
    activeSkills,
  } = state;

  const { columns } = useTerminalSize();
  const rightPanelWidth = Math.max(Math.floor(columns / 3), 24);

  return (
    <Box flexDirection="row" flexGrow={1}>
      {sidebarOpen && (
        <Sidebar sessions={sessions} currentSessionId={sessionId} />
      )}

      <Box flexDirection="column" flexGrow={1}>
        <Box flexDirection="column" flexGrow={1} justifyContent="flex-end">
          <Box flexGrow={1} />
          {showWelcome && <WelcomeScreen memoryFile={memoryFile} model={model} cwd={cwd} />}

          {hiddenLines > 0 && constrainHeight && (
            <Box paddingLeft={2}>
              <Text color={theme.text.secondary}>
                ↑ {hiddenLines} lines hidden · ctrl+l to expand
              </Text>
            </Box>
          )}

          <Box flexDirection="column" justifyContent="flex-end">
            {visibleMessages.map(msg => (
              <MessageRow key={msg.id} msg={msg} thinkingExpanded={thinkingExpanded} compactMode={compactMode} isPending={isRunning} />
            ))}
          </Box>

          <LoadingIndicator
            isActive={isRunning && !pendingPermission}
            isWaiting={!!pendingPermission}
            status={status}
          />

          {pendingPermission && (
            <PermissionModal
              request={pendingPermission}
              onGrantOnce={actions.onGrantOnce}
              onGrantSession={actions.onGrantSession}
              onDeny={actions.onDeny}
            />
          )}
        </Box>

        <Box flexDirection="column" ref={footerRef}>
          {suggestions.length > 0 && !isRunning && !pendingPermission && (
            <SuggestionsBar suggestions={suggestions} selectedIdx={suggestSelectedIdx} />
          )}

          <InputBox
            onSubmit={actions.handleSubmit}
            disabled={isRunning || !!pendingPermission}
            availableSkills={availableSkillsForInput}
          />
          <StatusBar cwd={cwd} model={model} tokens={tokens} maxTokens={state.maxTokens} status={status} thinkingExpanded={thinkingExpanded} compactMode={compactMode} themeName={themeName} />
        </Box>
      </Box>

      {rightPanelOpen && (
        <RightPanel
          tools={registeredTools}
          activeAgent={activeAgent}
          agentStatus={agentStatus}
          activeSkills={activeSkills}
          routingLog={routingLog}
          width={rightPanelWidth}
        />
      )}
    </Box>
  );
}
