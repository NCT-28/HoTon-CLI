import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { useApp, useInput, Key, type DOMElement, measureElement } from 'ink';
import { v4 as uuidv4 } from 'uuid';
import * as path from 'path';
import * as fs from 'fs';
import { ChatMessage } from './MessageList.js';
import { CompactModeProvider, useCompactMode } from './CompactModeContext.js';
import { listThemeNames } from './theme.js';
import { setActiveThemeName } from './utils/semanticColors.js';
import { findLastSafeSplitPoint } from './utils/markdownUtilities.js';
import { useTerminalSize } from './hooks/useTerminalSize.js';
import { DefaultAppLayout } from './layouts/DefaultAppLayout.js';
import { AppLayoutProvider } from './contexts/AppLayoutContext.js';
import { KeypressProvider } from './contexts/KeypressContext.js';
import { AgentLoop, AnthropicMessage } from '../agent/index.js';
import { PermissionService, PermissionRequest } from '../permission/index.js';
import { HotonClient } from '../client/index.js';
import { ToolRegistry } from '../tools/index.js';
import { ConfigManager } from '../config.js';
import { getDb, listSessions, createSession, Session, addMessage, getMessages, clearMessages, touchSession, updateSessionSummary } from '../db.js';
import { BashTool } from '../tools/bash.js';
import { WriteTool } from '../tools/write.js';
import { EditTool } from '../tools/edit.js';
import { ViewTool } from '../tools/view.js';
import { GrepTool } from '../tools/grep.js';
import { GlobTool } from '../tools/glob.js';
import { LsTool } from '../tools/ls.js';
import { FetchTool } from '../tools/fetch.js';
import { DiagnosticsTool } from '../tools/diagnostics.js';
import { AgentTool } from '../tools/agent.js';
import { RoleRouterTool } from '../roles/tool.js';
import { classifyRequirement } from '../roles/classifier.js';
import type { Role } from '../roles/types.js';
import { SubagentManager } from '../subagents/manager.js';
import { buildSystemPrompt, modelIsCloud, generateSuggestions, summarizeConversation, trackSuggestionDismissed, trackSuggestionAccepted, detectContext } from '../prompt/index.js';
import { translateToEnglish, needsTranslation } from '../prompt/translation.js';
import { setSuggestionsBarActive } from './suggestionsState.js';
import type { ActiveSkill } from '../prompt/index.js';
import { SkillManager } from '../skills/index.js';
import { buildMemoryBlock, extractMemories, loadAllMemories, forgetMatching, EXTRACT_EVERY_N_TURNS } from '../memory/index.js';
import {
  IDLE_SPECULATION,
  startSpeculation,
  acceptSpeculation,
  abortSpeculation,
} from '../speculation/index.js';
import type { SpeculationState } from '../speculation/index.js';
import { reportFrameRendered, profilerStart, profilerStop } from './profiler.js';
import { DebugProfiler } from './components/DebugProfiler.js';
import { useResizeObserver } from './hooks/useResizeObserver.js';
import { useFlickerDetector } from './hooks/useFlickerDetector.js';
import { useKeypress } from './hooks/useKeypress.js';
import { KeypressPriority } from './contexts/KeypressContext.js';
import { RightPanel } from './RightPanel.js';

// When live assistant content exceeds this many lines, auto-split the head
// into <Static> to keep the live area small and reduce flicker.
const LIVE_SPLIT_THRESHOLD_LINES = 30;

function uniqueNonEmptySuggestions(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of items) {
    const normalized = item.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
    if (!normalized) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
    if (result.length >= 3) break;
  }

  return result;
}

/**
 * Estimate how many terminal rows a ChatMessage will occupy.
 * Used by constrainHeight to decide which live messages fit in the viewport.
 * This is intentionally an over-estimate (better to hide a few extra lines
 * than to let messages spill below the InputBox).
 */
function estimateMsgLines(msg: { role: string; content: string; toolName?: string }, cols: number): number {
  const contentWidth = Math.max(cols - 4, 20); // subtract prefix + padding
  switch (msg.role) {
    case 'tool_call':
      return 1;
    case 'tool_result': {
      // Truncation rules match MessageList.tsx maxResultLines()
      const tool = msg.toolName ?? '';
      const maxLines =
        tool === 'view' ? 1 :
        tool === 'edit' || tool === 'write' ? 2 :
        tool === 'ls' || tool === 'glob' ? 5 :
        tool === 'grep' ? 6 :
        tool === 'bash' ? 9 :
        7;
      const actual = Math.min(msg.content.split('\n').length + 1, maxLines);
      return actual + 1; // +1 for marginBottom
    }
    case 'thinking':
      return 2; // collapsed by default
    default: {
      // Count lines including word-wrap
      let lines = 0;
      for (const line of msg.content.split('\n')) {
        lines += Math.max(1, Math.ceil(Math.max(line.length, 1) / contentWidth));
      }
      return lines + 1; // +1 for marginBottom
    }
  }
}

interface AppProps {
  initialSessionId?: string;
  providerId?: string;
  model?: string;
  maxTokens?: number;
}

function AppContainer({ initialSessionId, providerId, model: modelProp, maxTokens = 8096 }: AppProps) {
  const { exit } = useApp();
  const config = ConfigManager.load();
  const cwd = process.cwd();
  const model = modelProp ?? config.default_model ?? 'claude-3-5-sonnet-20241022';
  const { rows: terminalRows, columns } = useTerminalSize();

  // Stable refs — never recreated on re-render
  const dbRef = useRef(getDb());
  const permissionSvcRef = useRef(new PermissionService());
  const clientRef = useRef(new HotonClient(config.server_url, config));
  const subagentManagerRef = useRef(new SubagentManager());
  const registryRef = useRef<ToolRegistry | null>(null);
  if (!registryRef.current) {
    const reg = new ToolRegistry();
    reg.register(new BashTool());
    reg.register(new WriteTool());
    reg.register(new EditTool());
    reg.register(new ViewTool());
    reg.register(new GrepTool());
    reg.register(new GlobTool());
    reg.register(new LsTool());
    reg.register(new FetchTool());
    reg.register(new DiagnosticsTool());
    // AgentTool gets a reference to the registry so it can build sub-registries
    reg.register(new AgentTool(
      new HotonClient(config.server_url, config),
      model,
      providerId,
      maxTokens,
      reg,
      subagentManagerRef.current,
      cwd,
    ));
    reg.register(new RoleRouterTool(
      new HotonClient(config.server_url, config),
      model,
      maxTokens,
      subagentManagerRef.current,
      reg,
      permissionSvcRef.current,
      cwd,
      providerId,
    ));
    registryRef.current = reg;
  }

  // Streaming token buffer — accumulate tokens, flush to state at 150ms intervals
  const tokenBufRef = useRef('');
  const flushTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Tracks the accumulated live assistant content between splits.
  // Reset on every stopStreamFlush so the next request starts fresh.
  const liveContentRef = useRef('');

  // Stable ID for the current streaming assistant message — avoids creating
  // multiple assistant entries when thinking events interleave with token flushes.
  const liveAssistantIdRef = useRef<string>('');

  const startStreamFlush = useCallback(() => {
    if (flushTimerRef.current) return;
    // Assign a stable ID for this streaming session's assistant message
    if (!liveAssistantIdRef.current) liveAssistantIdRef.current = uuidv4();

    flushTimerRef.current = setInterval(() => {
      const chunk = tokenBufRef.current;
      if (!chunk) return;
      tokenBufRef.current = '';

      // Append incoming chunk to our content tracker
      liveContentRef.current += chunk;
      const fullContent = liveContentRef.current;
      const assistantId = liveAssistantIdRef.current;

      // Auto-split: when the live area exceeds the threshold, move the completed
      // head (up to the last safe markdown split point) into messages and
      // keep the tail in liveContent state for ongoing updates.
      if (fullContent.split('\n').length > LIVE_SPLIT_THRESHOLD_LINES) {
        const splitAt = findLastSafeSplitPoint(fullContent);
        if (splitAt > 0 && splitAt < fullContent.length) {
          const head = fullContent.slice(0, splitAt);
          const tail = fullContent.slice(splitAt);
          liveContentRef.current = tail;

          // Move completed head to messages, tail stays in liveContent
          setMessages(prev => [...prev,
            { id: uuidv4(), role: 'assistant' as const, content: head },
          ]);
          // Update liveContent state instead of messages for the tail
          setLiveContent(tail);
          return;
        }
      }

      // Normal flush: update liveContent state (separate from messages)
      // This prevents the messages array from changing on every 150ms tick,
      // which was causing all MessageRow components to re-render
      setLiveContent(fullContent);
    }, 150); // 150ms batching: smooth streaming with fewer re-renders
  }, []);

  // Stop the flush timer and flush remaining buffer.
  // On finalize (done/error): move final liveContent to messages.
  // On non-finalize (tool call): just stop timer, liveContent continues later.
  const stopStreamFlush = useCallback((finalize = false) => {
    if (flushTimerRef.current) {
      clearInterval(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const remaining = tokenBufRef.current;
    tokenBufRef.current = '';
    const finalContent = liveContentRef.current + remaining;

    // Capture the ID before we potentially clear it
    const assistantId = liveAssistantIdRef.current;

    // Only reset for next streaming session if this is a final flush (done/error)
    if (finalize) {
      liveContentRef.current = '';
      liveAssistantIdRef.current = '';
    }

    // On finalize: move accumulated live content to messages as completed assistant
    if (finalize && finalContent) {
      setMessages(prev => {
        // If we have a valid assistantId, remove only that one to avoid duplicates
        if (assistantId) {
          const withoutOldAssistant = prev.filter(m => m.role !== 'assistant' || m.id !== assistantId);
          return [...withoutOldAssistant, { id: uuidv4(), role: 'assistant' as const, content: finalContent }];
        }
        // No valid ID (finalize already cleared it) — just append
        return [...prev, { id: uuidv4(), role: 'assistant' as const, content: finalContent }];
      });
      // Clear liveContent now that it's been moved to messages
      setLiveContent('');
    }
    // On non-finalize (tool call): liveContent stays, will continue when streaming resumes
  }, []);

  const [sessionId, setSessionId] = useState<string>(() => {
    const sid = initialSessionId ?? uuidv4();
    if (!initialSessionId) createSession(dbRef.current, sid);
    return sid;
  });

  // Detect HoTon.md once at startup
  const memoryPath = path.join(cwd, 'HoTon.md');
  const memoryFileRef = useRef<string | null>(fs.existsSync(memoryPath) ? 'HoTon.md' : null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const messagesRef = useRef<ChatMessage[]>([]);
  const [staticKey, setStaticKey] = useState(0);
  // Separate state for live streaming content — prevents messages array
  // from changing on every 150ms flush, which caused all MessageRow to re-render
  const [liveContent, setLiveContent] = useState('');

  // refreshMessages: clear terminal on resize
  const refreshMessages = useCallback(() => {
    process.stdout.write('\x1B[2J\x1B[3J\x1B[H');
    setStaticKey(k => k + 1);
  }, []);

  // Re-render messages when terminal is resized
  useEffect(() => {
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        refreshMessages();
        resizeTimer = null;
      }, 120);
    };
    process.stdout.on('resize', onResize);
    return () => {
      process.stdout.off('resize', onResize);
      if (resizeTimer) clearTimeout(resizeTimer);
    };
  }, [refreshMessages]);

  // Cleanup flush timer on unmount to prevent memory leak
  useEffect(() => {
    return () => {
      if (flushTimerRef.current) {
        clearInterval(flushTimerRef.current);
        flushTimerRef.current = null;
      }
    };
  }, []);

  const [sessions, setSessions] = useState<Session[]>(() => listSessions(dbRef.current));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [tokens, setTokens] = useState({ input: 0, output: 0 });
  const [pendingPermission, setPendingPermission] = useState<PermissionRequest | null>(null);
  const [status, setStatus] = useState('ready');
  const [thinkingExpanded, setThinkingExpanded] = useState(false);
  const [themeName, setThemeName] = useState('dark');
  const { compactMode, toggleCompact } = useCompactMode();

  // Suggested follow-up questions shown after each assistant response
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestSelectedIdx, setSuggestSelectedIdx] = useState(0);
  // Stores the last user message text so generateSuggestions can reference it
  const lastUserInputRef = useRef('');
  // AbortController for cancelling in-flight suggestion generation
  const suggestionAbortRef = useRef<AbortController | null>(null);
  // Stores the context of the last generated suggestions for feedback tracking
  const lastSuggestionContextRef = useRef('general');

  // Active skills loaded via /skill <name> — injected into the system prompt
  const [activeSkills, setActiveSkills] = useState<ActiveSkill[]>([]);
  const activeSkillsRef = useRef<ActiveSkill[]>([]);
  const skillManagerRef = useRef(new SkillManager());

  // Right panel — active agent tracking and routing log
  const [activeAgent, setActiveAgent] = useState<string | null>(null);
  const [agentStatus, setAgentStatus] = useState<'idle' | 'running'>('idle');
  const [routingLog, setRoutingLog] = useState<Array<{ time: string; type: string; role: string }>>([]);
  const [registeredTools] = useState<string[]>(() =>
    registryRef.current ? registryRef.current.list().map(t => t.name()) : [],
  );

  // Keep refs in sync with state
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => { activeSkillsRef.current = activeSkills; }, [activeSkills]);

  // Speculation engine — pre-executes accepted suggestions in background
  const speculationRef = useRef<SpeculationState>(
    IDLE_SPECULATION as SpeculationState,
  );

  // Extraction turn counter — fire extraction every EXTRACT_EVERY_N_TURNS turns
  const extractionTurnCountRef = useRef(0);

  // Skill names + descriptions for InputBox autocomplete
  const availableSkillsForInput = React.useMemo(
    () => skillManagerRef.current.listSkills(cwd).map(s => ({ name: s.name, desc: s.description })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cwd],
  );

  // ── Viewport-constrained layout ─────────────────────────────────────────
  // constrainHeight=true: live content is capped to the available rows so
  // InputBox is always visible at the bottom (qwen-cli pattern).
  // ctrl+l toggles to unconstrained view (show all lines).
  const [constrainHeight, setConstrainHeight] = useState(true);
  const footerRef = useRef<DOMElement>(null);
  const [footerHeight, setFooterHeight] = useState(5);

  // ResizeObserver for footer measurement - real-time, no re-render issues
  const { measureRef: resizeObserverRef } = useResizeObserver();

  // Flicker detection
  const rootUiRef = useRef<DOMElement>(null);
  useFlickerDetector(rootUiRef, terminalRows, constrainHeight);

  // Re-measure footer only when the factors that affect its height change:
  // SuggestionsBar visibility, running state, terminal dimensions, pending permission.
  // Intentionally NOT running after every render — that caused double re-renders
  // on every keystroke/streaming tick, making the full-screen live area flicker.
  useLayoutEffect(() => {
    if (footerRef.current) {
      const { height } = measureElement(footerRef.current);
      if (height > 0) setFooterHeight(prev => (prev !== height ? height : prev));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestions.length, isRunning, !!pendingPermission, columns, terminalRows]);

  // Sync suggestionsBarActive state synchronously so InputBox useInput sees updated value
  useLayoutEffect(() => {
    setSuggestionsBarActive(suggestions.length > 0 && !isRunning && !pendingPermission);
  }, [suggestions.length, isRunning, pendingPermission]);

  // Rows available for live messages (terminal height minus footer minus
  // 1 row for LoadingIndicator minus 1 row safety margin).
  const availableContentHeight = constrainHeight
    ? Math.max(terminalRows - footerHeight - 2, 4)
    : Infinity;

  // NOTE: elapsed time is managed inside LoadingIndicator to avoid App re-renders every second

  useEffect(() => {
    setActiveThemeName(themeName);
  }, [themeName]);

  useEffect(() => {
    const svc = permissionSvcRef.current;
    const handler = (req: PermissionRequest) => setPendingPermission(req);
    svc.on('request', handler);
    return () => { svc.off('request', handler); };
  }, []);

  useInput((_input: string, key: Key) => {
    if (key.ctrl && _input === 's') setSidebarOpen(o => !o);
    if (key.ctrl && _input === 'r') setRightPanelOpen(o => !o);
    if (key.ctrl && _input === 't') setThinkingExpanded(e => !e);
    if (key.ctrl && _input === 'm') toggleCompact();
    if (key.ctrl && _input === 'l') setConstrainHeight(c => !c);
    if (key.ctrl && _input === 'n') {
      const sid = uuidv4();
      createSession(dbRef.current, sid);
      setSessionId(sid);
      setMessages([]);
      setSuggestions([]);
      setSuggestSelectedIdx(0);
      refreshMessages();
      setSessions(listSessions(dbRef.current));
    }
    if ((key.ctrl && _input === 'c') || _input === 'q') {
      if (!isRunning) exit();
    }

    // Suggestion bar navigation — only when bar is visible and CLI is idle
    if (suggestions.length > 0 && !isRunning && !pendingPermission) {
      const totalItems = suggestions.length + 1; // +1 for "Other"
      if (key.upArrow) {
        setSuggestSelectedIdx(i => Math.max(0, i - 1));
        return;
      }
      if (key.downArrow) {
        setSuggestSelectedIdx(i => Math.min(totalItems - 1, i + 1));
        return;
      }
      if (key.return) {
        const sel = suggestSelectedIdx;
        if (sel < suggestions.length) {
          trackSuggestionAccepted(lastSuggestionContextRef.current);
          setSuggestions([]);
          setSuggestSelectedIdx(0);
          setSuggestionsBarActive(false);
          handleSubmit(suggestions[sel]);
          return;
        }
        // "Other" selected: dismiss bar and pass Enter to InputBox so user can type
        trackSuggestionDismissed(lastSuggestionContextRef.current);
        setSuggestions([]);
        setSuggestSelectedIdx(0);
        setSuggestionsBarActive(false);
        // Do NOT return — let InputBox handle Enter (will clear input if empty)
      }
      if (key.escape) {
        trackSuggestionDismissed(lastSuggestionContextRef.current);
        setSuggestions([]);
        setSuggestSelectedIdx(0);
        setSuggestionsBarActive(false);
        abortSpeculation(speculationRef.current).catch(() => {});
        speculationRef.current = IDLE_SPECULATION as SpeculationState;
        return;
      }
      // Any printable char → dismiss bar; the char will also be handled by InputBox
      if (!key.ctrl && !key.meta && _input && _input.length === 1) {
        trackSuggestionDismissed(lastSuggestionContextRef.current);
        setSuggestions([]);
        setSuggestSelectedIdx(0);
        setSuggestionsBarActive(false);
        // Do NOT return — let InputBox receive this char normally
      }
    }
  });

  // Route messages: all messages go into the unified messages state.
  const addMsg = useCallback((msg: Omit<ChatMessage, 'id'>) => {
    const m: ChatMessage = { ...msg, id: uuidv4() };
    setMessages(prev => [...prev, m]);
  }, []);

  // Expand @filename references into file content blocks.
  // Returns { expanded: string, files: string[] } so we can show which files were embedded.
  function expandAtFiles(input: string): { expanded: string; files: string[] } {
    const files: string[] = [];
    const expanded = input.replace(/@([\w./\-]+)/g, (_match, filePath) => {
      const abs = path.isAbsolute(filePath) ? filePath : path.join(cwd, filePath);
      try {
        const stat = fs.statSync(abs);
        if (stat.size > 100 * 1024) {
          return `@${filePath} [file too large — ${Math.round(stat.size / 1024)}KB > 100KB limit]`;
        }
        const content = fs.readFileSync(abs, 'utf-8');
        files.push(filePath);
        return `\n<file path="${filePath}">\n${content}\n</file>`;
      } catch {
        return `@${filePath} [file not found in ${cwd}]`;
      }
    });
    return { expanded, files };
  }

  const handleSubmit = useCallback(async (userInput: string) => {
    if (isRunning) return;
    const db = dbRef.current;
    const permissionSvc = permissionSvcRef.current;
    const registry = registryRef.current!;

    // Clear any lingering suggestions on new input
    suggestionAbortRef.current?.abort();
    suggestionAbortRef.current = null;
    setSuggestions([]);
    setSuggestSelectedIdx(0);

    // Handle slash commands locally
    const trimmed = userInput.trim();
    if (trimmed.startsWith('/')) {
      const parts = trimmed.split(/\s+/);
      const cmd = parts[0];
      switch (cmd) {
        case '/help':
          addMsg({ role: 'info', content: 'Commands: /help /clear /summarize /skill /skills /agents /memory /forget /model /session /theme /compact /exit\n@filename to include file contents\nCtrl+T: expand/collapse thinking · Ctrl+S: sidebar · Ctrl+N: new session · Ctrl+M: compact mode · Ctrl+C/q: quit' });
          return;
        case '/clear':
          setMessages([]);
          setSuggestions([]);
          setActiveSkills([]);
          extractionTurnCountRef.current = 0;
          abortSpeculation(speculationRef.current).catch(() => {});
          speculationRef.current = IDLE_SPECULATION as SpeculationState;
          refreshMessages();
          return;
        case '/exit':
          exit();
          return;
        case '/session':
          addMsg({ role: 'info', content: `Session: ${sessionId}\nModel: ${model}\nTokens used: ${tokens}` });
          return;
        case '/model':
          addMsg({ role: 'info', content: `Current model: ${model}\nChange with: hoton chat --model <name>` });
          return;
        case '/theme': {
          const available = listThemeNames();
          if (parts[1] && available.includes(parts[1])) {
            setThemeName(parts[1]);
            addMsg({ role: 'info', content: `Theme set to: ${parts[1]}` });
          } else {
            addMsg({ role: 'info', content: `Available themes: ${available.join(', ')}\nUsage: /theme <name>` });
          }
          return;
        }
        case '/compact':
          toggleCompact();
          addMsg({ role: 'info', content: `Compact mode: ${compactMode ? 'OFF' : 'ON'}` });
          return;
        case '/summarize': {
          const dbMsgsSummarize = getMessages(db, sessionId);
          if (dbMsgsSummarize.length === 0) {
            addMsg({ role: 'info', content: 'Nothing to summarize yet.' });
            return;
          }
          setIsRunning(true);
          setStatus('summarizing...');
          const historyToSummarize: AnthropicMessage[] = dbMsgsSummarize.map(m => ({
            role: m.role as 'user' | 'assistant',
            content: (() => { try { return JSON.parse(m.content); } catch { return m.content; } })(),
          }));
          try {
            const summary = await summarizeConversation(clientRef.current, model, providerId, historyToSummarize);
            if (summary) {
              // Replace db messages with a compact summary exchange
              clearMessages(db, sessionId);
              addMessage(db, {
                session_id: sessionId,
                role: 'user',
                content: JSON.stringify([{ type: 'text', text: '[Conversation history — see summary below]' }]),
                created_at: Date.now(),
              });
              addMessage(db, {
                session_id: sessionId,
                role: 'assistant',
                content: JSON.stringify([{ type: 'text', text: summary }]),
                created_at: Date.now(),
              });
              updateSessionSummary(db, sessionId, summary);
              // Refresh UI: clear existing messages and show the summary
              setMessages([]);
              setSuggestions([]);
              refreshMessages();
              addMsg({ role: 'info', content: `📝 Conversation summarized (${dbMsgsSummarize.length} messages → 1 summary)` });
              addMsg({ role: 'assistant', content: summary });
            } else {
              addMsg({ role: 'error', content: 'Summarization failed — model returned empty response.' });
            }
          } catch (e: any) {
            addMsg({ role: 'error', content: `Summarization error: ${e.message}` });
          }
          setIsRunning(false);
          setStatus('ready');
          return;
        }
        case '/skills': {
          const allSkills = skillManagerRef.current.listSkills(cwd);
          if (allSkills.length === 0) {
            addMsg({ role: 'info', content: 'No skills found.\n\nCreate a skill at: .hoton/skills/<name>/SKILL.md\n\nSKILL.md format:\n---\nname: my-skill\ndescription: What this skill does\n---\nSkill instructions here...' });
          } else {
            const activeNames = new Set(activeSkills.map(s => s.name));
            const sorted = [...allSkills].sort((a, b) => a.name.localeCompare(b.name));
            // Separate active and inactive
            const activeList = sorted.filter(s => activeNames.has(s.name));
            const inactiveList = sorted.filter(s => !activeNames.has(s.name));
            // Calculate available space: terminal - footer - active section - header lines - buffer
            const headerLines = 4; // "Available (N):" + blank line + prompt overhead + cursor line
            const maxAvailable = terminalRows - footerHeight - activeList.length - headerLines;
            const maxShow = Math.max(5, Math.min(inactiveList.length, maxAvailable));
            const lines: string[] = [];
            if (activeList.length > 0) {
              lines.push(`Active (${activeList.length}):`);
              for (const s of activeList) {
                lines.push(`  ✓ ${s.name} ${s.description ? `— ${s.description}` : ''}`);
              }
              lines.push('');
            }
            lines.push(`Available (${inactiveList.length}):`);
            for (let i = 0; i < maxShow; i++) {
              const s = inactiveList[i];
              const level = s.level === 'project' ? ' [proj]' : s.level === 'builtin' ? ' [builtin]' : '';
              lines.push(`  ${s.name}${level}${s.description ? ` — ${s.description}` : ''}`);
            }
            const hidden = inactiveList.length - maxShow;
            if (hidden > 0) {
              lines.push(`  ... and ${hidden} more (use /skill <name> to activate)`);
            }
            addMsg({ role: 'info', content: lines.join('\n') });
          }
          return;
        }
        case '/skill': {
          const skillName = parts[1];
          if (!skillName) {
            const allSkills = skillManagerRef.current.listSkills(cwd);
            const names = allSkills.map(s => s.name).join(', ') || '(none)';
            addMsg({ role: 'info', content: `Usage: /skill <name>\nAvailable: ${names}\nActive: ${activeSkills.map(s => s.name).join(', ') || '(none)'}` });
            return;
          }
          const isActive = activeSkills.some(s => s.name === skillName);
          if (isActive) {
            setActiveSkills(prev => prev.filter(s => s.name !== skillName));
            addMsg({ role: 'info', content: `⬅ Skill deactivated: ${skillName}` });
          } else {
            const skill = skillManagerRef.current.getSkill(skillName, cwd);
            if (!skill) {
              addMsg({ role: 'error', content: `Skill not found: "${skillName}". Run /skills to list available skills.` });
            } else {
              const newSkill = { name: skill.name, description: skill.description, content: skill.content };
              const newSkills = [...activeSkills, newSkill];
              activeSkillsRef.current = newSkills; // update ref immediately
              setActiveSkills(newSkills);           // update state for UI
              addMsg({ role: 'info', content: `✅ Skill activated: ${skill.name}\n${skill.description ? `> ${skill.description}` : ''}` });
              // Execute the skill immediately after activation
              handleSubmit(skillName);
            }
          }
          return;
        }
        case '/agents': {
          const allAgents = subagentManagerRef.current.listAgents(cwd);
          const lines = allAgents.map(a => {
            const lvl = a.level === 'builtin' ? '(builtin)' : `(${a.level})`;
            const tools = a.tools ? ` [tools: ${a.tools.join(', ')}]` : '';
            return `  ${a.name} ${lvl}${tools}\n    ${a.description}`;
          });
          addMsg({ role: 'info', content: `Available subagents:\n${lines.join('\n\n')}\n\nThe AI uses these automatically via the agent() tool.` });
          return;
        }
        case '/memory': {
          const memories = loadAllMemories(cwd);
          if (memories.length === 0) {
            addMsg({ role: 'info', content: '🧠 No long-term memories yet.\n\nMemories are extracted automatically from conversations and stored in .hoton/memory/.' });
          } else {
            const grouped: Record<string, string[]> = {};
            for (const m of memories) {
              if (!grouped[m.category]) grouped[m.category] = [];
              const tags = m.tags.length ? ` [${m.tags.join(', ')}]` : '';
              grouped[m.category].push(`  • ${m.content}${tags} (${m.importance.toFixed(1)})`);
            }
            const lines: string[] = [`🧠 Long-term memories (${memories.length} entries):`];
            for (const [cat, items] of Object.entries(grouped)) {
              lines.push(`\n${cat.charAt(0).toUpperCase() + cat.slice(1)}:`);
              lines.push(...items);
            }
            lines.push('\nUse /forget <text> to delete entries matching text.');
            addMsg({ role: 'info', content: lines.join('\n') });
          }
          return;
        }
        case '/forget': {
          const query = parts.slice(1).join(' ').trim();
          if (!query) {
            addMsg({ role: 'info', content: 'Usage: /forget <text>\nDeletes all memory entries containing the given text or tag.' });
            return;
          }
          const deleted = forgetMatching(cwd, query);
          if (deleted === 0) {
            addMsg({ role: 'info', content: `No memories matched "${query}".` });
          } else {
            addMsg({ role: 'info', content: `🗑 Deleted ${deleted} memory entr${deleted === 1 ? 'y' : 'ies'} matching "${query}".` });
          }
          return;
        }
        default: {
          // Check if cmd matches a skill shortcut: /review → activate skill
          // /review <message> → activate skill + send message immediately
          const shortcutName = cmd.slice(1); // strip leading /
          const shortcutSkill = skillManagerRef.current.getSkill(shortcutName, cwd);
          if (shortcutSkill) {
            const isActive = activeSkillsRef.current.some(s => s.name === shortcutName);
            const inlineMsg = parts.slice(1).join(' ').trim(); // text after /skill-name

            if (!isActive) {
              const newSkills = [...activeSkillsRef.current, { name: shortcutSkill.name, description: shortcutSkill.description, content: shortcutSkill.content }];
              activeSkillsRef.current = newSkills; // update ref immediately
              setActiveSkills(newSkills);           // update state for UI
              addMsg({ role: 'info', content: `✅ Skill activated: ${shortcutSkill.name}` });
            }

            if (inlineMsg) {
              // Call handleSubmit directly — activeSkillsRef.current is already updated
              handleSubmit(inlineMsg);
            } else {
              // Execute the skill immediately after activation — pass skill name as message
              handleSubmit(shortcutName);
            }
            return;
          }
          addMsg({ role: 'error', content: `Unknown command: ${cmd}. Try /help.` });
          return;
        }
      }
    }

    // Store for later use in suggestion generation
    lastUserInputRef.current = userInput;

    // Show original input in UI, send expanded version to agent
    addMsg({ role: 'user', content: userInput });
    const { expanded: expandedInput, files: embeddedFiles } = expandAtFiles(userInput);
    if (embeddedFiles.length > 0) {
      addMsg({ role: 'info', content: `📎 Embedded: ${embeddedFiles.join(', ')}` });
    }

    // Translate non-ASCII input to English for LMR (original shown to user above)
    const translatedInput = needsTranslation(expandedInput)
      ? await translateToEnglish(expandedInput, clientRef.current, model, providerId)
      : expandedInput;

    setIsRunning(true);
    setStatus('thinking...');

    addMessage(db, {
      session_id: sessionId,
      role: 'user',
      content: JSON.stringify([{ type: 'text', text: translatedInput }]),
      created_at: Date.now(),
    });

    // ── Auto-role routing ──────────────────────────────────────────────────
    const classification = classifyRequirement(userInput);
    const autoRole: Role = classification.type === 'bugfix' || classification.type === 'refactor'
      ? 'dev'
      : classification.type === 'test'
      ? 'qa'
      : classification.type === 'feature'
      ? 'ba'
      : 'pm';
    const roleLabel = autoRole.toUpperCase();
    setActiveAgent(roleLabel);
    setAgentStatus('running');
    const now = new Date();
    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    setRoutingLog(prev => [...prev.slice(-19), { time: timeStr, type: classification.type, role: roleLabel }]);
    // ── End auto-role routing ───────────────────────────────────────────────

    const dbMsgs = getMessages(db, sessionId);
    const history: AnthropicMessage[] = dbMsgs.map(m => ({
      role: m.role as 'user' | 'assistant',
      content: (() => { try { return JSON.parse(m.content); } catch { return m.content; } })(),
    }));

    // ── Speculation fast-path ──────────────────────────────────────────────
    // If speculation already completed for exactly this suggestion, use the
    // pre-computed result: apply overlay files + replay messages from history.
    const spec = speculationRef.current;
    if (spec.status === 'completed' && spec.suggestion === userInput) {
      const specResult = await acceptSpeculation(spec);
      speculationRef.current = IDLE_SPECULATION as SpeculationState;

      // Replay speculated messages (skip index 0 = the user message we already added)
      const specMsgs = specResult.messages.slice(1);
      for (const msg of specMsgs) {
        // Save every message to DB for history continuity
        addMessage(db, {
          session_id: sessionId,
          role: msg.role as 'user' | 'assistant',
          content: JSON.stringify(msg.content),
          created_at: Date.now(),
        });
        // Show assistant text in UI
        if (msg.role === 'assistant' && Array.isArray(msg.content)) {
          for (const block of msg.content as import('../agent/index.js').ContentBlock[]) {
            if (block.type === 'text' && block.text) {
              addMsg({ role: 'assistant', content: block.text });
            } else if (block.type === 'tool_use') {
              addMsg({ role: 'tool_call', content: JSON.stringify(block.input).slice(0, 100), toolName: block.name });
            }
          }
        } else if (msg.role === 'user' && Array.isArray(msg.content)) {
          for (const block of msg.content as import('../agent/index.js').ContentBlock[]) {
            if (block.type === 'tool_result') {
              addMsg({ role: 'tool_result', content: block.content, toolName: '', isError: block.is_error });
            }
          }
        }
      }

      if (specResult.filesApplied.length > 0) {
        const saved = Math.round(specResult.timeSavedMs / 100) / 10;
        addMsg({ role: 'info', content: `⚡ Pre-computed (${saved}s saved) — ${specResult.filesApplied.length} file(s) applied instantly` });
      }

      setIsRunning(false);
      setStatus('ready');
      touchSession(db, sessionId);
      setSessions(listSessions(db));
      return;
    }

    // Abort any still-running speculation before starting a new request
    abortSpeculation(speculationRef.current).catch(() => {});
    speculationRef.current = IDLE_SPECULATION as SpeculationState;
    // ── End speculation fast-path ──────────────────────────────────────────

    const memoryPath = path.join(cwd, 'HoTon.md');
    const memoryContent = fs.existsSync(memoryPath) ? fs.readFileSync(memoryPath, 'utf-8') : '';
    const extractedMemoryBlock = buildMemoryBlock(cwd);
    const systemPrompt = buildSystemPrompt(modelIsCloud(model), cwd, memoryContent, activeSkillsRef.current, extractedMemoryBlock);

    const agent = new AgentLoop({
      client: clientRef.current,
      model,
      maxTokens,
      systemPrompt,
      tools: registry,
      permissionSvc,
      workingDir: cwd,
      providerId,
      db,
    });

    let assistantText = '';

    try {
      for await (const event of agent.run(sessionId, history)) {
        switch (event.type) {
          case 'token':
            assistantText += event.text;
            // Guard against duplicate tokens (some models send same chunk multiple times)
            const lastToken = tokenBufRef.current.endsWith(event.text);
            if (!lastToken) {
              tokenBufRef.current += event.text;
              startStreamFlush();
            }
            break;
          case 'thinking':
            setMessages(prev => {
              const last = prev[prev.length - 1];
              if (last?.role === 'thinking') {
                return [...prev.slice(0, -1), { ...last, content: last.content + event.text }];
              }
              return [...prev, { id: uuidv4(), role: 'thinking', content: event.text }];
            });
            break;
          case 'tool_call':
            // Stop timer and flush buffer, but do NOT move to static yet
            // We want to keep the partial content in liveMessages for continued streaming
            if (flushTimerRef.current) {
              clearInterval(flushTimerRef.current);
              flushTimerRef.current = null;
            }
            // Flush any remaining tokens to liveContentRef
            const toolRemaining = tokenBufRef.current;
            tokenBufRef.current = '';
            if (toolRemaining) {
              liveContentRef.current += toolRemaining;
            }
            addMsg({ role: 'tool_call', content: event.inputPreview, toolName: event.toolName });
            setStatus(`running ${event.toolName}...`);
            break;
          case 'tool_result':
            addMsg({ role: 'tool_result', content: event.content, toolName: event.toolName, isError: event.isError });
            setStatus('thinking...');
            break;
          case 'tool_stream':
            // Update the last tool_result message with streaming content
            // This allows real-time output display for long-running tools
            break;
          case 'token_usage':
            setTokens({ input: event.input, output: event.output });
            break;
          case 'done':
            stopStreamFlush(true); // finalize and move to static
            if (assistantText) {
              addMessage(db, {
                session_id: sessionId,
                role: 'assistant',
                content: JSON.stringify([{ type: 'text', text: assistantText }]),
                created_at: Date.now(),
              });
              // Fire-and-forget: generate follow-up suggestions in background
              const capturedUser = lastUserInputRef.current;
              const capturedAssistant = assistantText;

              // Cancel any in-flight suggestion request
              suggestionAbortRef.current?.abort();
              const abortCtrl = new AbortController();
              suggestionAbortRef.current = abortCtrl;

              generateSuggestions(
                clientRef.current,
                model,
                providerId,
                capturedUser,
                capturedAssistant,
                abortCtrl.signal,
              )
                .then(sug => {
                  if (abortCtrl.signal.aborted) return;
                  const normalizedSuggestions = uniqueNonEmptySuggestions(sug);
                  if (normalizedSuggestions.length > 0) {
                    setSuggestions(normalizedSuggestions);
                    setSuggestSelectedIdx(0);
                    lastSuggestionContextRef.current = detectContext(capturedUser);
                    // Start speculation for the most likely suggestion (index 0)
                    // Abort any previous speculation first
                    abortSpeculation(speculationRef.current).catch(() => {});
                    speculationRef.current = IDLE_SPECULATION as SpeculationState;
                    startSpeculation(
                      clientRef.current,
                      model,
                      providerId,
                      normalizedSuggestions[0],
                      registryRef.current!,
                      cwd,
                    ).then(state => {
                      // Store state — its .status is mutated in-place as the loop progresses
                      speculationRef.current = state;
                    }).catch(() => {});
                  }
                })
                .catch(() => {});
              // Fire-and-forget: extract durable memories every N turns
              extractionTurnCountRef.current += 1;
              if (extractionTurnCountRef.current % EXTRACT_EVERY_N_TURNS === 0) {
                const dbMsgsForExtract = getMessages(db, sessionId);
                const historyForExtract: AnthropicMessage[] = dbMsgsForExtract.map(m => ({
                  role: m.role as 'user' | 'assistant',
                  content: (() => { try { return JSON.parse(m.content); } catch { return m.content; } })(),
                }));
                extractMemories(clientRef.current, model, providerId, historyForExtract, cwd)
                  .catch(() => {});
              }
            }
            touchSession(db, sessionId);
            setSessions(listSessions(db));
            break;
          case 'error':
            stopStreamFlush();
            addMsg({ role: 'error', content: event.message });
            break;
        }
      }
    } catch (e: any) {
      stopStreamFlush();
      addMsg({ role: 'error', content: e.message });
    }

    setIsRunning(false);
    setStatus('ready');
    setPendingPermission(null);
    setAgentStatus('idle');
  }, [isRunning, sessionId, model, providerId, tokens, addMsg, startStreamFlush, stopStreamFlush, toggleCompact, compactMode, exit, refreshMessages]);

  const showWelcome = messages.length === 0;

  // ── Bottom-anchor margin ───────────────────────────────────────────────
  // On the initial/idle screen (no messages yet), push the live area toward
  // the bottom of the terminal so InputBox appears near the bottom.
  // During streaming or after conversation, marginTop=0 — content fills the
  // space naturally. Using marginTop (not height+flexGrow) avoids full-viewport
  // ANSI repaints that caused visible flicker on every keystroke and streaming tick.
  const isIdleEmpty = messages.length === 0 && !isRunning;
  const estimatedWelcomeHeight = showWelcome ? 16 : 0;
  const bottomAnchorMargin = isIdleEmpty
    ? Math.max(0, terminalRows - estimatedWelcomeHeight - footerHeight - 1)
    : 0;

  // Compute the visible slice of messages that fits within availableContentHeight.
  // Walk from the bottom (most recent) upward, accumulating messages until the
  // height budget is exhausted; everything above that is "hidden".
  // Also includes liveContent as a separate "virtual" message at the bottom.
  const { visibleMessages, hiddenLines } = React.useMemo(() => {
    if (availableContentHeight === Infinity) {
      // Unconstrained: show all messages plus live content as virtual message
      const allMsgs = liveContent
        ? [...messages, { id: 'live', role: 'assistant' as const, content: liveContent } as ChatMessage]
        : messages;
      return { visibleMessages: allMsgs, hiddenLines: 0 };
    }

    // Build base messages list including live content
    const baseMessages = liveContent
      ? [...messages, { id: 'live', role: 'assistant' as const, content: liveContent } as ChatMessage]
      : messages;

    if (baseMessages.length === 0) {
      return { visibleMessages: baseMessages, hiddenLines: 0 };
    }
    // Reserve 1 row for the "↑ N lines hidden" banner when content overflows
    const budget = availableContentHeight - 1;
    const lineCounts = baseMessages.map(m => estimateMsgLines(m, columns));
    const total = lineCounts.reduce((a, b) => a + b, 0);
    if (total <= budget) {
      return { visibleMessages: baseMessages, hiddenLines: 0 };
    }
    let used = 0;
    const visible: typeof baseMessages = [];
    let hidden = 0;
    for (let i = baseMessages.length - 1; i >= 0; i--) {
      const h = lineCounts[i]!;
      if (used + h <= budget) {
        visible.unshift(baseMessages[i]!);
        used += h;
      } else {
        hidden += h;
      }
    }
    return { visibleMessages: visible, hiddenLines: hidden };
  }, [messages, liveContent, availableContentHeight, columns]);

  return (
    <AppLayoutProvider
      value={{
        state: {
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
          memoryFile: memoryFileRef.current,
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
          maxTokens,
          themeName,
          activeAgent,
          agentStatus,
          routingLog,
          registeredTools,
          activeSkills: activeSkills.map(s => ({ name: s.name, desc: s.description })),
        },
        actions: {
          onGrantOnce: () => {
            if (!pendingPermission) return;
            permissionSvcRef.current.grantOnce(pendingPermission.id);
            setPendingPermission(null);
          },
          onGrantSession: () => {
            if (!pendingPermission) return;
            permissionSvcRef.current.grantSession(pendingPermission.id, pendingPermission);
            setPendingPermission(null);
          },
          onDeny: () => {
            if (!pendingPermission) return;
            permissionSvcRef.current.deny(pendingPermission.id);
            setPendingPermission(null);
          },
          handleSubmit,
        },
      }}
    >
      <DefaultAppLayout />
    </AppLayoutProvider>
  );
}

export function App(props: AppProps) {
  return <AppContainer {...props} />;
}

export function AppWithProviders(props: AppProps) {
  return (
    <CompactModeProvider>
      <AppContainer {...props} />
    </CompactModeProvider>
  );
}
