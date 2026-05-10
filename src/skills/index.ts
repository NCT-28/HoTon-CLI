import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { BUNDLED_SKILLS } from './bundled.js';

export interface SkillConfig {
  name: string;
  description: string;
  content: string;
  level: 'project' | 'user' | 'builtin';
  filePath: string;
}

/**
 * Parse a SKILL.md file with YAML frontmatter.
 * Expected format:
 *   ---
 *   name: my-skill
 *   description: What this skill does
 *   ---
 *   Skill content here...
 */
function parseSkillMd(filePath: string, level: 'project' | 'user'): SkillConfig | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!fmMatch) return null;

    const frontmatter = fmMatch[1];
    const content = fmMatch[2].trim();

    const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
    const descMatch = frontmatter.match(/^description:\s*(.+)$/m);
    if (!nameMatch) return null;

    return {
      name: nameMatch[1].trim(),
      description: descMatch ? descMatch[1].trim() : '',
      content,
      level,
      filePath,
    };
  } catch {
    return null;
  }
}

/**
 * Discover all skills under `<baseDir>/skills/<name>/SKILL.md`.
 */
function discoverSkills(baseDir: string, level: 'project' | 'user'): SkillConfig[] {
  const skillsDir = path.join(baseDir, 'skills');
  if (!fs.existsSync(skillsDir)) return [];

  try {
    const entries = fs.readdirSync(skillsDir, { withFileTypes: true });
    const results: SkillConfig[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillFile = path.join(skillsDir, entry.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;
      const skill = parseSkillMd(skillFile, level);
      if (skill) results.push(skill);
    }
    return results;
  } catch {
    return [];
  }
}

/**
 * Manages skill configs discovered from project and user-level `.hoton/skills/` directories.
 *
 * Precedence: project (.hoton/skills/) > user (~/.hoton/skills/)
 * Skills with the same name at a lower level are shadowed by higher-level ones.
 */
export class SkillManager {
  private cache = new Map<string, SkillConfig[]>();

  listSkills(cwd: string): SkillConfig[] {
    if (this.cache.has(cwd)) return this.cache.get(cwd)!;

    const projectDir = path.join(cwd, '.hoton');
    const userDir = path.join(os.homedir(), '.hoton');

    const projectSkills = discoverSkills(projectDir, 'project');
    const userSkills = discoverSkills(userDir, 'user');

    // Project > user > builtin (lower priority shadowed by higher)
    const seen = new Set<string>();
    const merged: SkillConfig[] = [];
    for (const s of [...projectSkills, ...userSkills, ...BUNDLED_SKILLS]) {
      if (!seen.has(s.name)) {
        seen.add(s.name);
        merged.push(s);
      }
    }

    this.cache.set(cwd, merged);
    return merged;
  }

  getSkill(name: string, cwd: string): SkillConfig | null {
    return this.listSkills(cwd).find(s => s.name === name) ?? null;
  }

  clearCache(): void {
    this.cache.clear();
  }
}
