/**
 * Returns true if the terminal width is considered "narrow" (< 80 columns).
 * Use to conditionally render compact or abbreviated UI.
 * Adapted from qwen-cli (Apache-2.0).
 */
export function isNarrowWidth(width: number): boolean {
  return width < 80;
}
