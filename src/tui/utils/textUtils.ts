import stripAnsi from 'strip-ansi';
import { stripVTControlCharacters } from 'node:util';
import stringWidth from 'string-width';

// ---------------------------------------------------------------------------
// Unicode-aware helpers (work at code-point level rather than UTF-16 units)
// ---------------------------------------------------------------------------

const codePointsCache = new Map<string, string[]>();
const MAX_STRING_LENGTH_TO_CACHE = 1000;

/**
 * Split a string into Unicode code points (handles surrogate pairs / emoji).
 * Adapted from qwen-cli (Apache-2.0).
 */
export function toCodePoints(str: string): string[] {
  // ASCII fast path
  let isAscii = true;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) > 127) {
      isAscii = false;
      break;
    }
  }
  if (isAscii) return str.split('');

  if (str.length <= MAX_STRING_LENGTH_TO_CACHE) {
    const cached = codePointsCache.get(str);
    if (cached) return cached;
  }

  const result = Array.from(str);

  if (str.length <= MAX_STRING_LENGTH_TO_CACHE) {
    codePointsCache.set(str, result);
  }

  return result;
}

/** Number of Unicode code points in a string. */
export function cpLen(str: string): number {
  return toCodePoints(str).length;
}

/** Slice by code-point indices (not UTF-16 units). */
export function cpSlice(str: string, start: number, end?: number): string {
  return toCodePoints(str).slice(start, end).join('');
}

// ---------------------------------------------------------------------------
// Strip unsafe / control characters before display
// ---------------------------------------------------------------------------

/**
 * Strip characters that can break terminal rendering.
 * Preserves TAB, CR, LF, DEL, and all printable Unicode.
 * Adapted from qwen-cli (Apache-2.0).
 */
export function stripUnsafeCharacters(str: string): string {
  const strippedAnsi = stripAnsi(str);
  const strippedVT = stripVTControlCharacters(strippedAnsi);

  return toCodePoints(strippedVT)
    .filter((char) => {
      const code = char.codePointAt(0);
      if (code === undefined) return false;
      // Preserve TAB/CR/LF/DEL (0x7F) to support Vietnamese input methods like GoTiengViet
      if (code === 0x09 || code === 0x0a || code === 0x0d || code === 0x7f) return true;
      // Remove C0 control chars that break display
      if (code >= 0x00 && code <= 0x1f) return false;
      // Remove C1 control chars
      if (code >= 0x80 && code <= 0x9f) return false;
      return true;
    })
    .join('');
}

// ---------------------------------------------------------------------------
// Cached string-width
// ---------------------------------------------------------------------------

const stringWidthCache = new Map<string, number>();

/**
 * Cached version of stringWidth for better performance.
 * ASCII printable chars have width 1 (fast path, no cache needed).
 * Adapted from qwen-cli (Apache-2.0).
 */
export const getCachedStringWidth = (str: string): number => {
  // ASCII fast path
  if (/^[\x20-\x7E]*$/.test(str)) return str.length;

  if (stringWidthCache.has(str)) return stringWidthCache.get(str)!;

  const width = stringWidth(str);
  stringWidthCache.set(str, width);
  return width;
};

export const clearStringWidthCache = (): void => {
  stringWidthCache.clear();
};

// ---------------------------------------------------------------------------
// ASCII art width
// ---------------------------------------------------------------------------

/**
 * Returns the width (longest line) of a multi-line ASCII art string.
 */
export const getAsciiArtWidth = (asciiArt: string): number => {
  if (!asciiArt) return 0;
  return Math.max(...asciiArt.split('\n').map((line) => line.length));
};

// ---------------------------------------------------------------------------
// Grapheme-aware helpers (for proper emoji/multi-codepoint character handling)
// ---------------------------------------------------------------------------

// Shared Intl.Segmenter instance for grapheme segmentation
export const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * Get the grapheme at cursor position (before cursor).
 * Returns { grapheme, graphemeLength } where graphemeLength is the string length in UTF-16 units.
 */
export function getGraphemeAtCursor(value: string, cursor: number): { grapheme: string; graphemeLength: number } | null {
  if (cursor <= 0 || value.length === 0) return null;

  const beforeCursor = value.slice(0, cursor);
  const segments = [...graphemeSegmenter.segment(beforeCursor)];
  const lastSegment = segments[segments.length - 1];

  if (!lastSegment) return null;
  return {
    grapheme: lastSegment.segment,
    graphemeLength: lastSegment.segment.length,
  };
}

/**
 * Get the grapheme after cursor position.
 * Returns { grapheme, graphemeLength }.
 */
export function getGraphemeAfterCursor(value: string, cursor: number): { grapheme: string; graphemeLength: number } | null {
  if (cursor >= value.length) return null;

  const afterCursor = value.slice(cursor);
  const segments = [...graphemeSegmenter.segment(afterCursor)];
  const firstSegment = segments[0];

  if (!firstSegment) return null;
  return {
    grapheme: firstSegment.segment,
    graphemeLength: firstSegment.segment.length,
  };
}

/**
 * Move cursor left by one grapheme boundary.
 * Returns new cursor position.
 */
export function moveCursorLeft(value: string, cursor: number): number {
  const result = getGraphemeAtCursor(value, cursor);
  if (!result) return Math.max(0, cursor - 1);
  return cursor - result.graphemeLength;
}

/**
 * Move cursor right by one grapheme boundary.
 * Returns new cursor position.
 */
export function moveCursorRight(value: string, cursor: number): number {
  const result = getGraphemeAfterCursor(value, cursor);
  if (!result) return Math.min(value.length, cursor + 1);
  return cursor + result.graphemeLength;
}

/**
 * Count graphemes in a string.
 */
export function graphemeLen(str: string): number {
  return [...graphemeSegmenter.segment(str)].length;
}

/**
 * Find the start of the previous word (for cursor movement).
 * Returns cursor position at word start, or 0 if at beginning.
 */
export function findWordStartBeforeCursor(value: string, cursor: number): number {
  const beforeCursor = value.slice(0, cursor);
  const segments = [...graphemeSegmenter.segment(beforeCursor)];

  let foundWord = false;
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i].segment;
    const isWordChar = /^\S+$/.test(seg);

    if (foundWord && !isWordChar) {
      // Found non-word after a word, return position after this segment
      const nextSeg = segments[i + 1];
      return nextSeg ? beforeCursor.indexOf(nextSeg.segment) + nextSeg.segment.length : cursor;
    }

    if (isWordChar) {
      foundWord = true;
    }
  }

  // Reached the beginning
  return 0;
}

/**
 * Find the start of the next word (for cursor movement).
 * Returns cursor position at word start, or value.length if at end.
 */
export function findWordStartAfterCursor(value: string, cursor: number): number {
  const afterCursor = value.slice(cursor);
  const segments = [...graphemeSegmenter.segment(afterCursor)];

  let foundWord = false;
  let lastNonWordPos = cursor;

  for (const seg of segments) {
    const isWordChar = /^\S+$/.test(seg.segment);

    if (foundWord && !isWordChar) {
      return lastNonWordPos;
    }

    lastNonWordPos += seg.segment.length;

    if (isWordChar) {
      foundWord = true;
    }
  }

  return value.length;
}
