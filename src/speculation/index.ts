export { OverlayFs } from './overlayFs.js';
export { evaluateToolCall, resolveReadPaths, rewritePathArgs } from './toolGate.js';
export type { GateAction } from './toolGate.js';
export {
  IDLE_SPECULATION,
  startSpeculation,
  acceptSpeculation,
  abortSpeculation,
} from './engine.js';
export type { SpeculationState, SpeculationResult } from './engine.js';
