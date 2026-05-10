/**
 * src/prompt — centralised prompt definitions for all HoTon agents.
 *
 * Structure mirrors opencode-cli/internal/llm/prompt/:
 *   system.ts      — main coding-assistant system prompt (≈ coder.go)
 *   summarizer.ts  — conversation summarization prompt (≈ summarizer.go)
 *   suggestions.ts — follow-up question generation prompt (≈ title.go pattern)
 */

export { buildSystemPrompt, modelIsCloud, SHARED_GUIDELINES } from './system.js';
export type { ActiveSkill } from './system.js';
export { summarizeConversation } from './summarizer.js';
export { generateSuggestions, detectContext, trackSuggestionDismissed, trackSuggestionAccepted, getSuggestionStats } from './suggestions.js';
export { buildMemoryBlock, extractMemories, loadAllMemories, forgetMatching, EXTRACT_EVERY_N_TURNS } from '../memory/index.js';
export type { MemoryEntry, MemoryCategory } from '../memory/index.js';
