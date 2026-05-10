/**
 * Subagent configuration types for HoTon.
 *
 * Subagents are separate AI agent instances spawned via the `agent` tool.
 * Unlike Skills (which inject instructions into the current context), subagents
 * run in isolation with their own system prompt and optional tool restriction.
 *
 * Priority order: project > user > builtin
 * Storage:
 *   project: .hoton/agents/<name>.md
 *   user:    ~/.hoton/agents/<name>.md
 *   builtin: embedded in this codebase
 */

export type SubagentLevel = 'project' | 'user' | 'builtin';

/**
 * Configuration for a subagent as stored in markdown files or built-in registry.
 *
 * Markdown file format:
 * ```
 * ---
 * name: my-agent
 * description: What this agent does and when to use it
 * tools: [bash, view, grep]        # optional allowlist
 * disallowed_tools: [bash]         # optional blocklist (applied after allowlist)
 * ---
 * System prompt for the subagent goes here.
 * ```
 */
export interface SubagentConfig {
  /** Unique identifier / display name */
  name: string;

  /** One-line description — shown to the AI to decide when to spawn this agent */
  description: string;

  /** Full system prompt for the subagent */
  systemPrompt: string;

  /**
   * Optional tool allowlist.
   * When set, the subagent can only use these tools.
   * When omitted, the subagent inherits all registered tools.
   */
  tools?: string[];

  /**
   * Optional tool blocklist — applied after the allowlist.
   * Useful for restricting a specific tool without specifying the full allowlist.
   */
  disallowedTools?: string[];

  level: SubagentLevel;
  filePath?: string;
  isBuiltin?: boolean;
}
