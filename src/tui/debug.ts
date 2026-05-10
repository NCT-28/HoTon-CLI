/**
 * @license
 * Copyright 2026 HoTon Team
 * SPDX-License-Identifier: Apache-2.0
 */

const isDebug = process.env['DEBUG'] === 'true' || process.env['DEBUG'] === '1';

export const debugLogger = {
  log(...args: unknown[]): void {
    if (isDebug) {
      console.log('[DEBUG]', ...args);
    }
  },
  warn(...args: unknown[]): void {
    if (isDebug) {
      console.warn('[DEBUG]', ...args);
    }
  },
  error(...args: unknown[]): void {
    console.error('[ERROR]', ...args);
  },
};

export function recordSlowRender(renderTime: number): void {
  if (renderTime > 200) {
    debugLogger.warn(`Slow render detected: ${renderTime}ms`);
  }
}

export function recordFlickerFrame(): void {
  debugLogger.warn('Flicker frame detected');
}
