import { Tool, ToolContext, ToolResult } from './index.js';
import fg from 'fast-glob';
import * as path from 'path';
import { Type, Static } from '@sinclair/typebox';

// TypeBox schema for glob tool input
export const GlobToolSchema = Type.Object({
  pattern: Type.String({ description: 'Glob pattern (e.g. **/*.ts)' }),
  path: Type.Optional(Type.String({ description: 'Base directory to search in' })),
});

export type GlobToolInput = Static<typeof GlobToolSchema>;

export class GlobTool implements Tool {
  name() { return 'glob'; }
  description() { return 'Find files matching a glob pattern.'; }
  inputSchema() { return GlobToolSchema; }
  promptSnippet() { return 'glob - find files by glob pattern'; }
  needsPermission() { return false; }

  async execute(ctx: ToolContext, input: unknown, _onUpdate?: unknown, _signal?: AbortSignal): Promise<ToolResult> {
    const { pattern, path: basePath } = input as GlobToolInput;
    const cwd = basePath
      ? (path.isAbsolute(basePath) ? basePath : path.join(ctx.workingDir, basePath))
      : ctx.workingDir;

    try {
      const files = await fg(pattern, { cwd, dot: false });
      if (files.length === 0) return { content: '(no matches)', isError: false };
      return { content: files.join('\n'), isError: false };
    } catch (e: any) {
      return { content: `glob failed: ${e.message}`, isError: true };
    }
  }
}
