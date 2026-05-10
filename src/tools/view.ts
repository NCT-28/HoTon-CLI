import { Tool, ToolContext, ToolResult } from './index.js';
import * as fs from 'fs';
import * as path from 'path';
import { Type, Static } from '@sinclair/typebox';

// TypeBox schema for view tool input
export const ViewToolSchema = Type.Object({
  path: Type.String({ description: 'File path to read' }),
  start_line: Type.Optional(Type.Number({ description: 'First line to read (1-indexed, inclusive)' })),
  end_line: Type.Optional(Type.Number({ description: 'Last line to read (1-indexed, inclusive)' })),
});

export type ViewToolInput = Static<typeof ViewToolSchema>;

export class ViewTool implements Tool {
  name() { return 'view'; }
  description() { return 'Read a file with line numbers. Optionally specify start_line/end_line range (1-indexed).'; }
  inputSchema() { return ViewToolSchema; }
  promptSnippet() { return 'view - read file contents with line numbers'; }
  needsPermission() { return false; }

  async execute(ctx: ToolContext, input: unknown, _onUpdate?: unknown, _signal?: AbortSignal): Promise<ToolResult> {
    const { path: filePath, start_line, end_line } = input as ViewToolInput;
    const absPath = path.isAbsolute(filePath) ? filePath : path.join(ctx.workingDir, filePath);

    if (!fs.existsSync(absPath)) {
      return { content: `File not found: ${absPath}`, isError: true };
    }

    try {
      const content = fs.readFileSync(absPath, 'utf-8');
      const allLines = content.split('\n');
      const total = allLines.length;
      const padWidth = String(total).length;

      const slice = (start_line !== undefined)
        ? allLines.slice(start_line - 1, end_line ?? total)
        : allLines;
      const startIdx = start_line ?? 1;

      const numbered = slice
        .map((l, i) => `${String(startIdx + i).padStart(padWidth)}. ${l}`)
        .join('\n');
      return { content: numbered, isError: false };
    } catch (e: any) {
      return { content: `Read failed: ${e.message}`, isError: true };
    }
  }
}
