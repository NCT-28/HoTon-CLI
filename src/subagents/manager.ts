/**
 * SubagentManager: discovers and provides subagent configurations.
 *
 * Priority: project (.hoton/agents/) > user (~/.hoton/agents/) > builtin
 * Agents with the same name at a lower priority level are shadowed.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import type { SubagentConfig, SubagentLevel } from './types.js';
import { BUILTIN_AGENTS } from './builtin-agents.js';

function parseAgentFile(filePath: string, level: SubagentLevel): SubagentConfig | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!match) return null;

    const fm = match[1];
    const systemPrompt = match[2].trim();
    if (!systemPrompt) return null;

    const get = (key: string) => {
      const m = fm.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
      return m?.[1]?.trim() ?? '';
    };

    const name = get('name') || path.basename(filePath, '.md');
    const description = get('description') || '';

    const parseList = (key: string): string[] | undefined => {
      const val = get(key);
      if (!val) return undefined;
      return val.replace(/[\[\]]/g, '').split(',').map(s => s.trim()).filter(Boolean);
    };

    return {
      name,
      description,
      systemPrompt,
      tools: parseList('tools'),
      disallowedTools: parseList('disallowed_tools'),
      level,
      filePath,
    };
  } catch {
    return null;
  }
}

function discoverFromDir(dir: string, level: SubagentLevel): SubagentConfig[] {
  if (!fs.existsSync(dir)) return [];
  try {
    return fs.readdirSync(dir)
      .filter(f => f.endsWith('.md'))
      .map(f => parseAgentFile(path.join(dir, f), level))
      .filter((a): a is SubagentConfig => a !== null);
  } catch {
    return [];
  }
}

export class SubagentManager {
  private cache = new Map<string, SubagentConfig[]>();

  /** Returns all agents in priority order (project > user > builtin). */
  listAgents(cwd: string): SubagentConfig[] {
    const key = cwd;
    if (this.cache.has(key)) return this.cache.get(key)!;

    const projectAgents = discoverFromDir(path.join(cwd, '.hoton', 'agents'), 'project');
    const userAgents = discoverFromDir(path.join(os.homedir(), '.hoton', 'agents'), 'user');

    const seen = new Set<string>();
    const merged: SubagentConfig[] = [];

    for (const a of [...projectAgents, ...userAgents, ...BUILTIN_AGENTS]) {
      const key = a.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(a);
      }
    }

    this.cache.set(key, merged);
    return merged;
  }

  /** Finds a subagent by name (case-insensitive). Returns null if not found. */
  getAgent(name: string, cwd: string): SubagentConfig | null {
    const lower = name.toLowerCase();
    return this.listAgents(cwd).find(a => a.name.toLowerCase() === lower) ?? null;
  }

  clearCache(): void {
    this.cache.clear();
  }
}
