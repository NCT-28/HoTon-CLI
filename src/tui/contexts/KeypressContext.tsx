/**
 * @license
 * Copyright 2026 HoTon Team
 * SPDX-License-Identifier: Apache-2.0
 */

import { debugLogger } from '../debug.js';
import { useStdin } from 'ink';
import { enableBracketedPaste, disableBracketedPaste } from '../utils/terminalSync.js';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';

const ESC = '\x1b';
export const BACKSLASH_ENTER_TIMEOUT = 5;
export const ESC_TIMEOUT = 100; // Increased for better IME compatibility
export const PASTE_TIMEOUT = 30_000;
export const FAST_RETURN_TIMEOUT = 30;

export enum KeypressPriority {
  Low = -100,
  Normal = 0,
  High = 100,
  Critical = 200,
}

const kUTF16SurrogateThreshold = 0x10000;
function charLengthAt(str: string, i: number): number {
  if (str.length <= i) return 1;
  const code = str.codePointAt(i);
  return code !== undefined && code >= kUTF16SurrogateThreshold ? 2 : 1;
}

// Kitty Keyboard Protocol (CSI u) code mappings
const KITTY_CODE_MAP: Record<number, { name: string; sequence?: string }> = {
  2: { name: 'insert' },
  3: { name: 'delete' },
  5: { name: 'pageup' },
  6: { name: 'pagedown' },
  9: { name: 'tab' },
  13: { name: 'enter' },
  14: { name: 'up' },
  15: { name: 'down' },
  16: { name: 'right' },
  17: { name: 'left' },
  27: { name: 'escape' },
  32: { name: 'space', sequence: ' ' },
  127: { name: 'backspace' },
  57358: { name: 'capslock' },
  57359: { name: 'scrolllock' },
  57360: { name: 'numlock' },
  57361: { name: 'printscreen' },
  57362: { name: 'pausebreak' },
  57409: { name: 'numpad_decimal', sequence: '.' },
  57410: { name: 'numpad_divide', sequence: '/' },
  57411: { name: 'numpad_multiply', sequence: '*' },
  57412: { name: 'numpad_subtract', sequence: '-' },
  57413: { name: 'numpad_add', sequence: '+' },
  57414: { name: 'enter' },
  57416: { name: 'numpad_separator', sequence: ',' },
  ...Object.fromEntries(
    Array.from({ length: 23 }, (_, i) => [302 + i, { name: `f${13 + i}` }]),
  ),
  ...Object.fromEntries(
    Array.from({ length: 10 }, (_, i) => [
      57399 + i,
      { name: `numpad${i}`, sequence: String(i) },
    ]),
  ),
};

export interface Key {
  name: string;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
  cmd: boolean;
  insertable: boolean;
  sequence: string;
}

export type KeypressHandler = (key: Key) => boolean | void;

interface KeypressContextValue {
  subscribe: (
    handler: KeypressHandler,
    priority?: KeypressPriority | boolean,
  ) => void;
  unsubscribe: (handler: KeypressHandler) => void;
}

const KeypressContext = createContext<KeypressContextValue | undefined>(
  undefined,
);

export function useKeypressContext() {
  const context = useContext(KeypressContext);
  if (!context) {
    throw new Error(
      'useKeypressContext must be used within a KeypressProvider',
    );
  }
  return context;
}

// Simple priority map using arrays per priority level
class PriorityMap<T> {
  private map = new Map<number, T[]>();
  private priorityOrder: number[] = [];

  set(priority: number, value: T): void {
    if (!this.map.has(priority)) {
      this.map.set(priority, []);
      this.priorityOrder.push(priority);
      this.priorityOrder.sort((a, b) => b - a);
    }
    this.map.get(priority)!.push(value);
  }

  get(priority: number): T[] {
    return this.map.get(priority) || [];
  }

  getSortedPriorities(): number[] {
    return this.priorityOrder;
  }

  has(priority: number): boolean {
    return this.map.has(priority) && this.map.get(priority)!.length > 0;
  }

  remove(priority: number, value: T): void {
    const arr = this.map.get(priority);
    if (!arr) return;
    const idx = arr.indexOf(value);
    if (idx !== -1) arr.splice(idx, 1);
    if (arr.length === 0) {
      this.map.delete(priority);
      this.priorityOrder = this.priorityOrder.filter(p => p !== priority);
    }
  }

  clear(): void {
    this.map.clear();
    this.priorityOrder = [];
  }
}

export function KeypressProvider({
  children,
  debugMode = false,
}: {
  children: React.ReactNode;
  debugMode?: boolean;
}) {
  const { stdin, setRawMode } = useStdin();

  const handlerPriority = useRef<Map<KeypressHandler, number>>(
    new Map(),
  ).current;
  const subscribers = useRef(new PriorityMap<KeypressHandler>()).current;
  const sortedPriorities = useRef<number[]>([]);

  const subscribe = useCallback(
    (
      handler: KeypressHandler,
      priority: KeypressPriority | boolean = KeypressPriority.Normal,
    ) => {
      const p =
        typeof priority === 'boolean'
          ? priority
            ? KeypressPriority.High
            : KeypressPriority.Normal
          : priority;

      handlerPriority.set(handler, p);
      subscribers.set(p, handler);

      // Re-sort only when new priority level added
      if (!subscribers.has(p)) {
        sortedPriorities.current = subscribers.getSortedPriorities();
      }
    },
    [subscribers, handlerPriority],
  );

  const unsubscribe = useCallback(
    (handler: KeypressHandler) => {
      const p = handlerPriority.get(handler);
      if (p !== undefined) {
        subscribers.remove(p, handler);
        handlerPriority.delete(handler);
        sortedPriorities.current = subscribers.getSortedPriorities();
      }
    },
    [subscribers, handlerPriority],
  );

  const broadcast = useCallback(
    (key: Key) => {
      if (debugMode) {
        debugLogger.log('[DEBUG] Keystroke:', JSON.stringify(key));
      }
      for (const p of sortedPriorities.current) {
        const handlers = subscribers.get(p);
        for (let i = handlers.length - 1; i >= 0; i--) {
          const handler = handlers[i]!;
          if (handler(key) === true) {
            return;
          }
        }
      }
    },
    [debugMode],
  );

  useEffect(() => {
    const wasRaw = stdin.isRaw;
    if (wasRaw === false) {
      setRawMode(true);
    }

    process.stdin.setEncoding('utf8');

    let processor = broadcast;

    // Fast return: consecutive Enter after insertable keys → Shift+Enter
    if (true) {
      let lastKeyTime = 0;
      processor = (key: Key) => {
        const now = Date.now();
        if (key.name === 'enter' && now - lastKeyTime <= FAST_RETURN_TIMEOUT) {
          broadcast({
            ...key,
            name: 'enter',
            shift: true,
            alt: false,
            ctrl: false,
            cmd: false,
            sequence: '\r',
            insertable: true,
          });
        } else {
          broadcast(key);
        }
        lastKeyTime = key.insertable ? now : 0;
      };
    }

    // Backslash+Enter → newline
    processor = bufferBackslashEnter(processor);

    // Paste buffering with bracketed paste mode
    processor = bufferPaste(processor);

    // ESC sequence parsing
    const dataListener = createDataListener(processor);

    stdin.on('data', dataListener);

    // Enable bracketed paste mode at the terminal level (CSI ?2004h)
    // This signals the terminal to send paste-start/paste-end sequences
    process.stdout.write(enableBracketedPaste());

    return () => {
      stdin.removeListener('data', dataListener);
      if (wasRaw === false) {
        setRawMode(false);
      }
      // Disable bracketed paste mode on cleanup
      process.stdout.write(disableBracketedPaste());
    };
  }, [stdin, setRawMode, broadcast, debugMode]);

  const contextValue = useMemo(
    () => ({ subscribe, unsubscribe }),
    [subscribe, unsubscribe],
  );

  return (
    <KeypressContext.Provider value={contextValue}>
      {children}
    </KeypressContext.Provider>
  );
}

/**
 * Buffers "/" keys to see if they are followed by Enter.
 * Will flush the buffer if no data is received for BACKSLASH_ENTER_TIMEOUT ms.
 */
function bufferBackslashEnter(
  keypressHandler: KeypressHandler,
): KeypressHandler {
  const bufferer = (function* (): Generator<void, void, Key | null> {
    while (true) {
      const key = yield;

      if (key == null) {
        continue;
      } else if (key.sequence !== '\\') {
        keypressHandler(key);
        continue;
      }

      const timeoutId = setTimeout(
        () => bufferer.next(null),
        BACKSLASH_ENTER_TIMEOUT,
      );
      const nextKey = yield;
      clearTimeout(timeoutId);

      if (nextKey === null) {
        keypressHandler(key);
      } else if (nextKey.name === 'enter') {
        keypressHandler({
          ...nextKey,
          shift: true,
          sequence: '\r',
        });
      } else {
        keypressHandler(key);
        keypressHandler(nextKey);
      }
    }
  })();

  bufferer.next();
  return (key: Key) => {
    bufferer.next(key);
  };
}

/**
 * Buffers paste events between paste-start and paste-end sequences.
 */
function bufferPaste(keypressHandler: KeypressHandler): KeypressHandler {
  const bufferer = (function* (): Generator<void, void, Key | null> {
    while (true) {
      let key = yield;

      if (key === null) {
        continue;
      } else if (key.name !== 'paste-start') {
        keypressHandler(key);
        continue;
      }

      let buffer = '';
      while (true) {
        const timeoutId = setTimeout(
          () => bufferer.next(null),
          PASTE_TIMEOUT,
        );
        key = yield;
        clearTimeout(timeoutId);

        if (key === null) {
          break;
        }

        if (key.name === 'paste-end') {
          break;
        }
        buffer += key.sequence;
      }

      if (buffer.length > 0) {
        keypressHandler({
          name: 'paste',
          shift: false,
          alt: false,
          ctrl: false,
          cmd: false,
          insertable: true,
          sequence: buffer,
        });
      }
    }
  })();

  bufferer.next();
  return (key: Key) => {
    bufferer.next(key);
  };
}

/**
 * Turns raw data strings into keypress events.
 * Buffers escape sequences until a full sequence is received or
 * until a timeout occurs.
 */
function createDataListener(keypressHandler: KeypressHandler) {
  const parser = emitKeys(keypressHandler);
  parser.next();

  let timeoutId: NodeJS.Timeout;
  return (data: string) => {
    clearTimeout(timeoutId);
    for (const char of data) {
      parser.next(char);
    }
    if (data.length !== 0) {
      timeoutId = setTimeout(() => parser.next(''), ESC_TIMEOUT);
    }
  };
}

/**
 * Translates raw keypress characters into key events.
 */
function* emitKeys(
  keypressHandler: KeypressHandler,
): Generator<void, void, string> {
  while (true) {
    let ch = yield;
    let sequence = ch;
    let escaped = false;

    let name = undefined;
    let shift = false;
    let alt = false;
    let ctrl = false;
    let cmd = false;
    let insertable = false;

    if (ch === ESC) {
      escaped = true;
      ch = yield;
      sequence += ch;

      if (ch === ESC) {
        ch = yield;
        sequence += ch;
      }
    }

    if (escaped && (ch === 'O' || ch === '[' || ch === ']')) {
      let modifier = 0;

      if (ch === 'O') {
        ch = yield;
        sequence += ch;

        if (ch >= '0' && ch <= '9') {
          modifier = parseInt(ch, 10) - 1;
          ch = yield;
          sequence += ch;
        }
      } else if (ch === '[') {
        ch = yield;
        sequence += ch;

        if (ch === '[') {
          ch = yield;
          sequence += ch;
        }

        // Collect digits
        while (ch >= '0' && ch <= '9') {
          ch = yield;
          sequence += ch;
        }

        // Skip modifier
        if (ch === ';') {
          while (ch === ';') {
            ch = yield;
            sequence += ch;
            while (ch >= '0' && ch <= '9') {
              ch = yield;
              sequence += ch;
            }
          }
        } else if (ch === '<') {
          // SGR mouse mode
          ch = yield;
          sequence += ch;
          while (ch === '' || ch === ';' || (ch >= '0' && ch <= '9')) {
            ch = yield;
            sequence += ch;
          }
        } else if (ch === 'M') {
          // X11 mouse mode
          ch = yield;
          sequence += ch;
          ch = yield;
          sequence += ch;
          ch = yield;
          sequence += ch;
        }

        const cmdStart = sequence.length - 1;

        // Parse modifier from CSI sequence
        if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z')) {
          let match;
          if ((match = /^(\d+)?(?:;(\d+))?([A-Za-z])$/.exec(sequence.slice(cmdStart)))) {
            modifier = parseInt(match[2] ?? match[1] ?? '1', 10) - 1;
          }
        }

        shift = !!(modifier & 1);
        alt = !!(modifier & 2);
        ctrl = !!(modifier & 4);
        cmd = !!(modifier & 8);

        // Parse key name from code
        const code = sequence.slice(cmdStart);
        let keyName: string | undefined;

        // Handle CSI-u (Kitty) format
        const kittyMatch = /^(\d+)u$/.exec(code);
        if (kittyMatch) {
          const codeNumber = parseInt(kittyMatch[1]!, 10);
          const mapped = KITTY_CODE_MAP[codeNumber];
          if (mapped) {
            keyName = mapped.name;
            if (mapped.sequence && !ctrl && !cmd && !alt) {
              sequence = mapped.sequence;
              insertable = true;
            }
          } else if (
            codeNumber >= 33 &&
            codeNumber <= 0x10ffff &&
            (codeNumber < 0xd800 || codeNumber > 0xdfff)
          ) {
            const char = String.fromCodePoint(codeNumber);
            keyName = char.toLowerCase();
            if (char !== keyName) shift = true;
            if (!ctrl && !cmd && !alt) {
              sequence = char;
              insertable = true;
            }
          }
        }

        // Arrow keys and special keys
        const KEY_INFO_MAP: Record<string, { name: string; shift?: boolean; ctrl?: boolean }> = {
          'A': { name: 'up' },
          'B': { name: 'down' },
          'C': { name: 'right' },
          'D': { name: 'left' },
          'E': { name: 'clear' },
          'F': { name: 'end' },
          'H': { name: 'home' },
          'P': { name: 'f1' },
          'Q': { name: 'f2' },
          'R': { name: 'f3' },
          'S': { name: 'f4' },
          'OA': { name: 'up' },
          'OB': { name: 'down' },
          'OC': { name: 'right' },
          'OD': { name: 'left' },
          'OE': { name: 'clear' },
          'OF': { name: 'end' },
          'OH': { name: 'home' },
          'OP': { name: 'f1' },
          'OQ': { name: 'f2' },
          'OR': { name: 'f3' },
          'OS': { name: 'f4' },
          'Z': { name: 'tab', shift: true },
          '5~': { name: 'pageup' },
          '6~': { name: 'pagedown' },
          '1~': { name: 'home' },
          '4~': { name: 'end' },
          '2~': { name: 'insert' },
          '3~': { name: 'delete' },
        };

        if (!keyName) {
          const info = KEY_INFO_MAP[code];
          if (info) {
            keyName = info.name;
            if (info.shift) shift = true;
            if (info.ctrl) ctrl = true;
          }
        }

        if (keyName) {
          name = keyName;
        } else {
          name = 'undefined';
        }
      }
    } else if (ch === '\r') {
      name = 'enter';
      alt = escaped;
    } else if (escaped && ch === '\n') {
      name = 'enter';
      alt = escaped;
    } else if (ch === '\t') {
      name = 'tab';
      alt = escaped;
    } else if (ch === '\b') {
      name = 'backspace';
      alt = escaped;
    } else if (ch === '\x7f') {
      name = 'backspace';
      alt = escaped;
    } else if (ch === ESC) {
      name = 'escape';
      alt = escaped;
    } else if (ch === ' ') {
      name = 'space';
      alt = escaped;
      insertable = true;
    } else if (!escaped && ch <= '\x1a') {
      name = String.fromCharCode(ch.charCodeAt(0) + 'a'.charCodeAt(0) - 1);
      ctrl = true;
    } else if (/^[0-9A-Za-z]$/.exec(ch) !== null) {
      name = ch.toLowerCase();
      shift = /^[A-Z]$/.exec(ch) !== null;
      alt = escaped;
      insertable = true;
    } else {
      name = ch.toLowerCase();
      if (ch !== name) shift = true;
      insertable = true;
    }

    if (
      (sequence.length !== 0 && (name !== undefined || escaped)) ||
      charLengthAt(sequence, 0) === sequence.length
    ) {
      keypressHandler({
        name: name || '',
        shift,
        alt,
        ctrl,
        cmd,
        insertable,
        sequence,
      });
    }
  }
}
