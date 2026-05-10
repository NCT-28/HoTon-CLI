import React, { createContext, useContext } from 'react';
import type { DOMElement } from 'ink';
import type { ChatMessage } from '../MessageList.js';
import type { Session } from '../../db.js';
import type { PermissionRequest } from '../../permission/index.js';

export interface AppLayoutState {
  staticKey: number;
  messages: ChatMessage[];
  thinkingExpanded: boolean;
  compactMode: boolean;
  sidebarOpen: boolean;
  rightPanelOpen: boolean;
  sessions: Session[];
  sessionId: string;
  bottomAnchorMargin: number;
  showWelcome: boolean;
  memoryFile: string | null;
  model: string;
  cwd: string;
  hiddenLines: number;
  constrainHeight: boolean;
  visibleMessages: ChatMessage[];
  isRunning: boolean;
  pendingPermission: PermissionRequest | null;
  status: string;
  footerRef: React.RefObject<DOMElement>;
  suggestions: string[];
  suggestSelectedIdx: number;
  availableSkillsForInput: { name: string; desc: string }[];
  tokens: { input: number; output: number };
  maxTokens: number;
  themeName: string;
  activeAgent: string | null;
  agentStatus: 'idle' | 'running';
  routingLog: Array<{ time: string; type: string; role: string }>;
  registeredTools: string[];
  activeSkills: { name: string; desc: string }[];
}

export interface AppLayoutActions {
  onGrantOnce: () => void;
  onGrantSession: () => void;
  onDeny: () => void;
  handleSubmit: (value: string) => void;
}

interface AppLayoutContextValue {
  state: AppLayoutState;
  actions: AppLayoutActions;
}

const AppLayoutContext = createContext<AppLayoutContextValue | null>(null);

export function AppLayoutProvider({
  value,
  children,
}: {
  value: AppLayoutContextValue;
  children: React.ReactNode;
}) {
  return (
    <AppLayoutContext.Provider value={value}>
      {children}
    </AppLayoutContext.Provider>
  );
}

export function useAppLayoutContext(): AppLayoutContextValue {
  const ctx = useContext(AppLayoutContext);
  if (!ctx) {
    throw new Error('useAppLayoutContext must be used within AppLayoutProvider');
  }
  return ctx;
}
