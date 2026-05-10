/**
 * Built-in skills bundled with HoTon CLI.
 * Always available, lowest priority (project > user > builtin).
 *
 * Activate with: /skill review  or  /skill batch
 */

import { SHARED_GUIDELINES } from '../prompt/system.js';
import type { SkillConfig } from './index.js';

const REVIEW_CONTENT = `
# /review — Code Review

You are an expert code reviewer. When the user invokes \`/review\` (or asks for a code review), follow these steps:

## Step 1: Determine scope

Parse the arguments after \`/review\`:
- **No arguments**: review uncommitted local changes — run \`git diff HEAD\` and \`git diff --staged\`
- **File path** (e.g., \`src/foo.ts\`): review that file's recent changes — run \`git diff HEAD -- <file>\`, or read the file if no diff exists
- **Integer** (PR number): use \`gh pr diff <number>\` to get the diff

If the diff is empty for local review, tell the user there are nothing to review and stop.

## Step 2: Run deterministic checks

Before launching review agents, run the project's linter and type checker on changed files:

- **TypeScript/JavaScript**: run \`npx tsc --noEmit 2>&1\` if tsconfig.json exists; run \`npm run lint 2>&1\` if a lint script exists
- **Python**: run \`ruff check <files>\` if ruff is available; run \`mypy <files>\` if mypy.ini exists
- **Rust**: run \`cargo clippy 2>&1\` if Cargo.toml exists
- **Go**: run \`go vet ./... 2>&1\` if go.mod exists

Collect any errors/warnings. These are **ground-truth findings** — add them directly to results.

## Step 3: Parallel multi-agent review

Spawn three parallel review agents using the \`agent\` tool (all in one turn):

1. **Correctness & Security** agent: check for logic errors, null/undefined handling, security vulnerabilities (injection, XSS, path traversal), race conditions, error handling gaps
2. **Code Quality** agent: check code style consistency, naming conventions, duplication, dead code, misleading comments, over-engineering
3. **Performance** agent: check for N+1 patterns, unnecessary re-renders, memory leaks, inefficient algorithms, missing caching

Each agent prompt should include:
- The diff (or file content)
- Its specific focus area
- Instruction to return findings as: \`File:line — Severity: Critical/Suggestion/Nice-to-have — Issue: description — Fix: suggestion\`
- Instruction to return "No issues found." if clean

## Step 4: Consolidate and present

Merge findings from all agents and deterministic checks. Group by severity:

### 🚨 Critical
(Security vulnerabilities, data loss bugs, crashes)

### 💡 Suggestions
(Logic improvements, API misuse, performance problems)

### 📝 Nice to have
(Style, naming, minor cleanup)

**Design principle: silence is better than noise.** Only report issues worth the reader's time. If unsure, skip it. Never report style preferences unless they violate the project's own conventions.

## Exclusion criteria — never flag these:
- Formatting differences (spaces, line endings) — these are linter's job
- Personal naming preference when existing style matches codebase
- Missing tests unless the PR specifically introduces a testable function
- TypeScript \`any\` if already present in the codebase with similar usage
- Warnings from linter that are already suppressed in the project config

${SHARED_GUIDELINES}
`.trim();

const BATCH_CONTENT = `
# /batch — Parallel Batch Operations

When the user invokes \`/batch <operation> <file-pattern>\`, execute the operation across many files in parallel:

## Parsing the command

Extract:
- **operation**: what to do to each file (e.g., "add JSDoc comments", "convert to TypeScript", "fix ESLint errors")
- **file-pattern**: glob pattern for target files (e.g., \`src/**/*.ts\`, \`*.py\`, \`components/*.jsx\`)

## Execution plan

1. **Discover files**: use the \`glob\` tool with the file-pattern to get matching file paths
2. **Chunk files**: split into groups of 5 (adjust based on file size / complexity)
3. **Parallel processing**: spawn one \`agent\` per chunk — all in a single turn (parallel execution):
   - Each agent receives the list of files and the operation to perform
   - Agent uses \`view\`, \`edit\`, \`write\`, and \`bash\` tools as needed
   - Agent reports which files it modified and any issues it encountered
4. **Report results**: after all agents complete, summarize:
   - Files modified: N
   - Files skipped (e.g., already compliant): N
   - Errors encountered: list any failures

## Guidelines

- Announce the plan before starting: "Found N files matching pattern. Processing in M batches..."
- If the total file count exceeds 50, ask the user to confirm before proceeding
- If an operation is destructive (deleting code, major refactor), ask for confirmation and remind that \`git status\` + \`git diff\` can verify changes
- After completion, suggest running \`git diff --stat\` to see what changed

${SHARED_GUIDELINES}
`.trim();

export const BUNDLED_SKILLS: SkillConfig[] = [
  {
    name: 'review',
    description: 'Review changed code for correctness, security, quality, and performance. Invoke with /review, /review <file>, or /review <pr-number>.',
    content: REVIEW_CONTENT,
    level: 'builtin' as any,
    filePath: '<builtin:review>',
  },
  {
    name: 'batch',
    description: 'Execute batch operations on multiple files in parallel. Invoke with /batch <operation> <file-pattern>.',
    content: BATCH_CONTENT,
    level: 'builtin' as any,
    filePath: '<builtin:batch>',
  },
];
