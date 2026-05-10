import type { HotonClient } from '../client/index.js';

const TRANSLATION_SYSTEM = `You are a professional translator. Translate the following text to English accurately, preserving the original intent, tone, and meaning. Only translate the content, do not add explanations or comments.`;

const TRANSLATION_USER = `Translate to English:\n\n`;

export async function translateToEnglish(
  input: string,
  client: HotonClient,
  model: string,
  providerId?: string,
): Promise<string> {
  if (!input.trim()) return input;

  const streamPath = providerId
    ? `/v1/providers/${providerId}/messages`
    : '/v1/messages';

  try {
    const response = await client.post(streamPath, {
      model,
      max_tokens: 2048,
      stream: false,
      system: TRANSLATION_SYSTEM,
      messages: [{ role: 'user', content: TRANSLATION_USER + input }],
    });

    const text = response.content?.[0]?.text?.trim();
    return text || input;
  } catch (e) {
    console.error('Translation failed:', e);
    return input;
  }
}

export function needsTranslation(text: string): boolean {
  return /[^\x00-\x7F]/.test(text);
}