import { Tool, ToolContext, ToolResult, ToolStreamCallback, ToolRenderContext, ToolRenderOutput } from './index.js';
import { makePermissionId } from '../permission/index.js';
import { computeNewFileDiff, computeEditDiff } from '../utils/diffUtils.js';
import { addFileChange } from '../db.js';
import * as fs from 'fs';
import * as path from 'path';
import { Type, Static } from '@sinclair/typebox';

// TypeBox schema for write tool input
export const WriteToolSchema = Type.Object({
  path: Type.String({ description: 'File path (absolute or relative to working dir)' }),
  content: Type.String({ description: 'File content to write' }),
});

export type WriteToolInput = Static<typeof WriteToolSchema>;

export class WriteTool implements Tool {
  name() { return 'write'; }
  description() { return 'Write content to a file. Creates parent directories as needed.'; }
  inputSchema() { return WriteToolSchema; }
  promptSnippet() { return 'write - create or overwrite a file'; }
  needsPermission() { return true; }

  renderCall(args: unknown, ctx: ToolRenderContext): ToolRenderOutput | string {
    const input = args as WriteToolInput;
    return {
      content: `Write ${input.path} (${(input.content?.length ?? 0)} bytes)`,
      maxLines: 1,
      inline: true,
    };
  }

  renderResult(result: ToolResult, ctx: ToolRenderContext): ToolRenderOutput | string {
    return {
      content: result.content,
      maxLines: 1,
      inline: true,
    };
  }

  async execute(ctx: ToolContext, input: unknown, onUpdate?: ToolStreamCallback, signal?: AbortSignal): Promise<ToolResult> {
    if (signal?.aborted) {
      return { content: 'Operation cancelled', isError: true };
    }
    const { path: filePath, content } = input as WriteToolInput;
    const absPath = path.isAbsolute(filePath) ? filePath : path.join(ctx.workingDir, filePath);
    const exists = fs.existsSync(absPath);
    const action = exists ? 'modify' : 'create';

    // Compute diff for the permission dialog
    let originalContent = '';
    if (exists) {
      try { originalContent = fs.readFileSync(absPath, 'utf-8'); } catch { /* ignore */ }
    }
    const diffLines = exists
      ? computeEditDiff(originalContent, originalContent, content)
      : computeNewFileDiff(content);

    const reqId = makePermissionId();
    const granted = await ctx.permissionSvc.request({
      id: reqId,
      sessionId: ctx.sessionId,
      toolName: 'write',
      action,
      description: `${action === 'create' ? 'Create' : 'Overwrite'} file '${filePath}' (${content.length} bytes)`,
      path: absPath,
      paramsPreview: filePath,
      diffLines,
    });

    if (!granted) return { content: 'Permission denied by user.', isError: true };

    try {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      const original = originalContent; // already read above for diff computation
      fs.writeFileSync(absPath, content, 'utf-8');
      if (ctx.db) {
        addFileChange(ctx.db, {
          session_id: ctx.sessionId,
          file_path: absPath,
          original,
          new_content: content,
          created_at: Date.now(),
        });
      }
      return { content: `File written: ${absPath}`, isError: false };
    } catch (e: any) {
      return { content: `Write failed: ${e.message}`, isError: true };
    }
  }
}
