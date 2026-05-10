/**
 * @license
 * Copyright 2026 HoTon Team
 * SPDX-License-Identifier: Apache-2.0
 */

// Frames that render at least this far before or after an action are considered idle
const MIN_TIME_FROM_ACTION_TO_BE_IDLE = 500;
const ACTION_TIMESTAMP_CAPACITY = 2048;
const FRAME_TIMESTAMP_CAPACITY = 2048;

interface ProfilerState {
  profilersActive: number;
  numFrames: number;
  totalIdleFrames: number;
  totalFlickerFrames: number;
  hasLoggedFirstFlicker: boolean;
  lastActionTimestamp: number;
  possiblyIdleFrameTimestamps: number[];
  actionTimestamps: number[];
}

const profiler: ProfilerState = {
  profilersActive: 0,
  numFrames: 0,
  totalIdleFrames: 0,
  totalFlickerFrames: 0,
  hasLoggedFirstFlicker: false,
  lastActionTimestamp: 0,
  possiblyIdleFrameTimestamps: [],
  actionTimestamps: [],
};

export function reportAction(): void {
  const now = Date.now();
  if (now - profiler.lastActionTimestamp > 16) {
    if (profiler.actionTimestamps.length >= ACTION_TIMESTAMP_CAPACITY) {
      profiler.actionTimestamps.shift();
    }
    profiler.actionTimestamps.push(now);
    profiler.lastActionTimestamp = now;
  }
}

export function reportFrameRendered(): void {
  if (profiler.profilersActive === 0) {
    return;
  }
  const now = Date.now();
  profiler.numFrames++;
  profiler.possiblyIdleFrameTimestamps.push(now);
  if (profiler.possiblyIdleFrameTimestamps.length > FRAME_TIMESTAMP_CAPACITY) {
    profiler.possiblyIdleFrameTimestamps.shift();
  }
}

export function checkForIdleFrames(): { idleInPastSecond: number; totalIdleFrames: number } {
  const now = Date.now();
  const judgementCutoff = now - MIN_TIME_FROM_ACTION_TO_BE_IDLE;
  const oneSecondIntervalFromJudgementCutoff = judgementCutoff - 1000;

  let idleInPastSecond = 0;

  profiler.possiblyIdleFrameTimestamps =
    profiler.possiblyIdleFrameTimestamps.filter((frameTime) => {
      if (frameTime <= judgementCutoff) {
        const start = frameTime - MIN_TIME_FROM_ACTION_TO_BE_IDLE;
        const end = frameTime + MIN_TIME_FROM_ACTION_TO_BE_IDLE;

        profiler.actionTimestamps = profiler.actionTimestamps.filter(
          (t) => t >= start,
        );

        const hasAction =
          profiler.actionTimestamps.length > 0 &&
          profiler.actionTimestamps[0]! <= end;

        if (!hasAction) {
          if (frameTime >= oneSecondIntervalFromJudgementCutoff) {
            idleInPastSecond++;
          }
          profiler.totalIdleFrames++;
        }
        return false;
      }
      return true;
    });

  return { idleInPastSecond, totalIdleFrames: profiler.totalIdleFrames };
}

export function registerFlickerHandler(constrainHeight: boolean): () => void {
  if (!constrainHeight) {
    return () => {};
  }

  profiler.totalFlickerFrames++;

  if (!profiler.hasLoggedFirstFlicker) {
    profiler.hasLoggedFirstFlicker = true;
    console.warn(
      'A flicker frame was detected. This will cause UI instability.',
    );
  }

  reportAction();
  return () => {};
}

export function getProfilerStats(): {
  numFrames: number;
  totalIdleFrames: number;
  totalFlickerFrames: number;
} {
  return {
    numFrames: profiler.numFrames,
    totalIdleFrames: profiler.totalIdleFrames,
    totalFlickerFrames: profiler.totalFlickerFrames,
  };
}

export function resetProfiler(): void {
  profiler.numFrames = 0;
  profiler.totalIdleFrames = 0;
  profiler.totalFlickerFrames = 0;
  profiler.hasLoggedFirstFlicker = false;
  profiler.possiblyIdleFrameTimestamps = [];
  profiler.actionTimestamps = [];
}

export function profilerStart(): void {
  profiler.profilersActive++;
}

export function profilerStop(): void {
  profiler.profilersActive = Math.max(0, profiler.profilersActive - 1);
}
