import { HotonClient } from '../client/index.js';
import type { AnthropicMessage } from '../agent/index.js';

/** System prompt used when asking the model to summarize a conversation. */
const SUMMARIZER_SYSTEM_PROMPT = `You are a helpful AI assistant tasked with summarizing conversations.

When asked to summarize, provide a detailed but concise summary of the conversation.
Focus on information that would be helpful for continuing the conversation, including:
- What was discussed and decided
- What is currently being worked on
- Which files were created or modified (with paths)
- What was accomplished
- What still needs to be done (if mentioned)

Your summary should be comprehensive enough to provide full context but concise enough
to be quickly understood. Format it as clear bullet points under short headings.`;

/**
 * Summarizes a conversation history into a compact text summary.
 * Sends the full message history to the model with the summarizer system prompt.
 *
 * @returns The summary text, or empty string on failure.
 */
export async function summarizeConversation(
  client: HotonClient,
  model: string,
  providerId: string | undefined,
  messages: AnthropicMessage[],
): Promise<string> {
  if (messages.length === 0) return '';

  const streamPath = providerId
    ? `/v1/providers/${providerId}/messages`
    : '/v1/messages';

  // Flatten messages to readable text for the summarizer
  const conversationText = messages
    .map(m => {
      const role = m.role === 'user' ? 'User' : 'Assistant';
      const content = Array.isArray(m.content)
        ? m.content
            .filter((b: any) => b.type === 'text')
            .map((b: any) => b.text ?? '')
            .join('\n')
        : String(m.content);
      return `${role}:\n${content.trim()}`;
    })
    .filter(s => s.length > 0)
    .join('\n\n---\n\n');

  const userPrompt = `Please summarize the following conversation:\n\n${conversationText}`;

  let summary = '';
  try {
    for await (const line of client.postStream(streamPath, {
      model,
      max_tokens: 1024,
      stream: true,
      system: SUMMARIZER_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt }],
    })) {
      if (!line.startsWith('data: ')) continue;
      const dataStr = line.slice(6).trim();
      if (dataStr === '[DONE]') break;
      if (!dataStr) continue;

      let event: any;
      try { event = JSON.parse(dataStr); } catch { continue; }

      // Anthropic SSE
      if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
        summary += event.delta.text ?? '';
      }
      // OpenAI SSE fallback
      if (event.choices?.[0]?.delta?.content) {
        summary += event.choices[0].delta.content;
      }
    }
  } catch {
    return '';
  }

  return summary.trim();
}
