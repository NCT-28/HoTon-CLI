/**
 * Role routing engine — classifies requirements and dispatches to the appropriate role agent.
 */

import { v4 as uuidv4 } from 'uuid';
import { AgentLoop } from '../agent/index.js';
import type { AnthropicMessage } from '../agent/index.js';
import { HotonClient } from '../client/index.js';
import { ToolRegistry, ToolContext } from '../tools/index.js';
import { SubagentManager } from '../subagents/manager.js';
import type { SubagentConfig } from '../subagents/types.js';
import { PermissionService } from '../permission/index.js';
import type Database from 'better-sqlite3';

import { ROLE_AGENTS } from './agents.js';
import { classifyRequirement } from './classifier.js';
import type { Role, Requirement, RoleResult, RouteResult } from './types.js';
import { Guardian } from '../guardian/index.js';
import type { GuardianState, GateResult, GuardianCard } from '../guardian/types.js';
import { GuardianAudit } from '../guardian/audit.js';
import { CircuitBreaker } from '../guardian/circuit.js';

export class RoleRouter {
  private guardianState: GuardianState;
  private guardianAudit: GuardianAudit;
  private circuitBreaker: CircuitBreaker;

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
  ) {
    this.guardianState = {
      requirementId: '',
      cards: [],
      gateResults: [],
      yellowCardCount: { pm: 0, ba: 0, dev: 0, qa: 0 },
      grimTriggerActive: false,
      escalated: false,
    };
    this.guardianAudit = new GuardianAudit('');
    this.circuitBreaker = new CircuitBreaker();
  }

  /**
   * Classify requirement and dispatch to appropriate role agent.
   */
  async route(requirement: string, forceRole?: Role): Promise<RouteResult> {
    const classification = classifyRequirement(requirement);

    const req: Requirement = {
      id: uuidv4(),
      description: requirement,
      type: classification.type,
      priority: classification.priority,
      originalInput: requirement,
    };

    // Initialize Guardian state for this requirement
    this.guardianState = {
      requirementId: req.id,
      cards: [],
      gateResults: [],
      yellowCardCount: { pm: 0, ba: 0, dev: 0, qa: 0 },
      grimTriggerActive: false,
      escalated: false,
    };
    this.guardianAudit = new GuardianAudit(req.id);
    this.circuitBreaker = new CircuitBreaker();

    const role = forceRole ?? this.classifyToRole(req);
    const result = await this.dispatchToRole(role, req);

    return { requirement: req, role, result };
  }

  /**
   * Map requirement type to the appropriate role.
   */
  private classifyToRole(req: Requirement): Role {
    switch (req.type) {
      case 'feature':
        return 'ba';
      case 'bugfix':
        return 'dev';
      case 'refactor':
        return 'dev';
      case 'docs':
        return 'dev';
      case 'test':
        return 'qa';
      case 'unknown':
      default:
        return 'pm';
    }
  }

  /**
   * Dispatch requirement to a specific role agent.
   */
  private async dispatchToRole(role: Role, req: Requirement): Promise<RoleResult> {
    const config = this.getRoleAgent(role);
    if (!config) {
      return {
        role,
        output: `No agent found for role: ${role}`,
        deliverable: { type: 'report', content: `Role ${role} not configured` },
        timestamp: Date.now(),
      };
    }

    const subRegistry = this.buildSubRegistry(config);

    const agent = new AgentLoop({
      client: this.client,
      model: this.model,
      maxTokens: this.maxTokens,
      systemPrompt: config.systemPrompt,
      tools: subRegistry,
      permissionSvc: this.permissionSvc,
      workingDir: this.workingDir,
      providerId: this.providerId,
      db: this.db,
    });

    const messages: AnthropicMessage[] = [
      { role: 'user', content: req.description },
    ];

    let finalText = '';
    let subagentError = '';
    try {
      for await (const event of agent.run(`role_${role}_${Date.now()}`, messages)) {
        if (event.type === 'token') {
          finalText += event.text;
        } else if (event.type === 'error') {
          subagentError = event.message;
        }
      }
    } catch (e: any) {
      subagentError = e.message;
    }

    if (subagentError) {
      return {
        role,
        output: `Error: ${subagentError}`,
        deliverable: { type: 'report', content: subagentError },
        timestamp: Date.now(),
      };
    }

    const result: RoleResult = {
      role,
      output: finalText.trim(),
      deliverable: this.extractDeliverable(role, finalText.trim()),
      timestamp: Date.now(),
    };

    // Guardian gate evaluation
    const guardian = new Guardian(this.guardianState);
    const gateNum = this.roleToGate(role);
    const gateResult = guardian.evaluate(role, result, gateNum);

    this.guardianState.gateResults.push(gateResult);

    if (gateResult.passed) {
      this.guardianAudit.logGatePassed(gateNum, role);
      this.circuitBreaker.reset();
      return result;
    }

    // Handle failure
    if (gateResult.guardianCard) {
      const card = gateResult.guardianCard;

      if (card.type === 'yellow') {
        this.guardianAudit.logYellowCard(card);
        const trip = this.circuitBreaker.recordYellow(role);
        if (trip.tripped) {
          this.guardianState.escalated = true;
          this.guardianAudit.logEscalated(role, trip.reason);
          return {
            role,
            output: `[FROZEN] Guardian circuit broken: ${trip.reason}`,
            deliverable: { type: 'frozen', content: `Circuit breaker tripped: ${trip.reason}` },
            timestamp: Date.now(),
            escalationReason: trip.reason,
            guardianCards: this.guardianState.cards,
          };
        }
        // Send back for clarification
        return {
          role,
          output: `[YELLOW_CARD] Missing markers: ${gateResult.missingMarkers?.join(', ')}. Please fix and resubmit.`,
          deliverable: { type: 'clarification_needed', content: gateResult.missingMarkers?.join(', ') ?? '' },
          timestamp: Date.now(),
          escalationReason: `YELLOW_CARD: ${card.reason}`,
          guardianCards: this.guardianState.cards,
        };
      }

      if (card.type === 'red') {
        this.guardianAudit.logRedCard(card);
        this.guardianState.escalated = true;
        this.guardianAudit.logEscalated(role, `RED_CARD issued to ${role}`);
        return {
          role,
          output: `[RED_CARD] Requirement frozen. Human review required.`,
          deliverable: { type: 'frozen', content: card.evidence },
          timestamp: Date.now(),
          escalationReason: `RED_CARD: ${card.reason}`,
          guardianCards: this.guardianState.cards,
        };
      }
    }

    return result;
  }

  /**
   * Map role to its corresponding gate number.
   */
  private roleToGate(role: Role): 1 | 2 | 3 | 4 {
    switch (role) {
      case 'pm': return 1;
      case 'ba': return 2;
      case 'dev': return 3;
      case 'qa': return 4;
    }
  }

  /**
   * Get agent config for a role, checking project/user/builtin then falling back to ROLE_AGENTS.
   */
  private getRoleAgent(role: Role): SubagentConfig | null {
    const fromManager = this.subagentManager.getAgent(role, this.workingDir);
    if (fromManager) return fromManager;

    return ROLE_AGENTS.find(a => a.name === role) ?? null;
  }

  /**
   * Build a filtered ToolRegistry for a subagent.
   */
  private buildSubRegistry(config: SubagentConfig): ToolRegistry {
    let tools = this.toolRegistry.list();

    if (config.tools && config.tools.length > 0) {
      const allowed = new Set(config.tools);
      tools = tools.filter(t => allowed.has(t.name()));
    }

    if (config.disallowedTools && config.disallowedTools.length > 0) {
      const blocked = new Set(config.disallowedTools);
      tools = tools.filter(t => !blocked.has(t.name()));
    }

    tools = tools.filter(t => t.name() !== 'agent');

    const sub = new ToolRegistry();
    for (const t of tools) sub.register(t);
    return sub;
  }

  /**
   * Extract deliverable from agent output based on role.
   */
  private extractDeliverable(role: Role, output: string) {
    switch (role) {
      case 'pm':
      case 'ba':
        return { type: 'spec' as const, content: output };
      case 'dev':
        return { type: 'code' as const, content: output };
      case 'qa':
        return { type: 'test' as const, content: output };
      default:
        return { type: 'report' as const, content: output };
    }
  }
}