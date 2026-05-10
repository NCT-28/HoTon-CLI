import { Tool, ToolContext, ToolResult } from './index.js';
import { Type, Static } from '@sinclair/typebox';

export const DiagnosticsToolSchema = Type.Object({
  path: Type.String({ description: 'File path to check' }),
});

export type DiagnosticsToolInput = Static<typeof DiagnosticsToolSchema>;

export class DiagnosticsTool implements Tool {
  name() { return 'diagnostics'; }
  description() { return 'Get TypeScript/LSP diagnostics for a file. (LSP not configured in this build)'; }
  inputSchema() { return DiagnosticsToolSchema; }
  promptSnippet() { return 'diagnostics - check TypeScript errors'; }
  needsPermission() { return false; }

  async execute(_ctx: ToolContext, _input: unknown): Promise<ToolResult> {
    return { content: 'No LSP configured. Run tsc --noEmit for TypeScript diagnostics.', isError: false };
  }
}
