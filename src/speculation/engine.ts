/**
 * Speculation Engine
 *
 * Speculatively executes the accepted suggestion before the user confirms,
 * using a forked agent run with copy-on-write file isolation.
 *
 * Flow:
 * 1. Suggestion shown → startSpeculation() fires in background
 * 2. Speculative loop runs (read-only tools + overlay writes)
 * 3. User accepts → acceptSpeculation() copies overlay to real FS, returns messages
 * 4. User types / dismisses → abortSpeculation() cleans up
 */

import { HotonClient } from '../client/index.js';
import { ToolRegistry, ToolContext } from '../tools/index.js';
import { PermissionService } from '../permission/index.js';
import type { AnthropicMessage, ContentBlock } from '../agent/index.js';
import { OverlayFs } from './overlayFs.js';
import { evaluateToolCall, resolveReadPaths, rewritePathArgs } from './toolGate.js';

const MAX_SPECULATION_TURNS = 20;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SpeculationState {
  id: string;
  status: 'idle' | 'running' | 'completed' | 'boundary' | 'aborted';
  suggestion: string;
  overlayFs: OverlayFs | null;
  abortController: AbortController | null;
  messages: AnthropicMessage[];
  startTime: number;
  toolUseCount: number;
  donePromise?: Promise<void>;
}

export interface SpeculationResult {
  filesApplied: string[];
  messages: AnthropicMessage[];
  timeSavedMs: number;
}

export const IDLE_SPECULATION: Readonly<SpeculationState> = Object.freeze({
  id: '',
  status: 'idle' as const,
  suggestion: '',
  overlayFs: null,
  abortController: null,
  messages: [],
  startTime: 0,
  toolUseCount: 0,
  donePromise: undefined,
});

// ---------------------------------------------------------------------------
// Bypass permission service — always grants in speculation
// (writes are redirected to overlay so no real FS changes occur until accept)
// ---------------------------------------------------------------------------

class BypassPermissionService extends PermissionService {
  override async request(_req: Parameters<PermissionService['request']>[0]): Promise<boolean> {
    return true;
  }
}

// ---------------------------------------------------------------------------
// Start speculation
// ---------------------------------------------------------------------------

export async function startSpeculation(
  client: HotonClient,
  model: string,
  providerId: string | undefined,
  suggestion: string,
  registry: ToolRegistry,
  cwd: string,
  parentSignal?: AbortSignal,
  systemPrompt?: string,
): Promise<SpeculationState> {
  const abortController = new AbortController();

  if (parentSignal?.aborted) {
    return {
      id: Math.random().toString(36).slice(2, 10),
      status: 'aborted',
      suggestion,
      overlayFs: null,
      abortController,
      messages: [],
      startTime: Date.now(),
      toolUseCount: 0,
    };
  }

  let parentAbortHandler: (() => void) | undefined;
  if (parentSignal) {
    parentAbortHandler = () => abortController.abort();
    parentSignal.addEventListener('abort', parentAbortHandler, { once: true });
  }

  const overlayFs = new OverlayFs(cwd);
  const startTime = Date.now();

  const state: SpeculationState = {
    id: Math.random().toString(36).slice(2, 10),
    status: 'running',
    suggestion,
    overlayFs,
    abortController,
    messages: [],
    startTime,
    toolUseCount: 0,
  };

  const loopPromise = runSpeculativeLoop(client, model, providerId, state, registry, cwd, systemPrompt)
    .then((messages) => {
      if (abortController.signal.aborted) {
        state.status = 'aborted';
        return;
      }
      if (state.status === 'running') {
        state.messages = messages;
        state.status = 'completed';
      }
    })
    .catch(async () => {
      if (state.status === 'running') {
        state.status = 'aborted';
      }
      await overlayFs.cleanup();
    })
    .finally(() => {
      if (parentSignal && parentAbortHandler) {
        parentSignal.removeEventListener('abort', parentAbortHandler);
      }
    });

  state.donePromise = loopPromise;
  void loopPromise; // suppress unused (it's stored in donePromise)

  return state;
}

// ---------------------------------------------------------------------------
// Speculative execution loop
// ---------------------------------------------------------------------------

async function runSpeculativeLoop(
  client: HotonClient,
  model: string,
  providerId: string | undefined,
  state: SpeculationState,
  registry: ToolRegistry,
  cwd: string,
  systemPrompt?: string,
): Promise<AnthropicMessage[]> {
  const streamPath = providerId
    ? `/v1/providers/${providerId}/messages`
    : '/v1/messages';
  const bypassPermSvc = new BypassPermissionService();
  const speculationSessionId = `speculation_${state.id}`;

  const history: AnthropicMessage[] = [
    { role: 'user', content: state.suggestion },
  ];

  for (let turn = 0; turn < MAX_SPECULATION_TURNS; turn++) {
    if (state.abortController?.signal.aborted) break;

    const toolDefs = registry.toAnthropicTools();
    const requestBody: any = {
      model,
      max_tokens: 4096,
      stream: true,
      messages: history,
    };
    if (systemPrompt) requestBody.system = systemPrompt;
    if (toolDefs.length > 0) requestBody.tools = toolDefs;

    let currentText = '';
    const toolCalls: Array<{ id: string; name: string; inputJson: string }> = [];
    let activeToolIndex = -1;
    let activeBlockType = '';
    let hitBoundary = false;

    try {
      for await (const line of client.postStream(streamPath, requestBody)) {
        if (state.abortController?.signal.aborted) break;
        if (!line.startsWith('data: ')) continue;
        const dataStr = line.slice(6).trim();
        if (dataStr === '[DONE]') break;
        if (!dataStr) continue;

        let event: Record<string, unknown>;
        try {
          event = JSON.parse(dataStr) as Record<string, unknown>;
        } catch {
          continue;
        }

        switch (event['type']) {
          case 'content_block_start': {
            const block = event['content_block'] as Record<string, unknown> | undefined;
            activeBlockType = (block?.['type'] as string) ?? '';
            if (activeBlockType === 'tool_use') {
              toolCalls.push({
                id: (block?.['id'] as string) ?? '',
                name: (block?.['name'] as string) ?? '',
                inputJson: '',
              });
              activeToolIndex = toolCalls.length - 1;
            }
            break;
          }
          case 'content_block_delta': {
            const delta = event['delta'] as Record<string, unknown> | undefined;
            if (delta?.['type'] === 'text_delta') {
              currentText += (delta['text'] as string) ?? '';
            } else if (delta?.['type'] === 'input_json_delta' && activeToolIndex >= 0) {
              toolCalls[activeToolIndex].inputJson += (delta['partial_json'] as string) ?? '';
            }
            break;
          }
          case 'content_block_stop':
            activeBlockType = '';
            activeToolIndex = -1;
            break;
        }
      }
    } catch {
      break;
    }

    if (state.abortController?.signal.aborted) break;

    // Build assistant message
    const assistantBlocks: ContentBlock[] = [];
    if (currentText) assistantBlocks.push({ type: 'text', text: currentText });
    for (const tc of toolCalls) {
      let input: unknown = {};
      try {
        input = JSON.parse(tc.inputJson || '{}');
      } catch {
        // keep empty object
      }
      assistantBlocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input });
    }

    if (assistantBlocks.length > 0) {
      history.push({ role: 'assistant', content: assistantBlocks });
    }

    // No tool calls → text-only response, speculation complete
    if (toolCalls.length === 0) break;

    // Execute tool calls through the gate
    const toolResultBlocks: ContentBlock[] = [];

    for (const tc of toolCalls) {
      if (state.abortController?.signal.aborted) {
        hitBoundary = true;
        break;
      }

      let input: Record<string, unknown> = {};
      try {
        input = JSON.parse(tc.inputJson || '{}') as Record<string, unknown>;
      } catch {
        // keep empty object
      }

      const gateAction = evaluateToolCall(tc.name);

      if (gateAction === 'boundary') {
        hitBoundary = true;
        break;
      }

      if (gateAction === 'redirect') {
        try {
          await rewritePathArgs(input, state.overlayFs!);
        } catch {
          hitBoundary = true;
          break;
        }
      } else {
        // allow: resolve reads from overlay if previously written
        resolveReadPaths(input, state.overlayFs!);
      }

      const tool = registry.get(tc.name);
      if (!tool) {
        toolResultBlocks.push({
          type: 'tool_result',
          tool_use_id: tc.id,
          content: `Unknown tool: ${tc.name}`,
          is_error: true,
        });
        continue;
      }

      const ctx: ToolContext = {
        sessionId: speculationSessionId,
        workingDir: cwd,
        permissionSvc: bypassPermSvc,
        db: undefined,
        signal: state.abortController?.signal,
      };

      try {
        const result = await tool.execute(ctx, input, undefined, state.abortController?.signal);
        state.toolUseCount++;
        toolResultBlocks.push({
          type: 'tool_result',
          tool_use_id: tc.id,
          content: result.content,
          is_error: result.isError,
        });
      } catch (e: unknown) {
        toolResultBlocks.push({
          type: 'tool_result',
          tool_use_id: tc.id,
          content: `Tool error: ${e instanceof Error ? e.message : 'unknown'}`,
          is_error: true,
        });
      }
    }

    if (hitBoundary) {
      state.status = 'boundary';
      break;
    }

    if (toolResultBlocks.length > 0) {
      history.push({ role: 'user', content: toolResultBlocks });
    }
  }

  return history;
}

// ---------------------------------------------------------------------------
// Accept speculation
// ---------------------------------------------------------------------------

/**
 * Apply overlay files to real filesystem and return the speculated messages.
 * Call this when the user accepts the suggestion that was speculated.
 */
export async function acceptSpeculation(
  state: SpeculationState,
): Promise<SpeculationResult> {
  const timeSavedMs = Math.max(0, Date.now() - state.startTime);
  try {
    const filesApplied = state.overlayFs
      ? await state.overlayFs.applyToReal()
      : [];

    return {
      filesApplied,
      messages: state.messages,
      timeSavedMs,
    };
  } finally {
    if (state.overlayFs) {
      await state.overlayFs.cleanup();
    }
  }
}

// ---------------------------------------------------------------------------
// Abort speculation
// ---------------------------------------------------------------------------

export async function abortSpeculation(state: SpeculationState): Promise<void> {
  if (state.status === 'idle' || state.status === 'aborted') return;
  // Signal abort first — tool executions check this signal
  state.abortController?.abort();
  (state as { status: SpeculationState['status'] }).status = 'aborted';
  // Wait for the tool loop to acknowledge abort by joining the done promise
  if (state.donePromise) {
    await state.donePromise.catch(() => { /* ignore abort errors */ });
  }
  if (state.overlayFs) {
    await state.overlayFs.cleanup();
  }
}
