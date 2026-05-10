import { PermissionService } from '../permission/index.js';
import type Database from 'better-sqlite3';
import { Type, Static, TSchema } from '@sinclair/typebox';

// Re-export TypeBox utilities for tools
export { Type, Static, TSchema };

// ============================================================================
// Types
// ============================================================================

export interface ToolResult {
  content: string;
  isError: boolean;
}

/** Context usage info for tools to check */
export interface ToolContextUsage {
  tokens: number;
  percent: number;
}

export interface ToolContext {
  sessionId: string;
  workingDir: string;
  permissionSvc: PermissionService;
  db?: Database.Database;

  // Phase A: AbortSignal for cancellation
  signal?: AbortSignal;

  // Phase C: Context usage query
  getContextUsage?(): ToolContextUsage | undefined;
}

/** Phase A: Streaming callback now includes toolCallId for correlation */
export type ToolStreamCallback = (toolCallId: string, partial: ToolResult) => void;

/** Phase B: Tool execution mode */
export type ToolExecutionMode = 'sequential' | 'parallel';

// ============================================================================
// Phase 3: Custom Rendering Types
// ============================================================================

export interface ToolRenderContext {
  toolName: string;
  args: unknown;
  cwd: string;
}

export interface ToolCallRenderer {
  renderCall(args: unknown, ctx: ToolRenderContext): ToolRenderOutput | string;
}

export interface ToolResultRenderer {
  renderResult(result: ToolResult, ctx: ToolRenderContext): ToolRenderOutput | string;
}

export interface ToolRenderOutput {
  /** Raw string content - will be treated as plain text */
  content?: string;
  /** React component type and props for custom rendering */
  component?: {
    type: string;
    props: Record<string, unknown>;
  };
  /** Truncate the output to this many lines (0 = hide) */
  maxLines?: number;
  /** Show inline instead of as a block */
  inline?: boolean;
}

// ============================================================================
// Tool Interface with Phase 1-5 enhancements + A/B/C
// ============================================================================

export interface Tool {
  // Basic info
  name(): string;
  description(): string;

  // Schema (returns TypeBox schema for tools that use it, object for legacy)
  inputSchema(): TSchema | object;

  // Phase A: Execution with signal for cancellation
  execute(ctx: ToolContext, input: unknown, onUpdate?: ToolStreamCallback, signal?: AbortSignal): Promise<ToolResult>;

  // Phase B: Execution mode (default: sequential)
  executionMode?(): ToolExecutionMode;

  // Phase 3: Custom rendering (optional hooks)
  renderCall?(args: unknown, ctx: ToolRenderContext): ToolRenderOutput | string;
  renderResult?(result: ToolResult, ctx: ToolRenderContext): ToolRenderOutput | string;

  // Phase 4: Pre-validation hook
  prepareArguments?: (raw: unknown) => object;

  // Phase 5: Rich metadata for system prompt
  promptSnippet?(): string;
  promptGuidelines?(): string[];

  // Phase 3: Custom rendering
  needsPermission?(): boolean;
}

// ============================================================================
// Tool Registry
// ============================================================================

export class ToolRegistry {
  private tools = new Map<string, Tool>();

  register(tool: Tool): void {
    this.tools.set(tool.name(), tool);
  }

  get(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  list(): Tool[] {
    return Array.from(this.tools.values());
  }

  toAnthropicTools(): Array<{ name: string; description: string; input_schema: object }> {
    return this.list().map(t => ({
      name: t.name(),
      description: t.description(),
      input_schema: t.inputSchema() as object,
    }));
  }
}

export function createDefaultRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  return registry;
}

// ============================================================================
// Schema Helpers (Phase 1)
// ============================================================================

/**
 * Helper to create a typed input schema for tools.
 * Usage: const schema = toolSchema({
 *   command: Type.String(),
 *   timeout_ms: Type.Optional(Type.Number())
 * });
 */
export function toolSchema<T extends TSchema>(schema: {
  [K in keyof T]: T[K];
}): T {
  return schema as T;
}

/** Convert TypeBox schema to JSON Schema for compatibility */
export function toJsonSchema(schema: TSchema): object {
  return schema as object;
}

// ============================================================================
// Common Tool Schemas (reusable across tools)
// ============================================================================

export const FilePathSchema = Type.String({ description: 'File path (absolute or relative to working dir)' });
export const CommandSchema = Type.String({ description: 'The bash command to run' });
export const TimeoutMsSchema = Type.Optional(Type.Number({ description: 'Timeout in milliseconds (default 30000)' }));