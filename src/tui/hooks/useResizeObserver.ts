/**
 * @license
 * Copyright 2026 HoTon Team
 * SPDX-License-Identifier: Apache-2.0
 */

import { type DOMElement, measureElement } from 'ink';
import { useCallback, useRef, useState } from 'react';

/**
 * Hook for measuring element dimensions using ResizeObserver.
 * Provides real-time height tracking without re-render issues.
 */
export function useResizeObserver() {
  const observerRef = useRef<ResizeObserver | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState(0);

  const measureRef = useCallback(
    (node: DOMElement | null) => {
      if (observerRef.current) {
        observerRef.current.disconnect();
        observerRef.current = null;
      }

      if (node) {
        const observer = new ResizeObserver((entries) => {
          const entry = entries[0];
          if (entry) {
            const roundedHeight = Math.round(entry.contentRect.height);
            setMeasuredHeight((prev) =>
              roundedHeight !== prev ? roundedHeight : prev,
            );
          }
        });
        observer.observe(node as unknown as Element);
        observerRef.current = observer;

        // Initial measurement
        const measurement = measureElement(node);
        setMeasuredHeight(measurement.height);
      }
    },
    [],
  );

  return { measureRef, measuredHeight };
}
