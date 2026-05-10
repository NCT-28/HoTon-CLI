# HoTon-CLI Deep Analysis Report

Generated: 2026-04-24
Branch: `feature/cli-improve`

---

## Table of Contents

1. [Input Flow](#1-input-flow)
2. [Submit to Agent](#2-submit-to-agent)
3. [Agent Loop](#3-agent-loop)
4. [Client](#4-client)
5. [TUI Rendering](#5-tui-rendering)
6. [Tools](#6-tools)
7. [Database](#7-database)
8. [Providers/Server](#8-providersserver)
9. [Critical Issues](#9-critical-issues)
10. [Architecture Issues](#10-architecture-issues)
11. [PI-CLI Comparative Analysis](#11-pi-cli-comparative-analysis)

---

## 1. Input Flow

### 1.1 Keypress Capture — `KeypressContext.tsx`

**File**: `src/tui/contexts/KeypressContext.tsx`

The keypress system is a **generator-based middleware chain** (lines 296–390):

- **Backslash+Enter → Newline**: `bufferBackslashEnter` (line 296) buffers `\` and looks ahead for Enter within `BACKSLASH_ENTER_TIMEOUT = 5ms`. If Enter arrives, emits `shift+enter`. **This is extremely fragile** — a slow typist will get literal backslashes inserted.

- **Paste buffering**: `bufferPaste` (line 341) waits for `paste-start`/`paste-end` sequences. Only works if terminal sends bracketed paste mode sequences (CSI 200~ / CSI 201~).

- **Generator not cleaned up**: `bufferBackslashEnter` and `bufferPaste` generators are initialized with `generator.next()` but **never explicitly returned or cleaned up** if the component unmounts.

- **ESC sequence parsing**: `ESC_TIMEOUT = 50ms` means incomplete escape sequences flush after 50ms — standard practice but slow escape sequences from terminal multiplexers could be misinterpreted.

### 1.2 InputBox Text Handling — `InputBox.tsx`

**File**: `src/tui/InputBox.tsx`

**Slash command detection** (line 112):
```typescript
const slashMatch = textBeforeCursor.match(/(^|[\s])(\/[\w-]*)$/);
```
Requires `[\w-]` after `/`, so `/help!` won't match the command prefix.

**@ mention detection** (line 102):
```typescript
const atMatch = textBeforeCursor.match(/(^|[\s])@([\w./\-]*)$/);
```
Files with spaces, unicode, or special characters like `@#$%` won't be detected.

**`cursor` state vs `value` state**: `handleValueChange` on line 83 sets cursor to `v.length` on every change. Pressing any printable character moves cursor to end — no true middle-of-string editing.

**Ctrl+K / Ctrl+U behavior** (lines 268–276): **Backwards from conventional readline** — Ctrl+K kills AFTER cursor (forward kill), Ctrl+U kills BEFORE cursor (backward kill). Conventional: Ctrl+K = kill-forward, Ctrl+U = kill-line.

### 1.3 Skills

**File**: `src/skills/index.ts`

**No live reload**: Once `listSkills` is called and cached for a `cwd`, it never refreshes unless `clearCache()` is called. New skills created while HoTon is running won't appear.

---

## 2. Submit to Agent

### 2.1 handleSubmit in App.tsx

**File**: `src/tui/App.tsx`

**Message flow** (lines 754–759): User message is added to DB BEFORE the agent runs. If the agent fails, the user message is already persisted — this is correct.

**Translation** (lines 747–749): Non-ASCII input is translated to English before sending to agent, but original shown to user. Could cause confusion for Vietnamese input.

**@filename expansion** (lines 741–744): Files >100KB are NOT embedded (line 484). User is notified instead.

**Critical bug at line 747**: `needsTranslation` check uses `expandedInput` after `@file` embedding, so large file content could be sent to translation API unnecessarily.

### 2.2 Messages State vs DB State

**Line 268–269**: UI state `messages` is React state. DB is separate SQLite. They are NOT kept in sync automatically.

**BUG — `/summarize` clears messages in state but uses separate DB path** (lines 566–586): After `clearMessages`, it calls `setMessages([])` but doesn't restore UI messages from DB.

### 2.3 Streaming Architecture

**Token buffer** (lines 168–172): Three refs track streaming state:
- `tokenBufRef` — raw incoming tokens between flushes
- `flushTimerRef` — interval handle for 150ms flush timer
- `liveContentRef` — accumulated assistant content between splits

**BUG — `flushTimerRef` never cleaned up on some exit paths**: No `useEffect` cleanup that clears the interval on component unmount during streaming. Potential memory leak.

**Duplicate token guard** (lines 862–866): Checks if incoming `event.text` already ends the buffer. Catches duplicate tokens models may send.

**Auto-split** (lines 193–211): When live content exceeds `LIVE_SPLIT_THRESHOLD_LINES = 30` lines, splits at `findLastSafeSplitPoint`. Creates many small `assistant` messages in state — performance issue with long conversations.

### 2.4 Speculation Fast-Path

**Lines 784–830**: If speculation completed for the same suggestion, it replays messages.

**BUG — Replayed messages NOT saved to DB** (line 793–817): Assistant messages from speculation appear in UI but not in DB. After restart, these messages are lost. `/summarize` would not include them.

---

## 3. Agent Loop (`src/agent/index.ts`)

### 3.1 Streaming Response Parsing

**Lines 114–206**: `postStream` iterator yields lines starting with `data: `.

**Event types handled**:
- `message_start` — captures input tokens
- `content_block_start` — tracks active block type
- `content_block_delta` — handles `text_delta`, `thinking_delta`, `input_json_delta`
- `content_block_stop` — yields `tool_call` event
- `message_delta` — captures output tokens
- `message_stop` — iteration ends

### 3.2 `extractIncrementalChunk` — Duplicate Detection

**Lines 45–67**: Handles three cases:
1. Exact replay — returns `''`
2. Snapshot starting with accumulated text — returns only new suffix
3. Partial overlap — finds longest overlapping suffix/prefix

**Edge case**: Line 50 `if (accumulated.endsWith(incoming))` — case-sensitive. "Hello" vs "hello" treated as non-duplicate.

**O(n²) overlap search** (line 58): For very long accumulated text and large incoming chunks, this could be slow. No guard for large strings.

### 3.3 Tool Execution Modes

**Lines 279–321**: Tools filtered by `executionMode()`:
- `'parallel'` — BashTool returns this
- `undefined` (sequential) — all other tools

**BUG — All parallel tools share one AbortController** (`parallelController` line 297). When one tool completes or fails, others aren't cancelled. `signal.abort()` is never called unless there's a top-level abort.

### 3.4 Timeout Handling

**Lines 259–267**: Hard 30 second timeout (`timeoutMs = 30000`). **No per-tool timeout override**. If a tool needs longer (e.g., long-running build), it can't be configured. `BashTool` accepts `timeout_ms` in schema but AgentLoop timeout logic ignores it.

### 3.5 History Maintenance

**Line 84**: `const history = [...messages];` — cloned at START of each `run()` call. Each iteration appends tool results (line 356) and assistant blocks (line 220).

**BUG — `maxIter = 50`** (line 85): If conversation hits 50 iterations without completing, yields `error: 'Max iterations reached'` and returns. **Does NOT return accumulated history** — caller loses all intermediate state.

---

## 4. Client (`src/client/index.ts`)

### 4.1 postStream

**Lines 75–113**: Async generator reading SSE lines from server.

**Line 105**: `buffer += decoder.decode(chunk.value, { stream: true });` — decoder is in streaming mode, won't buffer incomplete multi-byte UTF-8 sequences. **Correct**.

**Line 106**: `buffer.split('\n')` — splits on `\n` only, not `\r\n`. SSE lines might be `\r\n`-terminated. `line.trim()` on line 109 handles this, but slightly imprecise.

### 4.2 No Request Timeout

`postStream` has **no request-level timeout**. If server hangs indefinitely, `reader.read()` blocks forever. Compare with `FetchTool` which has 15s timeout.

### 4.3 No Retry Logic

If server closes connection prematurely (line 93: `!res.body`), throws `No response body`. No retry mechanism.

---

## 5. TUI Rendering (`src/tui/`)

### 5.1 liveContentRef — Streaming Token Tracking

**BUG — `flushTimerRef` interval never cleaned up on unmount during streaming**: No cleanup in `useEffect` return. The interval timer holds closures over component state — potential memory leak.

### 5.2 MessageList Rendering

**File**: `src/tui/MessageList.tsx`

**`maxResultLines` per tool** (lines 32–44):
```typescript
case 'view': return 0;  // No body, only ✓ header
case 'bash': return 8;  // 8 lines
case 'grep': return 5;  // 5 lines
```

**BUG — `tool_stream` role has no line truncation** (line 267):
```typescript
<Text ... wrap="wrap">{msg.content.slice(-100)}</Text>
```
Only last 100 chars shown. If tool streams large content, no line limit.

**Line 233**: `truncateLines(msg.content, maxLines)` — splits on `\n`. If a line is very long without newlines, it exceeds terminal width.

### 5.3 Terminal Synchronization (CSI 2026)

**File**: `src/index.ts`, lines 236–245

stdout write wrapped with `CSI ?2026h` (begin) and `CSI ?2026l` (end). Tells iTerm2/meta terminals to defer visual update until render completes.

**BUG — `process.stdout.write` override doesn't handle Buffer** (line 240):
```typescript
(process.stdout as any).write = (chunk: unknown, encoding?: unknown, cb?: unknown) => {
  const sync = beginSyncOutput() + String(chunk) + endSyncOutput();
```
If `chunk` is a `Buffer`, `String(chunk)` produces `"[object Uint8Array]"`, not actual content. **Would corrupt binary output**.

### 5.4 Visible Message Calculation

**`estimateMsgLines`** (App.tsx lines 82–110): Over-estimates line counts intentionally ("better to hide a few extra lines than to let messages spill below the InputBox"). Conservative and correct.

**BUG — `hiddenLines` counts lines, not messages** (line 1034): Banner shows "↑ N lines hidden". Could be very large number.

### 5.5 LoadingIndicator

Rendered when `isRunning && !pendingPermission` (App.tsx line 161).

### 5.6 SuggestionsBar

Line 20–23: Always appends "Other (type your own…)" as last item.

---

## 6. Tools (`src/tools/`)

### 6.1 BashTool — `bash.ts`

**Line 36**: `executionMode(): ToolExecutionMode { return 'parallel'; }`

**Banned patterns** (lines 9–18): Simple regex — **easily bypassed**:
- `rm -rf /` blocked but `rm  -rf  /` (extra spaces) passes
- `rm -rf /*` (glob) not blocked
- `rm -rf " /"` (quotes) not blocked

**Line 90**: Streaming check:
```typescript
if (command.includes('find') || command.includes('grep') || command.includes('cat') || command.length > 200)
```
**False positives**: Any command containing "find" or "grep" as substrings (e.g., "wonderful") triggers streaming mode.

**BUG — Abort handler never removed** (lines 86–87):
```typescript
signal.addEventListener('abort', abortHandler);
```
**Never removed**. Memory leak when tool is called multiple times.

**Line 144**: Uses hardcoded `'bash_stream'` in streaming callback, not actual `toolCallId`.

### 6.2 EditTool — `edit.ts`

**Line 78–80**: Only first occurrence replaced, user warned if multiple. **Correct behavior**.

**BUG — TOCTOU race**: `original` captured at line 54 may be stale. Code re-reads before write (line 74) but uses original content for diff shown in permission. If file modified between permission request and write, diff is from stale content.

### 6.3 WriteTool — `write.ts`

**Line 71**: `const original = originalContent;` — confusing name shadowing.

**Two reads if file exists**: Line 49 for diff, line 74 before write. First used for diff, second for actual write.

### 6.4 ViewTool — `view.ts`

**BUG — `view_range` dead code** (lines 36–38): `view_range` is not in input schema, never passed by agent. Fallback is unreachable.

### 6.5 GrepTool — `grep.ts`

**Line 68**: `maxBuffer: 512 * 1024` — 512KB limit. Reasonable.

**BUG — Shell injection via `include` glob** (line 52):
```typescript
args.push(`-g "${opts.include}"`);
```
If `opts.include` is `*.ts"; rm -rf / #`, resulting command: `rg -g "*.ts"; rm -rf / #" ...`. **Shell injection vulnerability**.

### 6.6 LsTool — `ls.ts`

**Line 33**: Max recursion depth of 10 (hardcoded). No override.

### 6.7 FetchTool — `fetch.ts`

**Lines 37–43**: Proper AbortController-based timeout with `setTimeout` and `controller.abort()`. **Correct**.

### 6.8 AgentTool — `agent.ts`

**Lines 166–186**: Subagent registry filters tools by `config.tools` (allowlist) and `config.disallowedTools` (blocklist). Agent tool always blocked (line 181). **Correct**.

**BUG — Subagent runs headlessly** (lines 120–128): Tool call/result events from subagent are silently consumed. Parent sees only final text output. Subagent edits don't appear in conversation history in DB, not tracked in `file_changes`.

### 6.9 RoleRouterTool — `roles/tool.ts`

**Lazy router initialization** (lines 37–52): `RoleRouter` created lazily on first `execute`. Fine.

---

## 7. Database (`src/db.ts`)

### 7.1 Session Storage

**Line 111–113**: `listSessions` returns ordered by `updated_at DESC`. **Correct**.

### 7.2 Global Singleton DB

**Lines 35–48**: `getDb()` returns global singleton.

**BUG — DB path doesn't update when cwd changes**: If `cwd` changes but `.hoton` directory already existed, check `fs.existsSync(path.join(process.cwd(), '.hoton'))` returns true and uses local DB. But `_db` already set at startup. No issue for singleton, but confusing.

### 7.3 Token Tracking

**Lines 124–128**: Incremental accumulation:
```sql
UPDATE sessions SET prompt_tokens = prompt_tokens + ?, completion_tokens = completion_tokens + ?
```
**Correct** (avoids read-modify-write race).

---

## 8. Providers/Server (`HoTon-LMR/lmr/src/providers.rs`)

### 8.1 Provider Routing

**Lines 1228–1283**: Two routing modes:
1. `provider_type/model` format — explicit provider prefix lookup
2. Model-name match — look for provider where `default_model = raw_model OR raw_model IN models[]`

**Line 1259**: SQL uses `ANY(models)` for array containment. **Postgres-specific**.

### 8.2 OpenAI → Anthropic SSE Conversion

**Lines 1654–1915**: `openai_sse_to_anthropic_sse` core conversion.

**No size limit on argument accumulator** (lines 1789–1858): If model emits millions of tokens of tool arguments, **could exhaust memory**.

**Rough output token estimation** (line 1783): `state.rough_output_tokens += 1` for every text delta AND argument fragment. Heuristic, could be very different from actual usage.

### 8.3 AI.FPT SSE Unwrapping

**Lines 881–897**: AI.FPT wraps SSE in `{"code":200,"data":{inner}}` envelope. **Provider-specific hack** — if AI.FPT changes format, silently breaks.

### 8.4 Usage Tracking

**Lines 1163–1177**: Usage oneshot fired on `stream_done`. **Correct for aifpt which sends usage late**.

---

## 9. Critical Issues

### 9.1 HIGH Severity

| # | Issue | Location | Description |
|---|-------|----------|-------------|
| 1 | **speculationReplay messages NOT saved to DB** | `App.tsx:793-817` | Assistant messages from speculation appear in UI but not persisted. Lost after restart. |
| 2 | **BashTool abort handler never removed** | `bash.ts:86-87` | Memory leak — `signal.addEventListener('abort', abortHandler)` added but never removed. |
| 3 | **Buffer.write override doesn't handle Buffer type** | `index.ts:240` | `String(chunk)` on Buffer produces `"[object Uint8Array]"`, corrupts binary output. |
| 4 | **GrepTool shell injection via `include` glob** | `grep.ts:52` | Unescaped `include` pattern in command string allows shell injection. |
| 5 | **ToolContext.signal unused in most tools** | `view.ts, ls.ts, glob.ts, grep.ts, write.ts, edit.ts` | `signal` (AbortSignal) passed but never used — Ctrl+C can't abort most tools mid-execution. |

### 9.2 MEDIUM Severity

| # | Issue | Location | Description |
|---|-------|----------|-------------|
| 6 | **flushTimerRef interval leak on early exit** | `App.tsx:178-256` | Interval timer not cleared on component unmount during streaming. |
| 7 | **suggestionCache grows unbounded** | `suggestions.ts:8` | Map grows indefinitely, no periodic purge. |
| 8 | **Subagent tool executions not tracked in DB** | `agent.ts:120-128` | Subagent edits don't appear in conversation history or `file_changes`. |
| 9 | **Backslash+Enter 5ms timeout too short** | `KeypressContext.tsx:296` | Slow typists get literal backslashes inserted. |
| 10 | **Output token count approximation for non-streaming** | `providers.rs:783` | `str_to_token` count vs actual model tokenization could be significantly wrong. |
| 11 | **AbortController never aborted after parallel execution** | `agent/index.ts:296-314` | `parallelController` created but never `.abort()` called after use. |
| 12 | **Client reader leak on stream error** | `client/index.ts:95` | `reader` created via `getReader()` abandoned on throw without `reader.cancel()`. |

### 9.3 LOW Severity

| # | Issue | Location | Description |
|---|-------|----------|-------------|
| 13 | **Ctrl+K/Ctrl+U backwards from readline convention** | `InputBox.tsx:268-276` | Ctrl+K kills after cursor (forward), should kill forward. |
| 14 | **`view_range` dead code path** | `view.ts:37` | `view_range` never passed, fallback unreachable. |
| 15 | **`original` variable name shadowing** | `write.ts:71` | Confusing variable name, not an actual bug. |
| 16 | **`suggestionsBarActive` global mutable state** | `suggestionsState.ts` | Module-level boolean instead of React state. |
| 17 | **BashTool BANNED_PATTERNS bypass** | `bash.ts:9-18` | Exact string match, easily bypassed with quotes/spaces/variants. |
| 18 | **view_range overrides start_line** | `view.ts:23,36-38` | If both `view_range` and `start_line` provided, `view_range` takes precedence silently. |
| 19 | **permission/index.ts timeout race** | `permission/index.ts:28-47` | Race exists but guard conditions prevent actual issues. |
| 20 | **No schema validation** | `agent/index.ts:247` | TypeBox validation explicitly skipped with "skip for now" comment. |
| 21 | **History grows unbounded** | `agent/index.ts` | No automatic compaction — long sessions exceed context limits. |
| 22 | **Non-TTY code duplication** | `index.ts:147-212` | TTY and non-TTY paths duplicate entire tool initialization. |

---

## 10. Architecture Issues

### 10.1 Race Conditions

1. **`speculationRef.current` mutation** (`App.tsx:787-830`): State object mutated in-place. Should be safe in practice due to equality check on line 788.

2. **`flushTimerRef` interval vs state updates** (`App.tsx:183-217`): Window where interval fires with stale data after `stopStreamFlush` cleared `liveContentRef`.

3. **Permission service pending map** (`permission/index.ts:28-47`): UUID collision could overwrite callbacks. Astronomically unlikely but technically possible.

4. **BashTool streaming abort race** (`bash.ts:121-126`): Sync check `if (aborted.value)` passes, then async abort fires before `spawn()` completes.

### 10.2 Memory Leaks

1. **BashTool abort handler** (`bash.ts:86-87`): Handler accumulates on repeated calls.
2. **flushTimerRef interval** (`App.tsx`): Not cleared on unmount during streaming.
3. **suggestionCache** (`suggestions.ts:8`): No max size, no periodic purge.
4. **AgentLoop iterator** (`agent/index.ts`): Holds references until GC'd.
5. **parallelController** (`agent/index.ts:296`): AbortController created but not explicitly cleaned up.

### 10.3 Missing Error Handling

1. **`extractIncrementalChunk` O(n²) worst case** — No guard for very large strings.
2. **`handleSubmit` error recovery** (`App.tsx:966-975`): On error, live content NOT moved to messages — lost.
3. **No React error boundary**: Component throw crashes entire TUI.
4. **Suggestion generation error** (`App.tsx:926-950`): `.catch(() => {})` silently swallows errors.
5. **Memory extraction error** (`App.tsx:959-960`): Same silent swallow.

### 10.4 State Management Issues

1. **`messagesRef` sync window** (`App.tsx:269,333`): `messagesRef.current` and `messages` state briefly out of sync after render.

2. **`liveAssistantIdRef` not cleared on tool call** (`App.tsx:237-240`): When streaming resumes after tool call, `liveContentRef.current` NOT cleared. Intentional but subtle.

3. **`suggestionsState.ts` singleton** (`suggestionsState.ts`): Module-level mutable boolean bypasses React reconciliation.

### 10.5 Potential Flickering Causes

1. **`useLayoutEffect` for footer measurement** (`App.tsx:370`): `setFooterHeight` on every render where deps change — could cause extra renders.

2. **`visibleMessages` recomputation** (`App.tsx:1001-1038`): `useMemo` depends on `availableContentHeight` → `footerHeight` → `terminalRows`. Any change triggers full re-sift.

3. **`staticKey` increment on resize** (`App.tsx:278`): Forces full remount of MessageList via `key={staticKey}`. Combined with `clearScreen` call (line 277) — intentional but aggressive.

### 10.6 Missing Best Practices

| Issue | Current State | Best Practice |
|-------|--------------|---------------|
| Shell parameterization | `spawn('bash', ['-c', cmd])` + regex blocklist | Array-based args via `execa` with explicit escaping |
| Path canonicalization | `parentDir()` no normalization | `path.resolve()` before scope check |
| History compaction | Manual `/summarize` only | Auto-compact at ~80% context limit |
| Schema validation | Skipped | `TypeCompiler.Compile()` before execution |
| Signal handling | Partial | Add `SIGHUP` + `beforeExit` handlers |
| Non-TTY code | Duplicated | Extract shared setup function |

---

## 11. PI-CLI Comparative Analysis

### 11.1 Overview

PI-CLI is organized into two packages:
- **`coding-agent/`**: Agent logic, CLI, session management, tools, extensions
- **`tui/`**: Standalone terminal UI rendering library (1243 lines for core tui.ts)

### 11.2 Architecture Comparison

| Aspect | HoTon-CLI | PI-CLI |
|--------|-----------|--------|
| **Session Storage** | SQLite per project via `better-sqlite3` | Append-only JSONL tree with parent/child linking |
| **TUI Rendering** | Full remount on resize (`staticKey`), React-based | Differential rendering engine with overlay system |
| **Input Handling** | KeypressContext generator-based chain | `stdin-buffer.ts` + `keys.ts` with Kitty protocol |
| **Tool Interface** | `ToolContext` with `executionMode()` | `ToolDefinition` with `renderCall`/`renderResult` |
| **Extension System** | Basic `roles/` router | Full lifecycle events + tool interception via `ExtensionRunner` |
| **Compaction** | Manual `/summarize` only | Automatic context compaction with extension API |
| **Settings** | `settings.local.json` per project | Global + project with `proper-lockfile` |
| **Bash Streaming** | 150ms flush, 32KB max, hardcoded heuristic | Rolling buffer + temp file fallback |
| **Model Management** | Single model | `cycleModel()`, scoped models with `ThinkingLevel` |

### 11.3 PI-CLI Strengths for HoTon-CLI to Emulate

#### 1. StdinBuffer for Escape Sequences (`tui/src/stdin-buffer.ts`)
- Properly buffers partial CSI, OSC, DCS, APC, SS3 sequences across chunks
- 10ms timeout flush for incomplete sequences
- Bracketed paste detection
- **HoTon-CLI gap**: KeypressContext uses 50ms timeout but doesn't handle partial sequence buffering across chunks

#### 2. Session Tree Architecture (`session-manager.ts`)
- Append-only JSONL with parent/child linking
- Non-destructive branching via `branch()`, `forkFrom()`
- Tree traversal for context reconstruction
- **HoTon-CLI gap**: Flat SQLite messages, no branching, no history tree

#### 3. Differential TUI Rendering (`tui.ts`)
- Component `render(width)` returns content, `handleInput(data)` processes keys
- `CURSOR_MARKER` zero-width escape for IME positioning
- Overlay system with anchor-based positioning
- **HoTon-CLI gap**: Full React re-render approach, no differential updates

#### 4. Extension System (`extensions/runner.ts`)
- Lifecycle events: `agent_start`, `agent_end`, `turn_start`, `turn_end`, `tool_call`, `tool_result`
- Tool interception before execution
- Input transformation hook
- **HoTon-CLI gap**: Basic RoleRouter, no extension API

#### 5. Settings with Locking (`settings-manager.ts`)
- Global + project-level with deep merge
- `proper-lockfile` for concurrent access
- Write queue for batching disk writes
- **HoTon-CLI gap**: No locking, no global settings, simple JSON merge

#### 6. Compaction System (`compaction/`)
- Automatic context window management
- Extension-provided compaction content
- Tree navigation with summarization
- **HoTon-CLI gap**: No auto-compaction, manual `/summarize` only

#### 7. Bash Tool Improvements (`tools/bash.ts`)
- `BashOperations` interface for pluggable execution (local, SSH, container)
- `killProcessTree()` for timeout cleanup
- Exit code checking (`exitCode !== 0 && exitCode !== null`)
- Last line partial byte limit handling
- **HoTon-CLI gap**: Hardcoded `spawn`, no process tree kill, simple timeout

### 11.4 PI-CLI Bugs/Warnings (for reference)

1. **Settings File Lock Retry** (`settings-manager.ts:157-175`): Synchronous busy-wait with sleep when lock held — could CPU spin on contention
2. **Error Swallowing** (`settings-manager.ts:420-423`): Errors recorded but only drained via `drainErrors()` — silent loss if caller never drains
3. **Bash Output Buffering** (`bash.ts:306-328`): Rolling buffer grows linearly with output (capped at `DEFAULT_MAX_BYTES * 2`)
4. **Session Entry Index** (`session-manager.ts:754-772`): `byId` Map grows with all entries
5. **Settings File Writes Race** (`settings-manager.ts:436-445`): Write queue with synchronous `withLock` — potential deadlock

### 11.5 Recommendations from PI-CLI

```
IMMEDIATE:
1. Add stdin-buffer-style partial sequence buffering to KeypressContext
2. Implement AbortController.signal propagation to all tools (not just BashTool)

SHORT-TERM:
3. Add path.resolve() normalization to PermissionService.parentDir()
4. Replace BANNED_PATTERNS with array-based parameterization
5. Implement auto-compaction when history approaches context limit

MEDIUM-TERM:
6. Consider JSONL tree-based session storage for branching support
7. Add extension API with lifecycle events
8. Move settings to global+project model with file locking
9. Implement differential TUI rendering for resize optimization

LONG-TERM:
10. Add BashOperations interface for pluggable execution (local/SSH/container)
11. Consider kitty keyboard protocol support in keys.ts
```

---

## Priority Fix Order

1. **FIX NOW** (HIGH):
   - `bash.ts:86-87` — Remove abort handler on cleanup
   - `index.ts:240` — Handle Buffer type in write override
   - `App.tsx:793-817` — Save speculation replay messages to DB
   - `grep.ts:52` — Escape `include` glob pattern
   - Add signal propagation to all tools (not just BashTool/FetchTool)

2. **FIX SOON** (MEDIUM):
   - `App.tsx` — Add flushTimerRef cleanup on unmount
   - `KeypressContext.tsx:296` — Increase backslash+enter timeout
   - `agent/index.ts:247` — Restore TypeBox schema validation
   - `suggestions.ts:8` — Add cache max size / periodic purge
   - `agent/index.ts:296-314` — Abort parallelController after use
   - `client/index.ts:95` — Cancel reader on stream error
   - `permission/index.ts` — Normalize paths before parentDir check

3. **FIX LATER** (LOW):
   - `InputBox.tsx:268-276` — Swap Ctrl+K/Ctrl+U behavior
   - `view.ts:37` — Remove dead `view_range` code
   - `suggestionsState.ts` — Convert singleton to React context
   - `index.ts:147-212` — Extract shared non-TTY setup
   - Implement auto-compaction (inspired by PI-CLI)
   - Consider tree-based session storage (inspired by PI-CLI)

---

*Analysis completed by Claude Code*
*PI-CLI comparison added: 2026-04-24*
