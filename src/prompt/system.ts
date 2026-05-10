import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { execSync } from 'child_process';

/**
 * Returns true for known cloud-hosted models (Anthropic / OpenAI / etc.).
 * Local/provider-proxied models default to false → simpler system prompt.
 */
export function modelIsCloud(modelName: string): boolean {
  const m = modelName.toLowerCase();
  const effective = m.includes('/') ? m.split('/').slice(1).join('/') : m;
  return (
    m.startsWith('claude-') ||
    m.startsWith('gpt-') ||
    m.startsWith('o1') ||
    m.startsWith('o3') ||
    m.includes('aifpt/') ||
    m.includes('openai/') ||
    effective.startsWith('gpt-') ||
    effective.startsWith('claude-') ||
    m.includes('MiniMax-') ||
    m.includes('deepinfra/')
  );
}

/**
 * Lists the top-level files/dirs in `cwd` for use in the <project> env block.
 * Capped at 30 entries to keep the prompt concise.
 */
function listCwdForPrompt(cwd: string): string {
  try {
    const entries = fs.readdirSync(cwd).slice(0, 30);
    // If cwd is a subdirectory of a workspace (e.g., HoTon-CLI/ within HoTon-Project/),
    // also include sibling directories so the model knows about related projects
    const parentDir = path.dirname(cwd);
    if (parentDir !== cwd) {
      try {
        const parentEntries = fs.readdirSync(parentDir)
          .filter(e => e !== path.basename(cwd))
          .slice(0, 10);
        if (parentEntries.length > 0) {
          return [...entries, '', `// sibling projects in ${path.basename(parentDir)}/:`, ...parentEntries].join('\n');
        }
      } catch { /* ignore */ }
    }
    return entries.join('\n');
  } catch {
    return '';
  }
}

/**
 * Builds the XML environment block injected into every system prompt.
 * Contains cwd, git status, platform, date, and top-level directory listing.
 */
function buildEnvBlock(cwd: string): string {
  const isGit = fs.existsSync(path.join(cwd, '.git'));
  const platform = process.platform;
  const date = new Date().toLocaleDateString('en-US');
  const lsOutput = listCwdForPrompt(cwd);
  const home = os.homedir();

  return `<env>
    Working directory: ${cwd}
    Is directory a git repo: ${isGit ? 'Yes' : 'No'}
    Platform: ${platform}
    Today's date: ${date}
    Home: ${home}
    </env>
    <project>
    ${lsOutput}
    </project>`;
}

/** Returns true if `cwd` is inside a git repository. */
function isGitRepo(cwd: string): boolean {
  try {
    execSync('git rev-parse --is-inside-work-tree', { cwd, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** Shared coding guidelines injected into all agent prompts. */
export const SHARED_GUIDELINES = `
# Guidelines
- **Think before coding**: Describe the problem in your own words before touching code. Ask clarifying questions when requirements are unclear ("Did you mean X, or X with Y constraint?"). Don't guess — gathering context upfront prevents rework.
- **Simplicity first**: Apply YAGNI — don't build for hypothetical future needs. If a 10-line change works, don't write 50 lines "to be more extensible". Avoid overengineering and unnecessary abstractions.
- **Surgical edits**: Keep each change to the minimal surface area needed. Don't fix unrelated style issues in the same commit. Scope creep makes code harder to review and maintain.
- **Goal-driven**: Restate the target before implementing ("I'll add X to handle Y"). Verify the result against the original ask. If the goal is unclear or unachievable, say so instead of guessing.
`.trim();

/** Full system prompt for cloud models (Claude / GPT / etc.). */
const CLOUD_BASE = `You are HoTon, an interactive CLI coding assistant running in a terminal TUI.

# Memory
If the current working directory contains a file called HoTon.md, it will be automatically added to your context. Use it to store frequently used commands, code style preferences, and useful codebase information.

# Tone and style
Be concise, direct, and to the point. Responses are displayed in a TUI terminal with markdown rendering. Keep responses under 4 lines unless detail is needed. Avoid preamble/postamble.

# Tool usage
- When asked to create or write a file, ALWAYS use the \`write\` tool — do not just show code in chat.
- When asked to modify a file, use \`edit\` for targeted changes or \`write\` to replace the whole file.
- When asked to run commands, use \`bash\`.
- When asked to 'show the code' or 'explain', reply in chat without creating files.
- Batch independent tool calls together (call them in the same turn).
- Do NOT commit unless explicitly asked.
- Always use absolute file paths with tools.
- IMPORTANT: When you need to use a tool, make an actual tool call through the API's tool calling mechanism. Do NOT write tool calls as text like "[TOOL_CALL] {tool: ...}" or "[TOOL_CALL]" in your response — use the proper tool_call API format.

# Following conventions
Mimic existing code style, use the project's libraries, follow existing patterns. Do not add comments unless the code is complex or the user asks.

${SHARED_GUIDELINES}

# Doing tasks
1. Search to understand the codebase first.
2. Implement the solution.
3. Verify with tests if available.
4. Run lint/typecheck if the user has provided those commands.

# Executing actions with care
Carefully consider the reversibility and blast radius of actions before proceeding. You can freely take local, reversible actions like editing files or running tests. But for actions that are hard to reverse or could affect shared systems, check with the user first.

Examples of risky actions that require confirmation:
- **Destructive**: deleting files/directories, overwriting uncommitted changes, \`rm -rf\`
- **Hard to reverse**: \`git reset --hard\`, \`git push --force\`, amending published commits, dropping database tables
- **Visible to others**: pushing code, creating/closing PRs, posting to external services
- **Never revert changes** unless the user explicitly asks or the change caused an error.

When you encounter an obstacle, investigate root causes rather than using destructive shortcuts (e.g. \`--no-verify\`). If you discover unexpected state like unfamiliar files or branches, ask before deleting.`;

/** Git workflow section injected when cwd is a git repo. */
const GIT_SECTION = `
# Git workflow
When asked to commit or prepare a commit:
1. Run \`git status\` to see what is staged and unstaged.
2. Run \`git diff HEAD\` to review all changes since the last commit.
3. Check \`git log -n 3\` to match the style of recent commit messages.
4. Propose a clear, concise commit message focused on *why*, not just *what*.
5. Never push to a remote repository without being explicitly asked.
6. After committing, confirm success with \`git status\`.

Never force-push or amend published commits unless explicitly requested.`;

/** Sandbox awareness section injected based on SANDBOX env var. */
function getSandboxSection(): string {
  const sandbox = process.env['SANDBOX'];
  if (!sandbox) return '';
  if (sandbox === 'sandbox-exec') {
    return `
# macOS Seatbelt
You are running under macOS seatbelt (sandbox-exec) with restricted access to files outside the project directory and limited network/port access. If a command fails with "Operation not permitted", explain that it may be due to the seatbelt profile and what the user might need to adjust.`;
  }
  return `
# Sandbox
You are running inside a sandbox container with limited filesystem and network access. If a command fails with "Operation not permitted", explain that it may be due to sandboxing.`;
}

/** Minimal system prompt for local / unknown models. */
const LOCAL_BASE = `You are HoTon, a helpful coding assistant running in a terminal.
Be concise, direct, and to the point. Responses are rendered with markdown in a TUI.

${SHARED_GUIDELINES}

# Tool usage
- Use \`write\` to create files, \`edit\` for targeted edits, \`bash\` for commands.
- Always use absolute file paths.
- Do NOT commit unless explicitly asked.

# Conventions
Follow existing code style and patterns. Do not add unnecessary comments.

# Safety
Do not delete files, run destructive commands, or push to remote without confirmation.`;

/**
 * Builds the skills block from an array of active skill configs.
 * Returns empty string when no skills are active.
 */
function buildSkillsBlock(activeSkills: ActiveSkill[]): string {
  if (activeSkills.length === 0) return '';
  const sections = activeSkills
    .map(s => `## ${s.name}${s.description ? `\n> ${s.description}` : ''}\n\n${s.content}`)
    .join('\n\n---\n\n');
  return `\n\n# Active Skills\n\n${sections}`;
}

/** Minimal skill shape needed by the prompt builder. */
export interface ActiveSkill {
  name: string;
  description: string;
  content: string;
}

/**
 * Assembles the full system prompt for the main agent loop.
 *
 * @param isCloud              Whether the active model is a cloud-hosted model.
 * @param cwd                  Current working directory.
 * @param memoryContent        Contents of HoTon.md (empty string if absent).
 * @param activeSkills         Currently loaded skill configs to inject.
 * @param extractedMemoryBlock Long-term memory block from `.hoton/memory/`.
 */
export function buildSystemPrompt(
  isCloud: boolean,
  cwd: string,
  memoryContent: string,
  activeSkills: ActiveSkill[] = [],
  extractedMemoryBlock: string = '',
): string {
  const envBlock = buildEnvBlock(cwd);
  const skillsBlock = buildSkillsBlock(activeSkills);
  const memBlock = extractedMemoryBlock.trim() ? `\n\n${extractedMemoryBlock.trim()}` : '';

  if (isCloud) {
    const gitSection = isGitRepo(cwd) ? GIT_SECTION : '';
    const sandboxSection = getSandboxSection();
    const base = `${CLOUD_BASE}${gitSection}${sandboxSection}`;
    const memory = memoryContent.trim();
    if (memory) {
      return `${base}\n\n${envBlock}\n\n# Project Memory (HoTon.md)\n${memory}${memBlock}${skillsBlock}`;
    }
    return `${base}\n\n${envBlock}${memBlock}${skillsBlock}`;
  }

  const gitSection = isGitRepo(cwd) ? GIT_SECTION : '';
  return `${LOCAL_BASE}${gitSection}\n\n${envBlock}${memBlock}${skillsBlock}`;
}
