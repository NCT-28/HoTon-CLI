import { Tool, ToolContext, ToolResult } from './index.js';
import { makePermissionId } from '../permission/index.js';
import { Type, Static } from '@sinclair/typebox';

export const FetchToolSchema = Type.Object({
  url: Type.String({ description: 'URL to fetch' }),
  timeout: Type.Optional(Type.Number({ description: 'Timeout in milliseconds (default 15000)' })),
  max_length: Type.Optional(Type.Number({ description: 'Max characters to return (default 50000)' })),
  start_index: Type.Optional(Type.Number({ description: 'Start index for pagination' })),
});

export type FetchToolInput = Static<typeof FetchToolSchema>;

export class FetchTool implements Tool {
  name() { return 'fetch'; }
  description() { return 'Fetch a URL and return the text content.'; }
  inputSchema() { return FetchToolSchema; }
  promptSnippet() { return 'fetch - retrieve URL content'; }
  needsPermission() { return true; }

  async execute(ctx: ToolContext, input: unknown): Promise<ToolResult> {
    const { url, timeout = 15000, max_length = 50000, start_index = 0 } = input as FetchToolInput;

    const reqId = makePermissionId();
    const granted = await ctx.permissionSvc.request({
      id: reqId,
      sessionId: ctx.sessionId,
      toolName: 'fetch',
      action: 'fetch',
      description: `Fetch URL: ${url}`,
      path: url,
      paramsPreview: url,
    });
    if (!granted) return { content: 'Permission denied by user.', isError: true };

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      const res = await fetch(url, {
        headers: { 'User-Agent': 'HoTon-CLI/1.0' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return { content: `HTTP ${res.status}: ${res.statusText}`, isError: true };
      const text = await res.text();
      const slice = text.slice(start_index, start_index + max_length);
      return { content: slice, isError: false };
    } catch (e: any) {
      const msg = e.name === 'AbortError' ? `fetch timed out after ${timeout}ms` : `fetch failed: ${e.message}`;
      return { content: msg, isError: true };
    }
  }
}
