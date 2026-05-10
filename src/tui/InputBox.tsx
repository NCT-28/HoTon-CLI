import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { Box, Text, useInput, Key } from 'ink';
import * as fs from 'fs';
import * as path from 'path';
import chalk from 'chalk';
import { useInputHistory } from './hooks/useInputHistory.js';
import { useInputHistoryStore } from './hooks/useInputHistoryStore.js';
import { theme } from './utils/semanticColors.js';
import { stripUnsafeCharacters, cpLen, cpSlice, moveCursorLeft, moveCursorRight, findWordStartBeforeCursor, findWordStartAfterCursor, graphemeSegmenter } from './utils/textUtils.js';
import { isSuggestionsBarActive } from './suggestionsState.js';

interface Props {
  onSubmit: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Available skills for /skill <name> autocomplete. */
  availableSkills?: { name: string; desc: string }[];
}

const SLASH_COMMANDS = [
  { name: '/help',      desc: 'Show this help message' },
  { name: '/clear',     desc: 'Clear all messages' },
  { name: '/summarize', desc: 'Summarize conversation history' },
  { name: '/skill',     desc: 'Activate a skill (/skill <name>)' },
  { name: '/skills',    desc: 'List all available skills' },
  { name: '/agents',    desc: 'List available subagents' },
  { name: '/memory',    desc: 'View long-term memories' },
  { name: '/forget',    desc: 'Delete memories matching text (/forget <text>)' },
  { name: '/model',     desc: 'Show current model' },
  { name: '/session',   desc: 'Show session info' },
  { name: '/theme',     desc: 'Switch theme (/theme <name>)' },
  { name: '/compact',   desc: 'Toggle compact mode' },
  { name: '/exit',      desc: 'Exit HoTon' },
];

function getFileList(cwd: string, prefix: string): string[] {
  try {
    let dir: string;
    let base: string;

    if (prefix.endsWith('/')) {
      dir = path.join(cwd, prefix);
      base = '';
    } else if (prefix.includes('/')) {
      dir = path.join(cwd, path.dirname(prefix));
      base = path.basename(prefix);
    } else {
      dir = cwd;
      base = prefix;
    }

    const entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, 50);
    return entries
      .filter(e => (base === '' || e.name.startsWith(base)) && !e.name.startsWith('.'))
      .map(e => {
        let rel: string;
        if (prefix.endsWith('/')) {
          rel = prefix + e.name;
        } else if (prefix.includes('/')) {
          rel = path.join(path.dirname(prefix), e.name);
        } else {
          rel = e.name;
        }
        return e.isDirectory() ? rel + '/' : rel;
      })
      .slice(0, 8);
  } catch {
    return [];
  }
}

type SuggestMode = 'file' | 'command' | 'skill' | null;

export function InputBox({ onSubmit, disabled = false, placeholder = 'Type your message... (@file, /cmd)', availableSkills = [] }: Props) {
  const [value, setValue] = useState('');
  const [cursor, setCursor] = useState(0);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [fileSuggestions, setFileSuggestions] = useState<string[]>([]);
  const cwd = process.cwd();

  const { inputHistory, addInput } = useInputHistoryStore();

  const handleValueChange = useCallback((v: string) => {
    // Only update value - cursor position is managed by useInput for typing,
    // and should only change via explicit cursor actions (arrow keys, click)
    // or when the entire text is replaced (e.g., history navigation)
    setValue(v);
  }, []);

  const { navigateUp, navigateDown, resetHistoryNav } = useInputHistory({
    userMessages: inputHistory,
    onSubmit,
    isActive: !disabled,
    currentQuery: value,
    onChange: handleValueChange,
  });

  const { mode, triggerStart, query } = useMemo<{
    mode: SuggestMode;
    triggerStart: number;
    query: string;
  }>(() => {
    const textBeforeCursor = value.slice(0, cursor);
    const atMatch = textBeforeCursor.match(/(^|[\s])@([\w./\-]*)$/);
    if (atMatch) {
      const start = textBeforeCursor.lastIndexOf('@');
      return { mode: 'file', triggerStart: start, query: atMatch[2] };
    }
    const skillMatch = textBeforeCursor.match(/(^|\s)\/skill\s+([\w-]*)$/);
    if (skillMatch) {
      const skillCmdEnd = textBeforeCursor.lastIndexOf('/skill ') + '/skill '.length;
      return { mode: 'skill', triggerStart: skillCmdEnd, query: skillMatch[2] };
    }
    const slashMatch = textBeforeCursor.match(/(^|[\s])(\/[\w-]*)$/);
    if (slashMatch && (slashMatch[1] === '' || slashMatch[1] === ' ')) {
      const start = textBeforeCursor.lastIndexOf('/');
      return { mode: 'command', triggerStart: start, query: slashMatch[2] };
    }
    return { mode: null, triggerStart: -1, query: '' };
  }, [value, cursor]);

  useEffect(() => {
    if (mode !== 'file') {
      setFileSuggestions([]);
      return;
    }

    const timer = setTimeout(() => {
      const files = getFileList(cwd, query);
      setFileSuggestions(files);
    }, 150);

    return () => clearTimeout(timer);
  }, [mode, query, cwd]);

  const suggestions = useMemo(() => {
    if (mode === 'file') return fileSuggestions;
    if (mode === 'command') {
      const cmds = SLASH_COMMANDS.filter(c => c.name.startsWith(query || '/'));
      const skillShortcuts = availableSkills
        .filter(s => {
          const skillWithSlash = '/' + s.name;
          const matchesQuery = query.startsWith('/')
            ? skillWithSlash.startsWith(query)
            : skillWithSlash.toLowerCase().startsWith(query.toLowerCase());
          return matchesQuery && !SLASH_COMMANDS.some(c => c.name === '/' + s.name);
        })
        .map(s => '/' + s.name);
      return [...cmds.map(c => c.name), ...skillShortcuts];
    }
    if (mode === 'skill') {
      return availableSkills
        .filter(s => !query || s.name.startsWith(query))
        .map(s => s.name);
    }
    return [];
  }, [mode, query, availableSkills, fileSuggestions]);

  const commandMeta = useMemo(() => {
    if (mode === 'command') {
      const cmds = SLASH_COMMANDS.filter(c => c.name.startsWith(query || '/'));
      const skillShortcuts = availableSkills
        .filter(s => {
          const skillWithSlash = '/' + s.name;
          const matchesQuery = query.startsWith('/')
            ? skillWithSlash.startsWith(query)
            : skillWithSlash.toLowerCase().startsWith(query.toLowerCase());
          return matchesQuery && !SLASH_COMMANDS.some(c => c.name === '/' + s.name);
        })
        .map(s => ({ name: '/' + s.name, desc: `⚡ skill: ${s.desc}` }));
      return [...cmds, ...skillShortcuts];
    }
    if (mode === 'skill') return availableSkills
      .filter(s => !query || s.name.startsWith(query))
      .map(s => ({ name: s.name, desc: s.desc }));
    return null;
  }, [mode, query, availableSkills]);

  const clampedIdx = Math.min(selectedIdx, Math.max(0, suggestions.length - 1));

  const applySuggestion = useCallback((suggestion: string) => {
    const triggerEnd = mode === 'file' ? triggerStart + 1 : triggerStart;
    const before = value.slice(0, triggerEnd);
    const after = cpSlice(value, cursor);
    const newValue = before + suggestion + after;
    const newCursor = cpLen(before + suggestion);
    setValue(newValue);
    setCursor(newCursor);
    setSelectedIdx(0);
  }, [value, cursor, triggerStart, mode]);

  useInput((input: string, key: Key) => {
    if (disabled) return;

    if (suggestions.length > 0) {
      if (key.upArrow) {
        setSelectedIdx(i => Math.max(0, i - 1));
        return;
      }
      if (key.downArrow) {
        setSelectedIdx(i => Math.min(suggestions.length - 1, i + 1));
        return;
      }
      if (key.tab || (key.return && suggestions.length > 0 && clampedIdx < suggestions.length)) {
        if (key.tab || (key.return && mode === 'command')) {
          const exact = value.trim() === suggestions[clampedIdx];
          if (key.return && exact) {
            addInput(value);
            onSubmit(value);
            setValue('');
            setCursor(0);
            setSelectedIdx(0);
            resetHistoryNav();
          } else {
            applySuggestion(suggestions[clampedIdx]);
          }
          return;
        }
      }
      if (key.escape) {
        setValue(v => v);
        setCursor(c => c);
        return;
      }
    }

    const suggestionsBarActive = isSuggestionsBarActive();
    if (suggestions.length === 0 && !suggestionsBarActive && !value.trim()) {
      if (key.upArrow) {
        navigateUp();
        return;
      }
      if (key.downArrow) {
        navigateDown();
        return;
      }
    }
    if (suggestions.length === 0 && value.trim()) {
      if (key.upArrow) { navigateUp(); return; }
      if (key.downArrow) { navigateDown(); return; }
    }

    if (key.return) {
      if (isSuggestionsBarActive() && !value.trim()) return;
      if (value.trim()) {
        addInput(value);
        onSubmit(value);
        setValue('');
        setCursor(0);
        setSelectedIdx(0);
        resetHistoryNav();
      }
      return;
    }

    if (key.backspace || key.delete || input === '\x7f') {
      if (cursor > 0) {
        // Simple code-point aware deletion
        const newValue = cpSlice(value, 0, cursor - 1) + cpSlice(value, cursor);
        setValue(newValue);
        setCursor(cursor - 1);
      }
      setSelectedIdx(0);
      return;
    }

    // Grapheme-aware arrow keys (Alt+Arrow in terminals that don't send meta)
    if (key.leftArrow) {
      setCursor(c => moveCursorLeft(value, c));
      return;
    }
    if (key.rightArrow) {
      setCursor(c => moveCursorRight(value, c));
      return;
    }

    // Ctrl+Word (Alt+Arrow on some terminals sends this)
    if (key.ctrl && input === 'b') { setCursor(c => moveCursorLeft(value, c)); return; }
    if (key.ctrl && input === 'f') { setCursor(c => moveCursorRight(value, c)); return; }

    if (key.ctrl && input === 'a') { setCursor(0); return; }
    if (key.ctrl && input === 'e') { setCursor(cpLen(value)); return; }

    // Ctrl+Delete word forward (Alt+d or Esc+d in readline)
    if (key.ctrl && input === 'd') {
      if (cursor < cpLen(value)) {
        const wordStart = findWordStartAfterCursor(value, cursor);
        const before = value.slice(0, cursor);
        const after = value.slice(wordStart);
        setValue(before + after);
      }
      return;
    }

    // Ctrl+W = delete word backward
    if (key.ctrl && input === 'w') {
      if (cursor > 0) {
        const wordStart = findWordStartBeforeCursor(value, cursor);
        const after = value.slice(cursor);
        setValue(value.slice(0, wordStart) + after);
        setCursor(wordStart);
      }
      return;
    }
    if (key.ctrl && input === 'k') {
      // Ctrl+K = kill line (from start to cursor) — conventional readline behavior
      setValue(v => cpSlice(v, cursor));
      setCursor(0);
      return;
    }
    if (key.ctrl && input === 'u') {
      // Ctrl+U = kill forward (from cursor to end) — conventional readline behavior
      setValue(v => cpSlice(v, 0, cursor));
      return;
    }

    if (!key.ctrl && !key.meta && input) {
      const safe = stripUnsafeCharacters(input);
      if (!safe) return;
      // Simple insert at cursor
      setValue(v => cpSlice(v, 0, cursor) + safe + cpSlice(v, cursor));
      setCursor(c => c + cpLen(safe));
      setSelectedIdx(0);
    }
  });

  const before = cpSlice(value, 0, cursor);
  // Get grapheme at cursor for proper emoji/multicodepoint display
  const afterCursor = value.slice(cursor);
  const segments = [...graphemeSegmenter.segment(afterCursor)];
  const cursorChar = segments[0]?.segment || ' ';
  // Use cpLen to get codepoint count, not UTF-16 length
  const after = cpSlice(afterCursor, cpLen(cursorChar));

  return (
    <Box flexDirection="column">
      <Box
        borderStyle="single"
        borderTop={true}
        borderBottom={false}
        borderLeft={false}
        borderRight={false}
        borderColor={disabled ? theme.text.secondary : theme.border.default}
        paddingX={1}
      >
        <Text color={disabled ? theme.text.secondary : theme.text.accent}>{'> '}</Text>
        {value.length === 0 && !disabled && (
          <Text color={theme.text.secondary}>{placeholder}</Text>
        )}
        {value.length === 0 && disabled && (
          <Text color={theme.text.secondary}>waiting...</Text>
        )}
        {value.length > 0 && (
          <Text>
            {before}
            {chalk.inverse(cursorChar)}
            {after}
          </Text>
        )}
      </Box>

      {suggestions.length > 0 && !disabled && (
        <Box flexDirection="column" paddingX={2} marginTop={0}>
          {suggestions.map((s, i) => {
            const meta = commandMeta?.[i];
            const isSelected = i === clampedIdx;
            return (
              <Box key={s}>
                <Text
                  color={isSelected ? theme.text.accent : theme.text.primary}
                  bold={isSelected}
                >
                  {isSelected ? '▶ ' : '  '}
                  {mode === 'file' ? `@${s}` : s}
                </Text>
                {meta && (
                  <Text color={theme.text.secondary}>
                    {'  '}{meta.desc}
                  </Text>
                )}
              </Box>
            );
          })}
          <Text color={theme.text.secondary}>  ↑↓ navigate · Tab select · Esc close</Text>
        </Box>
      )}
    </Box>
  );
}
