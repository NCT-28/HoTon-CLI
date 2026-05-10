import React, { createContext, useContext, useState, useCallback } from 'react';

interface CompactModeContextValue {
  compactMode: boolean;
  toggleCompact: () => void;
}

const CompactModeContext = createContext<CompactModeContextValue>({
  compactMode: false,
  toggleCompact: () => {},
});

export function CompactModeProvider({ children }: { children: React.ReactNode }) {
  const [compactMode, setCompactMode] = useState(false);
  const toggleCompact = useCallback(() => setCompactMode(v => !v), []);
  return (
    <CompactModeContext.Provider value={{ compactMode, toggleCompact }}>
      {children}
    </CompactModeContext.Provider>
  );
}

export function useCompactMode() {
  return useContext(CompactModeContext);
}
