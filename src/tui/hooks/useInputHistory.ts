import { useState, useCallback } from 'react';

interface UseInputHistoryProps {
  userMessages: readonly string[];
  onSubmit: (value: string) => void;
  isActive: boolean;
  currentQuery: string;
  onChange: (value: string) => void;
}

export interface UseInputHistoryReturn {
  handleSubmit: (value: string) => void;
  navigateUp: () => boolean;
  navigateDown: () => boolean;
  resetHistoryNav: () => void;
}

/**
 * Enables ↑/↓ navigation through input history.
 * Adapted from qwen-cli (Apache-2.0).
 */
export function useInputHistory({
  userMessages,
  onSubmit,
  isActive,
  currentQuery,
  onChange,
}: UseInputHistoryProps): UseInputHistoryReturn {
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [savedQuery, setSavedQuery] = useState('');

  const resetHistoryNav = useCallback(() => {
    setHistoryIndex(-1);
    setSavedQuery('');
  }, []);

  const handleSubmit = useCallback((value: string) => {
    const trimmed = value.trim();
    if (trimmed) onSubmit(trimmed);
    resetHistoryNav();
  }, [onSubmit, resetHistoryNav]);

  const navigateUp = useCallback(() => {
    if (!isActive || userMessages.length === 0) return false;
    let nextIndex = historyIndex;
    if (historyIndex === -1) {
      setSavedQuery(currentQuery);
      nextIndex = 0;
    } else if (historyIndex < userMessages.length - 1) {
      nextIndex = historyIndex + 1;
    } else {
      return false;
    }
    setHistoryIndex(nextIndex);
    onChange(userMessages[userMessages.length - 1 - nextIndex]);
    return true;
  }, [historyIndex, isActive, currentQuery, userMessages, onChange]);

  const navigateDown = useCallback(() => {
    if (!isActive || historyIndex === -1) return false;
    const nextIndex = historyIndex - 1;
    setHistoryIndex(nextIndex);
    if (nextIndex === -1) {
      onChange(savedQuery);
    } else {
      onChange(userMessages[userMessages.length - 1 - nextIndex]);
    }
    return true;
  }, [historyIndex, isActive, savedQuery, userMessages, onChange]);

  return { handleSubmit, navigateUp, navigateDown, resetHistoryNav };
}
