/**
 * HoTon long-term memory system.
 *
 * After each assistant turn, an extraction agent (separate, non-streaming API
 * call) reads the recent conversation and extracts durable facts. These are
 * written to `.hoton/memory/{category}/` as markdown files with YAML frontmatter.
 *
 * Before each user turn the stored memories are loaded and injected into the
 * system prompt so the AI can use them as context in future sessions.
 *
 * Categories:
 *   user       — user preferences, habits, tools
 *   project    — project conventions, architecture, patterns
 *   feedback   — corrections, preferences the user expressed
 *   reference  — key files, URLs, commands, important references
 */

import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { HotonClient } from '../client/index.js';
import type { AnthropicMessage } from '../agent/index.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export type MemoryCategory = 'user' | 'project' | 'feedback' | 'reference';

export interface MemoryEntry {
  id: string;
  category: MemoryCategory;
  content: string;
  importance: number;  // 0.1 – 1.0
  tags: string[];
  createdAt: number;
  confirmedCount: number;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const VALID_CATEGORIES: MemoryCategory[] = ['user', 'project', 'feedback', 'reference'];
const MAX_MEMORY_INJECT_CHARS = 2500;

/** Extraction fires every N assistant turns to limit API usage. */
export const EXTRACT_EVERY_N_TURNS = 3;

const EXTRACTION_SYSTEM = `You are analyzing a conversation to extract durable facts worth remembering in future sessions.

Extract only facts that would still be useful next week. Skip task-specific details.

Focus on:
- User preferences: tools, coding style, shortcuts, workflows ("uses pnpm, not npm")
- Project conventions: patterns, frameworks, naming rules, architecture decisions
- Feedback: corrections the user gave, things they liked or disliked
- References: key file paths, important commands, URLs

For each fact output:
- category: "user" | "project" | "feedback" | "reference"
- content: 1-2 sentences, concrete and specific
- importance: 0.1–1.0 (1.0 = must always follow, 0.5 = useful preference, 0.1 = minor detail)
- tags: 2-5 keywords

Return ONLY a JSON array. If nothing worth remembering, return [].
Example: [{"category":"project","content":"Uses TypeScript strict mode. Never use \`any\`.","importance":0.9,"tags":["typescript","conventions"]}]`;

// ─── Store ────────────────────────────────────────────────────────────────────

function memoryDir(cwd: string): string {
  return path.join(cwd, '.hoton', 'memory');
}

function parseMemoryFile(filePath: string): MemoryEntry | null {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!match) return null;

    const fm = match[1];
    const content = match[2].trim();
    if (!content) return null;

    const get = (key: string) => { const m = fm.match(new RegExp(`^${key}:\\s*(.+)$`, 'm')); return m?.[1]?.trim() ?? ''; };
    const id = get('id') || path.basename(filePath, '.md');
    const category = get('category');
    if (!VALID_CATEGORIES.includes(category as MemoryCategory)) return null;

    const tagsRaw = get('tags');
    const tags = tagsRaw
      ? tagsRaw.replace(/[\[\]]/g, '').split(',').map(t => t.trim()).filter(Boolean)
      : [];

    return {
      id,
      category: category as MemoryCategory,
      content,
      importance: parseFloat(get('importance') || '0.5'),
      tags,
      createdAt: parseInt(get('created_at') || '0', 10),
      confirmedCount: parseInt(get('confirmed_count') || '0', 10),
    };
  } catch {
    return null;
  }
}

function writeMemoryEntry(cwd: string, entry: MemoryEntry): void {
  const dir = path.join(memoryDir(cwd), entry.category);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `${entry.id}.md`);
  const yaml = [
    '---',
    `id: ${entry.id}`,
    `category: ${entry.category}`,
    `importance: ${entry.importance.toFixed(2)}`,
    `tags: [${entry.tags.join(', ')}]`,
    `created_at: ${entry.createdAt}`,
    `confirmed_count: ${entry.confirmedCount}`,
    '---',
    entry.content,
  ].join('\n');
  fs.writeFileSync(filePath, yaml, 'utf-8');
}

export function loadAllMemories(cwd: string): MemoryEntry[] {
  const root = memoryDir(cwd);
  if (!fs.existsSync(root)) return [];

  const entries: MemoryEntry[] = [];
  for (const cat of VALID_CATEGORIES) {
    const catDir = path.join(root, cat);
    if (!fs.existsSync(catDir)) continue;
    try {
      for (const file of fs.readdirSync(catDir)) {
        if (!file.endsWith('.md')) continue;
        const entry = parseMemoryFile(path.join(catDir, file));
        if (entry) entries.push(entry);
      }
    } catch { /* ignore unreadable dirs */ }
  }

  return entries.sort((a, b) => b.importance - a.importance);
}

export function forgetMatching(cwd: string, query: string): number {
  const root = memoryDir(cwd);
  if (!fs.existsSync(root)) return 0;
  const q = query.toLowerCase();
  let deleted = 0;
  for (const cat of VALID_CATEGORIES) {
    const catDir = path.join(root, cat);
    if (!fs.existsSync(catDir)) continue;
    try {
      for (const file of fs.readdirSync(catDir)) {
        if (!file.endsWith('.md')) continue;
        const fp = path.join(catDir, file);
        const entry = parseMemoryFile(fp);
        if (!entry) continue;
        if (entry.content.toLowerCase().includes(q) || entry.tags.some(t => t.toLowerCase().includes(q))) {
          fs.unlinkSync(fp);
          deleted++;
        }
      }
    } catch { /* ignore */ }
  }
  return deleted;
}

// ─── Recall ───────────────────────────────────────────────────────────────────

/**
 * Builds the memory block injected into the system prompt.
 * Loads all memories from `.hoton/memory/`, groups by category,
 * and truncates to MAX_MEMORY_INJECT_CHARS.
 */
export function buildMemoryBlock(cwd: string): string {
  const entries = loadAllMemories(cwd);
  if (entries.length === 0) return '';

  const grouped: Partial<Record<MemoryCategory, string[]>> = {};
  let totalChars = 0;

  for (const entry of entries) {
    if (totalChars >= MAX_MEMORY_INJECT_CHARS) break;
    if (!grouped[entry.category]) grouped[entry.category] = [];
    const line = `- ${entry.content}${entry.tags.length ? ` [${entry.tags.join(', ')}]` : ''}`;
    grouped[entry.category]!.push(line);
    totalChars += line.length;
  }

  const categoryLabels: Record<MemoryCategory, string> = {
    user: 'User preferences',
    project: 'Project conventions',
    feedback: 'Feedback',
    reference: 'References',
  };

  const sections = (Object.keys(grouped) as MemoryCategory[])
    .map(cat => `### ${categoryLabels[cat]}\n${grouped[cat]!.join('\n')}`)
    .join('\n\n');

  return `# Long-term Memory\n${sections}`;
}

// ─── Extraction ───────────────────────────────────────────────────────────────

/**
 * Computes a simple word-overlap similarity between two strings (0–1).
 * Used for deduplication: entries with > 0.7 similarity are skipped.
 */
function wordSimilarity(a: string, b: string): number {
  const wa = new Set(a.toLowerCase().split(/\s+/));
  const wb = new Set(b.toLowerCase().split(/\s+/));
  const intersection = [...wa].filter(w => wb.has(w)).length;
  const union = new Set([...wa, ...wb]).size;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Runs the memory extraction agent on recent conversation turns.
 * This is async/fire-and-forget — errors are silently ignored.
 *
 * Returns the number of new memory entries saved.
 */
export async function extractMemories(
  client: HotonClient,
  model: string,
  providerId: string | undefined,
  messages: AnthropicMessage[],
  cwd: string,
): Promise<number> {
  if (messages.length < 4) return 0;

  // Summarise the last 8 messages (≤ 400 chars each) for the extraction prompt
  const recent = messages.slice(-8);
  const msgText = recent
    .map(m => {
      const role = m.role === 'user' ? 'User' : 'Assistant';
      const text = Array.isArray(m.content)
        ? (m.content as any[]).filter(b => b.type === 'text').map(b => b.text).join(' ')
        : String(m.content);
      return `${role}: ${text.slice(0, 400)}`;
    })
    .join('\n\n');

  const msgPath = providerId
    ? `/v1/providers/${providerId}/messages`
    : '/v1/messages';

  try {
    const response = await client.post(msgPath, {
      model,
      max_tokens: 800,
      stream: false,
      system: EXTRACTION_SYSTEM,
      messages: [{ role: 'user', content: `Recent conversation:\n\n${msgText}` }],
    });

    const text: string = response?.content?.[0]?.text ?? '';
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return 0;

    const extracted = JSON.parse(jsonMatch[0]) as Array<{
      category: string;
      content: string;
      importance: number;
      tags: string[];
    }>;

    if (!Array.isArray(extracted) || extracted.length === 0) return 0;

    const existing = loadAllMemories(cwd);
    const existingContents = existing.map(e => e.content);

    let saved = 0;
    for (const item of extracted) {
      if (!item.content?.trim() || !VALID_CATEGORIES.includes(item.category as MemoryCategory)) continue;

      // Skip near-duplicates
      const isDup = existingContents.some(ec => wordSimilarity(ec, item.content) > 0.7);
      if (isDup) continue;

      const entry: MemoryEntry = {
        id: `mem_${Date.now()}_${randomUUID().slice(0, 8)}`,
        category: item.category as MemoryCategory,
        content: item.content.slice(0, 300),
        importance: Math.max(0.1, Math.min(1.0, item.importance ?? 0.5)),
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 5).map(String) : [],
        createdAt: Date.now(),
        confirmedCount: 0,
      };

      writeMemoryEntry(cwd, entry);
      existingContents.push(entry.content); // prevent intra-batch dups
      saved++;
    }

    return saved;
  } catch {
    return 0;
  }
}
