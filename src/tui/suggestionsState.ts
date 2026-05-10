/**
 * Shared mutable state for suggestions bar UI state.
 * Uses module-level mutation for synchronous access from Ink useInput handlers
 * (which run outside React's event system).
 */

let suggestionsBarActive = false;

export function setSuggestionsBarActive(active: boolean): void {
  suggestionsBarActive = active;
}

export function isSuggestionsBarActive(): boolean {
  return suggestionsBarActive;
}
