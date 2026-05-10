/**
 * @license
 * Copyright 2026 HoTon Team
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Text } from 'ink';
import { useEffect, useState, useCallback } from 'react';
import {
  reportFrameRendered,
  checkForIdleFrames,
  getProfilerStats,
  profilerStart,
  profilerStop,
} from '../profiler.js';
import { theme } from '../utils/semanticColors.js';

export function DebugProfiler() {
  const [forceRefresh, setForceRefresh] = useState(0);
  const [showProfiler, setShowProfiler] = useState(false);
  const [stats, setStats] = useState({ numFrames: 0, totalIdleFrames: 0, totalFlickerFrames: 0 });

  useEffect(() => {
    profilerStart();
    return () => {
      profilerStop();
    };
  }, []);

  useEffect(() => {
    const updateInterval = setInterval(() => {
      const idleInfo = checkForIdleFrames();
      if (idleInfo.idleInPastSecond >= 5) {
        console.error(
          `${idleInfo.idleInPastSecond} frames rendered while the app was ` +
            `idle in the past second. This likely indicates severe infinite loop.`,
        );
      }
    }, 1000);
    return () => clearInterval(updateInterval);
  }, []);

  useEffect(() => {
    if (!showProfiler) {
      return;
    }
    const forceRefreshInterval = setInterval(() => {
      setForceRefresh((f) => f + 1);
      setStats(getProfilerStats());
    }, 4000);
    return () => clearInterval(forceRefreshInterval);
  }, [showProfiler]);

  const toggleProfiler = useCallback(() => {
    setShowProfiler((prev) => !prev);
  }, []);

  if (!showProfiler) {
    return null;
  }

  return (
    <Text color={theme.status.warning} key={forceRefresh}>
      Renders: {stats.numFrames} (total),{' '}
      <Text color={theme.status.error}>{stats.totalIdleFrames} (idle)</Text>,{' '}
      <Text color={theme.status.error}>
        {stats.totalFlickerFrames} (flicker)
      </Text>
    </Text>
  );
}

export { reportFrameRendered };
