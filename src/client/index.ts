import { Config } from '../config.js';

export class HotonClient {
  baseUrl: string;
  apiKey?: string;
  sessionToken?: string;

  constructor(baseUrl: string, apiKeyOrConfig?: string | Config, sessionToken?: string) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    
    // Handle flexible constructor: 
    // - (baseUrl, apiKey)
    // - (baseUrl, apiKey, sessionToken)
    // - (baseUrl, config) where config has api_key and/or session_token
    if (typeof apiKeyOrConfig === 'string') {
      this.apiKey = apiKeyOrConfig;
      this.sessionToken = sessionToken;
    } else if (apiKeyOrConfig && typeof apiKeyOrConfig === 'object') {
      this.sessionToken = (apiKeyOrConfig as Config).session_token;
      this.apiKey = (apiKeyOrConfig as Config).api_key;
    }
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    // Prefer session token over API key
    if (this.sessionToken) {
      h['Authorization'] = `Bearer ${this.sessionToken}`;
    } else if (this.apiKey) {
      h['Authorization'] = `Bearer ${this.apiKey}`;
    }
    return h;
  }

  requireAuth(): void {
    if (!this.sessionToken && !this.apiKey) {
      throw new Error('Not authenticated. Run: hoton auth login or hoton auth set-key <key>');
    }
  }

  async get(path: string): Promise<any> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, { headers: this.headers() });
    } catch (e: any) {
      const cause = (e.cause as any)?.message ?? (e.cause as any)?.code ?? '';
      throw new Error(`Cannot connect to server at ${this.baseUrl}${cause ? ` (${cause})` : ''}. Is the LMR server running?`);
    }
    if (!res.ok) throw new Error(`GET ${path} failed: ${res.status} ${await res.text()}`);
    return res.json();
  }

  async post(path: string, body: any): Promise<any> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
      });
    } catch (e: any) {
      const cause = (e.cause as any)?.message ?? (e.cause as any)?.code ?? '';
      throw new Error(`Cannot connect to server at ${this.baseUrl}${cause ? ` (${cause})` : ''}. Is the LMR server running?`);
    }
    if (!res.ok) throw new Error(`POST ${path} failed: ${res.status} ${await res.text()}`);
    return res.json();
  }

  async delete(path: string): Promise<any> {
    const res = await fetch(`${this.baseUrl}${path}`, { method: 'DELETE', headers: this.headers() });
    if (!res.ok) throw new Error(`DELETE ${path} failed: ${res.status} ${await res.text()}`);
    return res.json();
  }

  async *postStream(path: string, body: any): AsyncGenerator<string> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: { ...this.headers(), Accept: 'text/event-stream' },
        body: JSON.stringify(body),
      });
    } catch (e: any) {
      // Network-level failure (server down, ECONNREFUSED, etc.)
      const cause = (e.cause as any)?.message ?? (e.cause as any)?.code ?? '';
      const detail = cause ? ` (${cause})` : '';
      throw new Error(`Cannot connect to server at ${this.baseUrl}${detail}. Is the LMR server running?`);
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`POST ${path} failed: ${res.status} ${body}`);
    }
    if (!res.body) throw new Error('No response body');
    const decoder = new TextDecoder();
    const reader = (res.body as any).getReader();
    let buffer = '';
    try {
      while (true) {
        let chunk: { done: boolean; value?: Uint8Array };
        try {
          chunk = await reader.read();
        } catch (e: any) {
          await reader.cancel();
          throw new Error(`Stream interrupted: ${e.message}`);
        }
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (line.trim()) yield line;
        }
      }
      if (buffer.trim()) yield buffer;
    } finally {
      reader.cancel().catch(() => {});
    }
  }
}
