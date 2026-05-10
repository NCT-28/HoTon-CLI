import { Tool, ToolContext, ToolResult } from './index.js';
import * as fs from 'fs';
import * as path from 'path';
import { Type, Static } from '@sinclair/typebox';

const NOISE_DIRS = new Set(['node_modules', 'target', '.git', 'dist', '.next', '__pycache__', '.venv', 'venv']);

export const LsToolSchema = Type.Object({
  path: Type.Optional(Type.String({ description: 'Directory path to list (defaults to working dir)' })),
  recursive: Type.Optional(Type.Boolean({ description: 'List recursively (default false, max depth 10)' })),
});

export type LsToolInput = Static<typeof LsToolSchema>;

function listDir(absPath: string, recursive: boolean, depth: number, maxDepth: number): string[] {
  const entries = fs.readdirSync(absPath, { withFileTypes: true });
  const lines: string[] = [];
  for (const e of entries) {
    if (e.name.startsWith('.') || NOISE_DIRS.has(e.name)) continue;
    const isDir = e.isDirectory();
    const isLink = e.isSymbolicLink();
    const type = isDir ? 'd' : isLink ? 'l' : '-';
    const size = isDir ? '' : (() => {
      try {
        const bytes = fs.statSync(path.join(absPath, e.name)).size;
        if (bytes < 1024) return ` (${bytes}B)`;
        if (bytes < 1024 * 1024) return ` (${(bytes / 1024).toFixed(1)}KB)`;
        return ` (${(bytes / 1024 / 1024).toFixed(1)}MB)`;
      } catch { return ''; }
    })();
    const indent = '  '.repeat(depth);
    lines.push(`${indent}${type}  ${e.name}${size}`);
    if (recursive && isDir && depth < maxDepth) {
      try {
        lines.push(...listDir(path.join(absPath, e.name), true, depth + 1, maxDepth));
      } catch { /* skip unreadable dirs */ }
    }
  }
  return lines;
}

export class LsTool implements Tool {
  name() { return 'ls'; }
  description() { return 'List files and directories. Supports recursive listing with depth limit.'; }
  inputSchema() { return LsToolSchema; }
  promptSnippet() { return 'ls - list files and directories'; }
  needsPermission() { return false; }

  async execute(ctx: ToolContext, input: unknown, _onUpdate?: unknown, _signal?: AbortSignal): Promise<ToolResult> {
    const { path: dirPath = '.', recursive = false } = (input ?? {}) as LsToolInput;
    const absPath = path.isAbsolute(dirPath) ? dirPath : path.join(ctx.workingDir, dirPath);

    try {
      const lines = listDir(absPath, recursive, 0, 10);
      return { content: lines.join('\n') || '(empty)', isError: false };
    } catch (e: any) {
      return { content: `ls failed: ${e.message}`, isError: true };
    }
  }
}
