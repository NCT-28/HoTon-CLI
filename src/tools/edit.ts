import { Tool, ToolContext, ToolResult, ToolRenderContext, ToolRenderOutput } from './index.js';
import { makePermissionId } from '../permission/index.js';
import { computeEditDiff } from '../utils/diffUtils.js';
import { addFileChange } from '../db.js';
import * as fs from 'fs';
import * as path from 'path';
import { Type, Static } from '@sinclair/typebox';

// TypeBox schema for edit tool input
export const EditToolSchema = Type.Object({
  file_path: Type.String({ description: 'Path to the file to edit' }),
  old_string: Type.String({ description: 'The string to replace' }),
  new_string: Type.String({ description: 'The replacement string' }),
});

export type EditToolInput = Static<typeof EditToolSchema>;

export class EditTool implements Tool {
  name() { return 'edit'; }
  description() { return 'Replace the first occurrence of old_string with new_string in a file.'; }
  inputSchema() { return EditToolSchema; }
  promptSnippet() { return 'edit - replace text in a file'; }
  needsPermission() { return true; }

  renderCall(args: unknown, ctx: ToolRenderContext): ToolRenderOutput | string {
    const input = args as EditToolInput;
    return {
      content: `Edit ${input.file_path}: "${input.old_string.slice(0, 40)}" → "${input.new_string.slice(0, 40)}"`,
      maxLines: 1,
      inline: true,
    };
  }

  renderResult(result: ToolResult, ctx: ToolRenderContext): ToolRenderOutput | string {
    // If content looks like a diff, let MessageList render it specially
    if (!result.isError && result.content.includes('---') && result.content.includes('+++')) {
      return result.content;
    }
    return {
      content: result.content,
      maxLines: 1,
      inline: true,
    };
  }

  async execute(ctx: ToolContext, input: unknown, _onUpdate?: unknown, _signal?: AbortSignal): Promise<ToolResult> {
    if (_signal?.aborted) {
      return { content: 'Operation cancelled', isError: true };
    }
    const { file_path, old_string, new_string } = input as EditToolInput;
    const absPath = path.isAbsolute(file_path) ? file_path : path.join(ctx.workingDir, file_path);

    if (!fs.existsSync(absPath)) {
      return { content: `File not found: ${absPath}`, isError: true };
    }

    // Read content early so we can compute a diff for the permission dialog
    let fileContent = '';
    try { fileContent = fs.readFileSync(absPath, 'utf-8'); } catch { /* ignore */ }

    const reqId = makePermissionId();
    const diffLines = fileContent ? computeEditDiff(fileContent, old_string, new_string) : undefined;
    const granted = await ctx.permissionSvc.request({
      id: reqId,
      sessionId: ctx.sessionId,
      toolName: 'edit',
      action: 'modify',
      description: `Edit file '${file_path}'`,
      path: absPath,
      paramsPreview: `"${old_string.slice(0, 40)}" → "${new_string.slice(0, 40)}"`,
      diffLines,
    });

    if (!granted) return { content: 'Permission denied by user.', isError: true };

    try {
      // Re-read in case of concurrent modification; fall back to cached content
      const original = fs.existsSync(absPath) ? fs.readFileSync(absPath, 'utf-8') : fileContent;
      if (!original.includes(old_string)) {
        return { content: `old_string not found in file: ${file_path}`, isError: true };
      }
      // Count occurrences — warn if multiple so agent knows only first is replaced
      const occurrences = original.split(old_string).length - 1;
      const idx = original.indexOf(old_string);
      const updated = original.slice(0, idx) + new_string + original.slice(idx + old_string.length);
      fs.writeFileSync(absPath, updated, 'utf-8');
      if (ctx.db) {
        addFileChange(ctx.db, {
          session_id: ctx.sessionId,
          file_path: absPath,
          original,
          new_content: updated,
          created_at: Date.now(),
        });
      }
      const warning = occurrences > 1 ? ` (warning: ${occurrences} occurrences found, only first replaced)` : '';
      return { content: `File edited: ${absPath}${warning}`, isError: false };
    } catch (e: any) {
      return { content: `Edit failed: ${e.message}`, isError: true };
    }
  }
}
