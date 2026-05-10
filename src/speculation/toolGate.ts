/**
 * Speculation Tool Gate
 *
 * Determines which tool calls are allowed during speculative execution.
 * Returns:
 *   'allow'    — safe read-only tool, execute normally (resolve overlay reads)
 *   'redirect' — write tool, redirect file path to overlay filesystem
 *   'boundary' — stop speculation (interactive / side-effectful tool)
 */

import type { OverlayFs } from './overlayFs.js';

export type GateAction = 'allow' | 'redirect' | 'boundary';

/** Read-only tools — safe to run speculatively */
const READ_ONLY_TOOLS = new Set<string>([
  'view',
  'grep',
  'glob',
  'ls',
  'diagnostics',
]);

/** Write tools — redirect to overlay filesystem */
const WRITE_TOOLS = new Set<string>(['write', 'edit']);

/** Tools that must stop speculation */
const BOUNDARY_TOOLS = new Set<string>([
  'agent',
  'bash',   // hard to verify read-only without AST parsing
  'fetch',  // external side-effect
]);

export function evaluateToolCall(toolName: string): GateAction {
  if (READ_ONLY_TOOLS.has(toolName)) return 'allow';
  if (WRITE_TOOLS.has(toolName)) return 'redirect';
  if (BOUNDARY_TOOLS.has(toolName)) return 'boundary';
  return 'boundary'; // unknown tools → boundary for safety
}

const PATH_KEYS = ['file_path', 'filePath', 'path', 'notebook_path'];

/**
 * Resolve read path arguments through the overlay filesystem.
 * If a file was previously written to the overlay, redirect reads there.
 * Mutates args in place.
 */
export function resolveReadPaths(
  args: Record<string, unknown>,
  overlayFs: OverlayFs,
): void {
  for (const key of PATH_KEYS) {
    if (typeof args[key] === 'string') {
      args[key] = overlayFs.resolveReadPath(args[key] as string);
    }
  }
}

/**
 * Rewrite file path arguments to point to the overlay filesystem.
 * Mutates args in place.
 */
export async function rewritePathArgs(
  args: Record<string, unknown>,
  overlayFs: OverlayFs,
): Promise<void> {
  for (const key of PATH_KEYS) {
    if (typeof args[key] === 'string') {
      args[key] = await overlayFs.redirectWrite(args[key] as string);
    }
  }
}
