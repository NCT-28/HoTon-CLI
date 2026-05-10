/**
 * Terminal synchronization and control utilities.
 *
 * Inspired by PI-CLI's @mariozechner/pi-tui terminal handling:
 * - CSI 2026 synchronized output for atomic screen updates
 * - Cursor hide/show during render to prevent flicker
 * - Bracketed paste mode for proper terminal paste handling
 */

const ESC = '\x1b';

/**
 * CSI 2026 synchronized output begin marker.
 * Tells the terminal to defer visual updates until the entire buffer
 * (all render commands) is complete. This prevents the "split screen"
 * effect where parts of old and new content are visible during a partial redraw.
 */
export function beginSyncOutput(): string {
  return `${ESC}[?2026h`;
}

/**
 * CSI 2026 synchronized output end marker.
 * Releases the terminal to render all buffered updates atomically.
 */
export function endSyncOutput(): string {
  return `${ESC}[?2026l`;
}

/**
 * Wrap a stdout write operation in synchronized output.
 * Useful for wrapping direct stdout.write calls outside Ink.
 */
export function writeSync(stdout: NodeJS.WriteStream, data: string): void {
  stdout.write(beginSyncOutput() + data + endSyncOutput());
}

/**
 * Hide the terminal cursor. Used before rendering to prevent
 * cursor from appearing during screen updates.
 */
export function hideCursor(): string {
  return `${ESC}[?25l`;
}

/**
 * Show the terminal cursor. Called after rendering completes.
 */
export function showCursor(): string {
  return `${ESC}[?25h`;
}

/**
 * Clear the current line (from cursor to end of line).
 */
export function clearLine(): string {
  return `${ESC}[2K`;
}

/**
 * Clear from cursor to end of screen.
 */
export function clearFromCursor(): string {
  return `${ESC}[J`;
}

/**
 * Clear entire screen, home cursor, and clear scrollback.
 * Used for resize handling and initial screen clear.
 */
export function clearScreen(): string {
  return `${ESC}[2J${ESC}[H${ESC}[3J`;
}

/**
 * Enable bracketed paste mode (CSI ?2004h).
 * When enabled, pasted text is wrapped with:
// - paste start: ESC [200~
 * - paste end: ESC [201~
 * This allows the terminal to distinguish pasted input from typed input.
 */
export function enableBracketedPaste(): string {
  return `${ESC}[?2004h`;
}

/**
 * Disable bracketed paste mode (CSI ?2004l).
 */
export function disableBracketedPaste(): string {
  return `${ESC}[?2004l`;
}

/**
 * Move cursor up by n lines.
 */
export function cursorUp(n: number): string {
  return n === 1 ? `${ESC}[A` : `${ESC}[${n}A`;
}

/**
 * Move cursor down by n lines.
 */
export function cursorDown(n: number): string {
  return n === 1 ? `${ESC}[B` : `${ESC}[${n}B`;
}

/**
 * Move cursor to column n (1-indexed).
 */
export function cursorToColumn(n: number): string {
  return `${ESC}[${n}G`;
}

/**
 * Save current cursor position. Use restoreCursorPosition to restore.
 */
export function saveCursorPosition(): string {
  return `${ESC}[s`;
}

/**
 * Restore saved cursor position.
 */
export function restoreCursorPosition(): string {
  return `${ESC}[u`;
}

/**
 * CURSOR_MARKER - APC (Application Program Command) escape sequence.
 * Zero-width marker that terminals ignore but TUI can detect.
 * Used for precise IME cursor positioning without batching output.
 *
 * Inspired by PI-CLI's approach for Vietnamese/IME input support.
 */
export const CURSOR_MARKER = '\x1b_pi:c\x07';