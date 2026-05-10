import { useState, useCallback } from 'react';

export interface UseInputHistoryStoreReturn {
  inputHistory: string[];
  addInput: (input: string) => void;
}

/**
 * Manages input history independently from chat history.
 * Not affected by /clear commands.
 * Adapted from qwen-cli (Apache-2.0).
 */
export function useInputHistoryStore(): UseInputHistoryStoreReturn {
  const [currentSessionMessages, setCurrentSessionMessages] = useState<string[]>([]);
  const [inputHistory, setInputHistory] = useState<string[]>([]);

  const recalculate = useCallback((messages: string[]) => {
    const deduped: string[] = [];
    for (let i = messages.length - 1; i >= 0; i--) {
      if (deduped.length === 0 || deduped[deduped.length - 1] !== messages[i]) {
        deduped.push(messages[i]);
      }
    }
    setInputHistory(deduped.reverse());
  }, []);

  const addInput = useCallback((input: string) => {
    const trimmed = input.trim();
    if (!trimmed) return;
    setCurrentSessionMessages(prev => {
      const next = [...prev, trimmed];
      recalculate(next);
      return next;
    });
  }, [recalculate]);

  return { inputHistory, addInput };
}
