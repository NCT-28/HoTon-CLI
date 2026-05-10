/**
 * AgentTool: spawns a subagent in an isolated context.
 *
 * The AI calls this tool when it wants to delegate a task to a specialized
 * or general-purpose subagent. The subagent runs with its own system prompt
 * and optional tool restriction. The parent agent receives the subagent's
 * final response as the tool result.
 */

import { HotonClient } from '../client/index.js';
import { ToolRegistry } from './index.js';
import type { Tool, ToolContext, ToolResult } from './index.js';
import { AgentLoop } from '../agent/index.js';
import type { AnthropicMessage } from '../agent/index.js';
import { SubagentManager } from '../subagents/manager.js';
import type { SubagentConfig } from '../subagents/types.js';
import { BUILTIN_AGENTS } from '../subagents/builtin-agents.js';

export interface AgentToolInput {
  description: string;
  prompt: string;
  subagent_type?: string;
}

export class AgentTool implements Tool {
  constructor(
    private readonly client: HotonClient,
    private readonly model: string,
    private readonly providerId: string | undefined,
    private readonly maxTokens: number,
    private readonly parentRegistry: ToolRegistry,
    private readonly subagentManager: SubagentManager,
    private readonly cwd: string,
  ) {}

  name(): string { return 'agent'; }

  description(): string {
    const agents = [
      ...BUILTIN_AGENTS,
      ...this.subagentManager.listAgents(this.cwd).filter(a => !a.isBuiltin),
    ];
    const agentList = agents
      .map(a => `  - ${a.name}: ${a.description}`)
      .join('\n');
    return `Spawn a subagent to complete a task in a separate, isolated context.
The subagent runs with its own system prompt and tool set, then returns its findings.
Use this for delegating research, codebase exploration, or complex multi-step subtasks.

Available subagent types:
${agentList}

If subagent_type is omitted, the general-purpose agent is used.`;
  }

  inputSchema(): object {
    const agents = this.subagentManager.listAgents(this.cwd);
    const agentNames = agents.map(a => a.name);
    return {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description: 'A brief description of what this subagent will do (shown to the user).',
        },
        prompt: {
          type: 'string',
          description: 'The full task prompt for the subagent. Be specific and provide all needed context.',
        },
        subagent_type: {
          type: 'string',
          enum: agentNames,
          description: 'The subagent to use. Omit to use "general-purpose".',
        },
      },
      required: ['description', 'prompt'],
    };
  }

  needsPermission(): boolean { return false; }

  async execute(ctx: ToolContext, rawInput: unknown): Promise<ToolResult> {
    const input = rawInput as AgentToolInput;
    if (!input?.prompt) {
      return { content: 'AgentTool: "prompt" is required.', isError: true };
    }

    const typeName = input.subagent_type ?? 'general-purpose';
    const config = this.subagentManager.getAgent(typeName, this.cwd);

    if (!config) {
      const available = this.subagentManager.listAgents(this.cwd).map(a => a.name).join(', ');
      return {
        content: `Unknown subagent type: "${typeName}". Available: ${available}`,
        isError: true,
      };
    }

    const subRegistry = this.buildSubRegistry(config);

    const agent = new AgentLoop({
      client: this.client,
      model: this.model,
      maxTokens: this.maxTokens,
      systemPrompt: config.systemPrompt,
      tools: subRegistry,
      permissionSvc: ctx.permissionSvc,
      workingDir: ctx.workingDir,
      providerId: this.providerId,
    });

    const messages: AnthropicMessage[] = [
      { role: 'user', content: input.prompt },
    ];

    // Collect subagent output — runs headless (no TUI events forwarded)
    let finalText = '';
    let subagentError = '';
    try {
      for await (const event of agent.run(`sub_${Date.now()}`, messages)) {
        if (event.type === 'token') {
          finalText += event.text;
        } else if (event.type === 'error') {
          subagentError = event.message;
        }
        // tool_call / tool_result events from the subagent are silently consumed
        // (the parent sees only the final result)
      }
    } catch (e: any) {
      return { content: `Subagent failed: ${e.message}`, isError: true };
    }

    // Surface any error that occurred during the run
    if (subagentError) {
      const isToolError = subagentError.toLowerCase().includes('tool') ||
        subagentError.toLowerCase().includes('not supported') ||
        subagentError.toLowerCase().includes('invalid_request');
      const hint = isToolError
        ? ' (subagent tried to use tools — local LMR may not support tool use; try an external provider)'
        : '';
      // If we have partial text alongside the error, include it so the caller
      // can see what the subagent produced before it failed.
      if (finalText.trim()) {
        return { content: `${finalText.trim()}\n\n[ERROR] ${subagentError}${hint}`, isError: true };
      }
      return { content: `Subagent error: ${subagentError}${hint}`, isError: true };
    }

    if (!finalText.trim()) {
      return {
        content: '(subagent returned no output — it may have failed silently, timed out, or the local model does not support tool use in subagent context)',
        isError: true,
      };
    }

    return {
      content: finalText.trim(),
      isError: false,
    };
  }

  /**
   * Builds a ToolRegistry for a subagent by applying its allowlist/blocklist
   * against the parent registry.
   */
  private buildSubRegistry(config: SubagentConfig): ToolRegistry {
    const all = this.parentRegistry.list();
    let tools = all;

    if (config.tools && config.tools.length > 0) {
      const allowed = new Set(config.tools);
      tools = tools.filter(t => allowed.has(t.name()));
    }

    if (config.disallowedTools && config.disallowedTools.length > 0) {
      const blocked = new Set(config.disallowedTools);
      tools = tools.filter(t => !blocked.has(t.name()));
    }

    // Never allow the agent tool itself inside a subagent (prevents recursion)
    tools = tools.filter(t => t.name() !== 'agent');

    const sub = new ToolRegistry();
    for (const t of tools) sub.register(t);
    return sub;
  }
}
