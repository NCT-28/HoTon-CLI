import { useState, useEffect, useRef } from 'react';

const LOADING_PHRASES = [
  'Thinking...',
  'Processing...',
  'Analyzing code...',
  'Working on it...',
  'Almost there...',
  'Cooking something up...',
  'Deep in thought...',
  'On it...',
];

const PHRASE_INTERVAL_MS = 4000;

/**
 * Cycles through loading phrases while active.
 * Adapted from qwen-cli (Apache-2.0).
 */
export function usePhraseCycler(isActive: boolean, isWaiting = false): string {
  const [phrase, setPhrase] = useState(LOADING_PHRASES[0]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (isWaiting) {
      setPhrase('Waiting for confirmation...');
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      return;
    }
    if (isActive) {
      const idx = Math.floor(Math.random() * LOADING_PHRASES.length);
      setPhrase(LOADING_PHRASES[idx]);
      timerRef.current = setInterval(() => {
        const i = Math.floor(Math.random() * LOADING_PHRASES.length);
        setPhrase(LOADING_PHRASES[i]);
      }, PHRASE_INTERVAL_MS);
    } else {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      setPhrase(LOADING_PHRASES[0]);
    }
    return () => {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    };
  }, [isActive, isWaiting]);

  return phrase;
}
