/**
 * RoleRouterTool — CLI-facing tool for role-based requirement routing.
 * Implements the Tool interface and delegates to RoleRouter.
 */

import { HotonClient } from '../client/index.js';
import { ToolRegistry } from '../tools/index.js';
import type { Tool, ToolContext, ToolResult } from '../tools/index.js';
import { SubagentManager } from '../subagents/manager.js';
import { PermissionService } from '../permission/index.js';
import type Database from 'better-sqlite3';

import { RoleRouter } from './router.js';
import type { Role } from './types.js';
import { ROLE_AGENTS } from './agents.js';

export interface RoleToolInput {
  requirement: string;
  role?: Role;
}

export class RoleRouterTool implements Tool {
  private router: RoleRouter | null = null;

  constructor(
    private readonly client: HotonClient,
    private readonly model: string,
    private readonly maxTokens: number,
    private readonly subagentManager: SubagentManager,
    private readonly toolRegistry: ToolRegistry,
    private readonly permissionSvc: PermissionService,
    private readonly workingDir: string,
    private readonly providerId?: string,
    private readonly db?: Database.Database,
  ) {}

  private getRouter(): RoleRouter {
    if (!this.router) {
      this.router = new RoleRouter(
        this.client,
        this.model,
        this.maxTokens,
        this.subagentManager,
        this.toolRegistry,
        this.permissionSvc,
        this.workingDir,
        this.providerId,
        this.db,
      );
    }
    return this.router;
  }

  name(): string { return 'roles'; }

  description(): string {
    const roleList = ROLE_AGENTS
      .map(a => `  - ${a.name}: ${a.description}`)
      .join('\n');
    return `Route a requirement to the appropriate role agent: PM for analysis, BA for specs, Dev for code, QA for testing.

Available roles:
${roleList}

If 'role' is specified, routing is bypassed and the requirement is sent directly to that agent.
If 'role' is omitted, the requirement is classified automatically based on keywords.`;
  }

  inputSchema(): object {
    return {
      type: 'object',
      properties: {
        requirement: {
          type: 'string',
          description: 'The requirement or task to route to a role agent.',
        },
        role: {
          type: 'string',
          enum: ['pm', 'ba', 'dev', 'qa'],
          description: 'Optional role override. If omitted, requirement is classified automatically.',
        },
      },
      required: ['requirement'],
    };
  }

  needsPermission(): boolean { return false; }

  async execute(ctx: ToolContext, rawInput: unknown): Promise<ToolResult> {
    const input = rawInput as RoleToolInput;
    if (!input?.requirement) {
      return { content: 'roles tool: "requirement" is required.', isError: true };
    }

    try {
      const result = await this.getRouter().route(
        input.requirement,
        input.role as Role | undefined,
      );

      const output = [
        `Role: ${result.role}`,
        `Type: ${result.requirement.type}`,
        `Priority: ${result.requirement.priority}`,
        '',
        result.result.output,
      ].join('\n');

      return { content: output, isError: false };
    } catch (e: any) {
      return { content: `roles tool error: ${e.message}`, isError: true };
    }
  }
}