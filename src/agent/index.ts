import { HotonClient } from '../client/index.js';
import { ToolRegistry, ToolContext, ToolResult } from '../tools/index.js';
import { PermissionService } from '../permission/index.js';
import type Database from 'better-sqlite3';
import { Type } from '@sinclair/typebox';

export type AgentEvent =
  | { type: 'token'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool_call'; toolName: string; inputPreview: string }
  | { type: 'tool_result'; toolName: string; content: string; isError: boolean }
  | { type: 'tool_stream'; toolName: string; content: string }
  | { type: 'token_usage'; input: number; output: number }
  | { type: 'done' }
  | { type: 'error'; message: string };

export interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean };

export interface AgentLoopOptions {
  client: HotonClient;
  model: string;
  maxTokens: number;
  systemPrompt?: string;
  tools: ToolRegistry;
  permissionSvc: PermissionService;
  workingDir: string;
  providerId?: string;
  db?: Database.Database;
}

/**
 * Normalize streamed text chunk semantics across providers.
 * Some backends emit incremental deltas, others occasionally emit
 * cumulative snapshots (text so far). This returns only the truly new suffix.
 */
function extractIncrementalChunk(accumulated: string, incoming: string): string {
  if (!incoming) return '';
  if (!accumulated) return incoming;

  // Exact replay of latest chunk/snapshot.
  if (accumulated.endsWith(incoming)) return '';

  // Incoming is a full snapshot that starts from already accumulated text.
  if (incoming.startsWith(accumulated)) {
    return incoming.slice(accumulated.length);
  }

  // Partial overlap: accumulated suffix == incoming prefix.
  const maxOverlap = Math.min(accumulated.length, incoming.length);
  for (let overlap = maxOverlap; overlap > 0; overlap--) {
    if (accumulated.slice(-overlap) === incoming.slice(0, overlap)) {
      return incoming.slice(overlap);
    }
  }

  // No overlap: treat as fresh delta to avoid losing content.
  return incoming;
}

export class AgentLoop {
  private opts: AgentLoopOptions;

  constructor(opts: AgentLoopOptions) {
    this.opts = opts;
  }

  modelSupportsTools(): boolean {
    const m = this.opts.model.toLowerCase();
    // Check for provider/model format (e.g., deepinfra/Qwen/Qwen3.6-35B-A3B)
    if (m.includes('/')) {
      const prefix = m.split('/')[0];
      return ['deepinfra', 'aifpt', 'openai', 'anthropic', 'groq', 'mistral', 'gemini'].includes(prefix);
    }
    return m.startsWith('claude-') || m.startsWith('gpt-') ||
      m.startsWith('o1') || m.startsWith('o3') ||
      m.includes('anthropic') || m.includes('aifpt/') || m.includes('deepinfra/') || m.includes('openai') || m.includes('MiniMax-');
  }

  async *run(sessionId: string, messages: AnthropicMessage[]): AsyncGenerator<AgentEvent> {
    const history = [...messages];
    const maxIter = 50;

    for (let iter = 0; iter < maxIter; iter++) {
      const supportsTools = this.modelSupportsTools();
      const toolDefs = supportsTools ? this.opts.tools.toAnthropicTools() : [];

      const requestBody: any = {
        model: this.opts.model,
        max_tokens: this.opts.maxTokens,
        stream: true,
        messages: history,
      };
      if (this.opts.systemPrompt) requestBody.system = this.opts.systemPrompt;
      if (toolDefs.length > 0) requestBody.tools = toolDefs;

      const streamPath = this.opts.providerId
        ? `/v1/providers/${this.opts.providerId}/messages`
        : '/v1/messages';

      let inputTokens = 0;
      let outputTokens = 0;
      let currentText = '';
      let currentThinking = '';

      const toolCalls: Array<{ id: string; name: string; inputJson: string }> = [];
      let activeToolIndex = -1;
      let activeBlockType = '';

      try {
        for await (const line of this.opts.client.postStream(streamPath, requestBody)) {
          if (!line.startsWith('data: ')) continue;
          const dataStr = line.slice(6).trim();
          if (dataStr === '[DONE]') break;
          if (!dataStr) continue;

          let event: any;
          try {
            event = JSON.parse(dataStr);
          } catch {
            continue;
          }

          switch (event.type) {
            case 'message_start':
              inputTokens = event.message?.usage?.input_tokens ?? 0;
              break;

            case 'content_block_start':
              activeBlockType = event.content_block?.type ?? '';
              if (activeBlockType === 'tool_use') {
                toolCalls.push({
                  id: event.content_block.id,
                  name: event.content_block.name,
                  inputJson: '',
                });
                activeToolIndex = toolCalls.length - 1;
              }
              break;

            case 'content_block_delta':
              if (event.delta?.type === 'text_delta') {
                const rawText = event.delta.text ?? '';
                const text = extractIncrementalChunk(currentText, rawText);
                if (!text) break;
                currentText += text;
                yield { type: 'token', text };
              } else if (event.delta?.type === 'thinking_delta') {
                const text = event.delta.thinking ?? '';
                currentThinking += text;
                yield { type: 'thinking', text };
              } else if (event.delta?.type === 'input_json_delta' && activeToolIndex >= 0) {
                toolCalls[activeToolIndex].inputJson += event.delta.partial_json ?? '';
              }
              break;

            case 'content_block_stop':
              if (activeBlockType === 'tool_use' && activeToolIndex >= 0) {
                const tc = toolCalls[activeToolIndex];
                yield { type: 'tool_call', toolName: tc.name, inputPreview: tc.inputJson.slice(0, 100) };
              }
              activeBlockType = '';
              activeToolIndex = -1;
              break;

            case 'message_delta':
              outputTokens = event.usage?.output_tokens ?? 0;
              break;

            case 'message_stop':
              break;

            case 'error':
              // Execute any pending tool calls before reporting error (with timeout + abort)
              if (toolCalls.length > 0) {
                const errorController = new AbortController();
                const errorCtx: ToolContext = {
                  sessionId,
                  workingDir: this.opts.workingDir,
                  permissionSvc: this.opts.permissionSvc,
                  db: this.opts.db,
                  signal: errorController.signal,
                };
                for (const tc of toolCalls) {
                  let input: unknown = {};
                  try { input = JSON.parse(tc.inputJson || '{}'); } catch {}
                  const tool = this.opts.tools.get(tc.name);
                  if (tool) {
                    if (tool.prepareArguments) input = tool.prepareArguments(input);
                    // Use tool-specific timeout (e.g., BashTool's timeout_ms), default 30s
                    const toolTimeoutMs = (input as any)?.timeout_ms ?? 30000;
                    const toolAbortController = new AbortController();
                    let timeoutId: ReturnType<typeof setTimeout> | undefined;
                    const execResult = await Promise.race([
                      tool.execute(errorCtx, input, undefined, toolAbortController.signal),
                      new Promise<ToolResult>((resolve) => {
                        timeoutId = setTimeout(() => {
                          toolAbortController.abort();
                          resolve({ content: '[timeout exceeded]', isError: true });
                        }, toolTimeoutMs);
                      })
                    ]);
                    if (timeoutId !== undefined) clearTimeout(timeoutId);
                    yield { type: 'tool_result', toolName: tc.name, content: execResult.content, isError: execResult.isError };
                  }
                }
                errorController.abort();
              }
              yield { type: 'error', message: event.message };
              return;
          }
        }
      } catch (e: any) {
        yield { type: 'error', message: e.message };
        return;
      }

      yield { type: 'token_usage', input: inputTokens, output: outputTokens };

      const assistantBlocks: ContentBlock[] = [];
      if (currentThinking) assistantBlocks.push({ type: 'thinking', thinking: currentThinking });
      if (currentText) assistantBlocks.push({ type: 'text', text: currentText });
      for (const tc of toolCalls) {
        let input: unknown = {};
        try { input = JSON.parse(tc.inputJson || '{}'); } catch {}
        assistantBlocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input });
      }

      if (assistantBlocks.length > 0) {
        history.push({ role: 'assistant', content: assistantBlocks });
      }

      if (toolCalls.length === 0) {
        yield { type: 'done' };
        return;
      }

      // Helper to execute a single tool call with streaming, validation, and timeout
      const executeTool = async (
        tc: { id: string; name: string; inputJson: string },
        ctx: ToolContext,
        signal?: AbortSignal
      ) => {
        let input: unknown = {};
        try { input = JSON.parse(tc.inputJson || '{}'); } catch {}

        const tool = this.opts.tools.get(tc.name);
        if (!tool) {
          return { name: tc.name, id: tc.id, result: { content: `Unknown tool: ${tc.name}`, isError: true }, partialOutputs: [] };
        }

        // Phase 4: Apply prepareArguments if tool provides it
        if (tool.prepareArguments) {
          input = tool.prepareArguments(input);
        }

        // Gap 1: Basic input validation
        if (typeof input !== 'object' || input === null) {
          return { name: tc.name, id: tc.id, result: { content: `Invalid input: expected object`, isError: true }, partialOutputs: [] };
        }

        // Collect streaming outputs for this tool
        const partialOutputs: string[] = [];

        // Create streaming callback
        const streamCallback = (toolCallId: string, partial: { content: string; isError: boolean }) => {
          partialOutputs.push(partial.content);
        };

        // Gap 2 & 5: Try-catch with timeout (cleanup in finally to catch tool-throw path)
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        let abortHandler: (() => void) | undefined;
        try {
          // Respect tool's own timeout if specified (e.g., BashTool's timeout_ms)
          const toolTimeoutMs = (input as any)?.timeout_ms ?? 30000;
          // Local abort controller to signal timeout/abort to the tool
          const toolAbortController = new AbortController();
          const toolSignal = toolAbortController.signal;

          // Chain the provided signal to our local controller
          if (signal) {
            abortHandler = () => toolAbortController.abort();
            signal.addEventListener('abort', abortHandler, { once: true });
          }

          const timeoutPromise = new Promise<ToolResult>((resolve) => {
            timeoutId = setTimeout(() => {
              toolAbortController.abort();
              resolve({ content: '[timeout exceeded]', isError: true });
            }, toolTimeoutMs);
          });

          const result = await Promise.race([
            tool.execute(ctx, input, streamCallback, toolSignal),
            timeoutPromise,
          ]);

          return { name: tc.name, id: tc.id, result, partialOutputs };
        } catch (e: any) {
          return {
            name: tc.name, id: tc.id,
            result: { content: `Tool error: ${e.message}`, isError: true },
            partialOutputs: []
          };
        } finally {
          if (timeoutId !== undefined) clearTimeout(timeoutId);
          if (abortHandler && signal) {
            signal.removeEventListener('abort', abortHandler);
          }
        }
      };

      // Phase B: Split tools into parallel and sequential groups
      const parallelToolCalls = toolCalls.filter(tc => {
        const tool = this.opts.tools.get(tc.name);
        return tool?.executionMode?.() === 'parallel';
      });
      const sequentialToolCalls = toolCalls.filter(tc => {
        const tool = this.opts.tools.get(tc.name);
        return tool?.executionMode?.() !== 'parallel';
      });

      // Execute parallel tools concurrently with abort signal
      const parallelController = new AbortController();

      const parallelCtx: ToolContext = {
        sessionId,
        workingDir: this.opts.workingDir,
        permissionSvc: this.opts.permissionSvc,
        db: this.opts.db,
        signal: parallelController.signal,
      };

      // Gap 2: Safe parallel execution with error handling
      const safeExecuteTool = async (tc: { id: string; name: string; inputJson: string }, ctx: ToolContext, signal?: AbortSignal) => {
        try {
          return await executeTool(tc, ctx, signal);
        } catch (e: any) {
          return {
            name: tc.name, id: tc.id,
            result: { content: `Parallel tool error: ${e.message}`, isError: true },
            partialOutputs: []
          };
        }
      };

      const parallelResults = await Promise.all(
        parallelToolCalls.map(tc => safeExecuteTool(tc, parallelCtx, parallelController.signal))
      );
      parallelController.abort(); // Clean up abort controller after parallel execution

      // Execute sequential tools one by one with abort signal
      const sequentialController = new AbortController();
      const sequentialCtx: ToolContext = {
        sessionId,
        workingDir: this.opts.workingDir,
        permissionSvc: this.opts.permissionSvc,
        db: this.opts.db,
        signal: sequentialController.signal,
      };
      const sequentialResults: Array<{ name: string; id: string; result: { content: string; isError: boolean }; partialOutputs: string[] }> = [];
      for (const tc of sequentialToolCalls) {
        sequentialResults.push(await executeTool(tc, sequentialCtx, sequentialController.signal));
      }
      sequentialController.abort(); // Clean up abort controller after sequential execution

      // Gap 4: Only emit meaningful partial outputs on error
      // Combine results and yield tool_stream events first, then final results
      const allResults = [...parallelResults, ...sequentialResults];
      const toolResultBlocks: ContentBlock[] = [];

      for (const { name, id, result, partialOutputs } of allResults) {
        // Only emit partials if tool succeeded or partial is meaningful
        const lastPartial = partialOutputs[partialOutputs.length - 1];
        const isMeaningfulPartial = lastPartial &&
          !lastPartial.includes('[aborted]') &&
          !lastPartial.includes('[timeout exceeded]') &&
          !lastPartial.includes('[timeout]');

        if (result.isError) {
          // On error, only show last partial if meaningful
          if (isMeaningfulPartial && partialOutputs.length > 0) {
            yield { type: 'tool_stream', toolName: name, content: lastPartial };
          }
        } else {
          // On success, emit all partials
          for (const partial of partialOutputs) {
            yield { type: 'tool_stream', toolName: name, content: partial };
          }
        }
        yield { type: 'tool_result', toolName: name, content: result.content, isError: result.isError };
        toolResultBlocks.push({
          type: 'tool_result',
          tool_use_id: id,
          content: result.content,
          is_error: result.isError,
        });
      }

      history.push({ role: 'user', content: toolResultBlocks });
    }

    yield { type: 'error', message: 'Max iterations reached' };
  }
}
