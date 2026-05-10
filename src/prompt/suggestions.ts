import { HotonClient } from '../client/index.js';

export type SuggestionType = 'clarification' | 'nextStep' | 'optimization';
export type SuggestionItem = { type: SuggestionType; text: string };

const CACHE_TTL_MS = 120_000;
const MAX_CACHE_SIZE = 100;

const suggestionCache = new Map<string, { result: string[]; ts: number }>();

function evictStaleCache() {
  const now = Date.now();
  for (const [key, entry] of suggestionCache.entries()) {
    if (now - entry.ts > CACHE_TTL_MS) suggestionCache.delete(key);
  }
}

function cleanupCache() {
  evictStaleCache();
  while (suggestionCache.size > MAX_CACHE_SIZE) {
    const oldest = [...suggestionCache.entries()].sort((a, b) => a[1].ts - b[1].ts)[0];
    suggestionCache.delete(oldest[0]);
  }
}

const GENERIC_PATTERNS = [
  /^(có|không|yes|no)$/i,
  /^tôi\s+nên\s+làm\s+gì\??$/i,
  /^bạn\s+muốn\s+tôi\s+làm\s+gì\??$/i,
  /^(anything else|还有什么|other)$/i,
  /^tôi\s+có\s+thể\s+/i,
  /^bạn\s+muốn\s+tôi\s+/i,
  /^tôi\s+sẵn\s+sàng\s+/i,
  /^có\s+muốn\s+tôi\s+/i,
  /^want\s+me\s+to\s+/i,
  /^i\s+can\s+explain/i,
  /^i\s+can\s+help/i,
  /^i\s+could\s+explain/i,
];

interface SuggestionStats {
  dismissed: number;
  accepted: number;
  byContext: Record<string, { dismissed: number; accepted: number }>;
}

const suggestionStats: SuggestionStats = {
  dismissed: 0,
  accepted: 0,
  byContext: {},
};

export function trackSuggestionDismissed(context: string): void {
  suggestionStats.dismissed++;
  if (!suggestionStats.byContext[context]) {
    suggestionStats.byContext[context] = { dismissed: 0, accepted: 0 };
  }
  suggestionStats.byContext[context].dismissed++;
}

export function trackSuggestionAccepted(context: string): void {
  suggestionStats.accepted++;
  if (!suggestionStats.byContext[context]) {
    suggestionStats.byContext[context] = { dismissed: 0, accepted: 0 };
  }
  suggestionStats.byContext[context].accepted++;
}

export function getSuggestionStats(): SuggestionStats {
  return { ...suggestionStats };
}

function getContextWeights(): Record<string, number> {
  const weights: Record<string, number> = {};
  for (const [ctx, stats] of Object.entries(suggestionStats.byContext)) {
    const total = stats.dismissed + stats.accepted;
    if (total > 0) {
      weights[ctx] = stats.accepted / total;
    }
  }
  return weights;
}

function isActionableSuggestion(text: string): boolean {
  if (text.length < 10) return false;
  for (const pattern of GENERIC_PATTERNS) {
    if (pattern.test(text.trim())) return false;
  }
  return true;
}

async function getCacheKey(userMsg: string, assistantMsg: string): Promise<string> {
  const data = `${userMsg.slice(0, 100)}|${assistantMsg.slice(0, 100)}`;
  const encoder = new TextEncoder();
  const dataBuffer = encoder.encode(data);
  const hashBuffer = await crypto.subtle.digest('SHA-256', dataBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

export function detectContext(msg: string): string {
  if (/test|expect|describe|it\(|spyOn|mock\(|vitest|jest/i.test(msg)) return 'testing';
  if (/refactor|rename|move|extract|restructure/i.test(msg)) return 'refactoring';
  if (/bug|fix|error|crash|exception|panic|AssertionError/i.test(msg)) return 'debugging';
  if (/performance|slow|bottleneck|O\(n\)|optimize|i[ms]prove/i.test(msg)) return 'optimization';
  if (/security|vulnerability|CVE|injection|XSS|SQL/i.test(msg)) return 'security';
  if (/api|REST|GraphQL|endpoint|route|handler/i.test(msg)) return 'api-design';
  if (/database|query|schema|migration|index/i.test(msg)) return 'database';
  if (/config|env|setting|option|flag/i.test(msg)) return 'configuration';
  if (/review|lgtm|approve|nit|comment.*code|feedback/i.test(msg)) return 'code-review';
  if (/commit|branch|merge|rebase|push|pull|git stash|cherry-pick/i.test(msg)) return 'git';
  if (/readme|document|changelog|docs|guide|wiki/i.test(msg)) return 'documentation';
  if (/deploy|release|ci[\/-]cd|pipeline|staging|production|rollback/i.test(msg)) return 'devops';
  return 'general';
}

const CONTEXT_EXAMPLES: Record<string, string> = {
  'testing': `Context-specific examples:
- Next Step: [{"type":"nextStep","text":"Tôi nên viết thêm edge case tests cho hàm này không?"}]
- Clarification: [{"type":"clarification","text":"Bạn muốn test cho happy path hay cả error cases?"}]
- Next Step: [{"type":"nextStep","text":"Có cần thêm mock cho external dependencies không?"}]`,

  'debugging': `Context-specific examples:
- Next Step: [{"type":"nextStep","text":"Tôi nên thêm console.log để trace giá trị biến không?"}]
- Clarification: [{"type":"clarification","text":"Bug này xảy ra ở production hay chỉ local?"}]
- Next Step: [{"type":"nextStep","text":"Có nên tôi kiểm tra log files để tìm thêm clues không?"}]`,

  'refactoring': `Context-specific examples:
- Optimization: [{"type":"optimization","text":"Bạn có muốn extract function này ra để reuse không?"}]
- Next Step: [{"type":"nextStep","text":"Tôi nên viết lại unit tests sau khi refactor không?"}]
- Optimization: [{"type":"optimization","text":"Nên đặt lại tên biến/function cho rõ ràng hơn không?"}]`,

  'security': `Context-specific examples:
- Clarification: [{"type":"clarification","text":"Bạn đã kiểm tra input sanitization chưa?"}]
- Next Step: [{"type":"nextStep","text":"Có cần thêm rate limiting cho API endpoint này không?"}]
- Optimization: [{"type":"optimization","text":"Nên thêm security headers cho response không?"}]`,

  'api-design': `Context-specific examples:
- Clarification: [{"type":"clarification","text":"API này cần hỗ trợ versioning không?"}]
- Next Step: [{"type":"nextStep","text":"Có nên viết OpenAPI spec cho endpoint này luôn không?"}]
- Optimization: [{"type":"optimization","text":"Nên dùng REST hay GraphQL cho use case này?"}]`,

  'code-review': `Context-specific examples:
- Next Step: [{"type":"nextStep","text":"Tôi nên thêm inline comments giải thích logic phức tạp không?"}]
- Clarification: [{"type":"clarification","text":"Có business logic nào cần docstring không?"}]
- Optimization: [{"type":"optimization","text":"Nên tách các functions dài thành smaller units không?"}]`,

  'git': `Context-specific examples:
- Next Step: [{"type":"nextStep","text":"Tôi nên tạo commit message chi tiết hơn không?"}]
- Clarification: [{"type":"clarification","text":"Có cần squash các commits trước khi merge không?"}]
- Next Step: [{"type":"nextStep","text":"Nên chạy tests trước khi push không?"}]`,

  'devops': `Context-specific examples:
- Clarification: [{"type":"clarification","text":"CI/CD pipeline hiện tại chạy ở môi trường nào?"}]
- Next Step: [{"type":"nextStep","text":"Có nên thêm automated tests vào pipeline không?"}]
- Optimization: [{"type":"optimization","text":"Nên cache dependencies để tăng build speed không?"}]`,

  'general': `Context-specific examples:
- Next Step: [{"type":"nextStep","text":"Bạn có muốn tôi optimize đoạn code này không?"}]
- Clarification: [{"type":"clarification","text":"Code này áp dụng cho production hay chỉ demo?"}]
- Optimization: [{"type":"optimization","text":"Có cần thêm error handling cho edge cases không?"}]`
};

const SUGGESTIONS_PROMPT = (
  userSnippet: string,
  assistantSnippet: string,
  context: string,
) => {
  const contextExamples = CONTEXT_EXAMPLES[context] || CONTEXT_EXAMPLES['general'];
  const contextWeights = getContextWeights();
  const contextWeightHint = contextWeights[context] !== undefined
    ? `User acceptance rate for ${context}: ${Math.round(contextWeights[context] * 100)}%. Adjust suggestion style accordingly.`
    : '';

  return `You are a senior software engineer and a proactive mentor.
Your goal is to provide 1-3 high-value follow-up suggestions that help the user progress faster or improve their code.

## Context detected: ${context}
Tailor suggestions to this context when applicable.

${contextExamples}

${contextWeightHint}

## Suggestion Categories (Priority Order):
1. **Clarification (Crucial)**: If the request is vague, missing critical details (framework, scope), or based on assumptions.
2. **Proactive Next Steps (High Value)**: If the request is clear, suggest the logical next action.
3. **Optimization & Best Practices (Refinement)**: Suggest improvements to the current solution.

## When NOT to suggest (return []):
- The conversation has reached a natural conclusion.
- The user is in the middle of a multi-step instruction sequence.
- The suggestions would be generic filler (e.g., "Anything else?").
- The suggestion is already covered by the assistant's last response.
- **AVOID**: AI offering to explain/offer something (e.g., "Tôi có thể giải thích...", "Tôi có thể giúp bạn...").
- **AVOID**: Vague or generic suggestions not tied to the current code/task.
- **AVOID**: Suggestions that are questions from AI asking what user wants to do (the AI should suggest, not ask).

## Conversation:
User: ${userSnippet}
Assistant: ${assistantSnippet}

## Rules:
- Max 3 suggestions.
- Short, actionable, and professional (under 15 words).
- Use the same language as the user.
- Good suggestions: specific action items ("Viết thêm test cho function này", "Kiểm tra edge cases").
- Bad suggestions: AI offering ("Tôi có thể giải thích...", "Bạn muốn tôi làm gì tiếp?").
- Return ONLY a valid JSON array of objects with "type" and "text" fields.
- type must be one of: "clarification" | "nextStep" | "optimization"
- Order by priority: clarification first, then nextStep, then optimization.

Reply:`;
};

function normalizeSuggestionText(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`(.*?)`/g, '$1')
    .slice(0, 150)
    .trim();
}

function isSuggestionItem(item: unknown): item is SuggestionItem {
  if (typeof item !== 'object' || item === null) return false;
  const obj = item as Record<string, unknown>;
  return (
    (obj['type'] === 'clarification' ||
      obj['type'] === 'nextStep' ||
      obj['type'] === 'optimization') &&
    typeof obj['text'] === 'string'
  );
}

function uniqueNonEmptyItems(items: SuggestionItem[]): SuggestionItem[] {
  const seen = new Set<string>();
  const result: SuggestionItem[] = [];

  for (const item of items) {
    const normalized = normalizeSuggestionText(item.text);
    if (!normalized) continue;
    if (!isActionableSuggestion(normalized)) continue;
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    result.push({ type: item.type, text: normalized });
    if (result.length >= 3) break;
  }

  return result;
}

function prioritize(items: SuggestionItem[]): SuggestionItem[] {
  const order: Record<SuggestionType, number> = {
    clarification: 0,
    nextStep: 1,
    optimization: 2,
  };
  return [...items].sort((a, b) => order[a.type] - order[b.type]);
}

function itemsToStrings(items: SuggestionItem[]): string[] {
  return prioritize(items).map(i => i.text);
}

/**
 * Generate 0-3 proactive suggestions based on the last exchange.
 * Produces clarifications, next steps, or optimization ideas.
 * Returns [] when the conversation is naturally concluded.
 */
export async function generateSuggestions(
  client: HotonClient,
  model: string,
  providerId: string | undefined,
  lastUserMessage: string,
  lastAssistantText: string,
  signal?: AbortSignal,
): Promise<string[]> {
  if (signal?.aborted) return [];

  const streamPath = providerId
    ? `/v1/providers/${providerId}/messages`
    : '/v1/messages';

  const context = detectContext(lastUserMessage);
  const prompt = SUGGESTIONS_PROMPT(
    lastUserMessage.slice(0, 400),
    lastAssistantText.slice(0, 600),
    context,
  );

  const cacheKey = await getCacheKey(lastUserMessage, lastAssistantText);
  const cached = suggestionCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.result;
  }

  let text = '';
  try {
    for await (const line of client.postStream(streamPath, {
      model,
      max_tokens: 300,
      stream: true,
      messages: [{ role: 'user', content: prompt }],
    })) {
      if (signal?.aborted) return [];
      if (!line.startsWith('data: ')) continue;
      const dataStr = line.slice(6).trim();
      if (dataStr === '[DONE]') break;
      if (!dataStr) continue;

      let event: any;
      try { event = JSON.parse(dataStr); } catch { continue; }

      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
        text += event.delta.text ?? '';
      } else if (event.choices?.[0]?.delta?.content) {
        text += event.choices[0].delta.content;
      }
    }
  } catch (err) {
    console.error('[suggestions] streaming error:', err);
    return [];
  }

  if (signal?.aborted) return [];

  try {
    const match = text.match(/\[[\s\S]*?\]/);
    if (!match) return [];
    const arr = JSON.parse(match[0]) as unknown[];
    const items: SuggestionItem[] = [];
    for (const raw of arr) {
      if (isSuggestionItem(raw)) {
        items.push({ type: raw.type, text: raw.text });
      }
    }
    const deduplicated = uniqueNonEmptyItems(items);
    const result = itemsToStrings(deduplicated);
    suggestionCache.set(cacheKey, { result, ts: Date.now() });
    cleanupCache(); // evict old entries after new one is stored
    return result;
  } catch {
    return [];
  }
}
