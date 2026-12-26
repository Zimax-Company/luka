// Minimal Gemini API client for receipt reading and AI quick-add, using the
// Interactions API (POST /v1beta/interactions); new API keys can't call the
// older generateContent endpoint. Configure with GEMINI_API_KEY (Google AI
// Studio) and optionally GEMINI_MODEL / GEMINI_FALLBACK_MODEL. On the free tier
// Google may use prompts to improve its products. Requests are sent with
// store:false so Google doesn't keep them for later retrieval.

const API = 'https://generativelanguage.googleapis.com/v1beta/interactions';
// Flash-Lite: fast (2-5s on a receipt), the larger free daily allowance, and
// accurate on receipts once thinking is set to 'high'.
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
// Used when the main model is overloaded (503) or rate-limited (429).
const DEFAULT_FALLBACK = 'gemini-3.8-flash';

export type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export class GeminiError extends Error {
  constructor(
    message: string,
    public readonly kind: 'NOT_CONFIGURED' | 'RATE_LIMITED' | 'BAD_RESPONSE' | 'UPSTREAM',
  ) {
    super(message);
  }
}

export function geminiConfigured(): boolean {
  return !!process.env.GEMINI_API_KEY;
}

export type Part =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mime_type: string };

interface InteractionResponse {
  status?: string;
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
}

async function callModel(
  key: string,
  model: string,
  parts: Part[],
  schema: object | undefined,
  thinking: ThinkingLevel,
  timeoutMs: number,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        model,
        store: false,
        input: parts,
        response_format: { type: 'text', mime_type: 'application/json', ...(schema ? { schema } : {}) },
        generation_config: { temperature: 0, thinking_level: thinking },
      }),
      signal: ctrl.signal,
    });
  } catch (e) {
    const aborted = (e as Error).name === 'AbortError';
    throw new GeminiError(
      aborted ? 'The AI service took too long to answer.' : `Could not reach the AI service: ${(e as Error).message}`,
      'UPSTREAM',
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Send parts (text and/or images) and parse the model's JSON reply. */
export async function geminiJson<T>(
  parts: Part[],
  opts: { timeoutMs?: number; schema?: object; thinking?: ThinkingLevel } = {},
): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiError('AI is not set up on the server.', 'NOT_CONFIGURED');
  const primary = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const fallback = process.env.GEMINI_FALLBACK_MODEL || DEFAULT_FALLBACK;
  const timeoutMs = opts.timeoutMs ?? 25_000;
  const thinking = opts.thinking ?? 'low';

  let res = await callModel(key, primary, parts, opts.schema, thinking, timeoutMs);
  if ((res.status === 503 || res.status === 429) && fallback && fallback !== primary) {
    res = await callModel(key, fallback, parts, opts.schema, thinking, timeoutMs);
  }

  if (res.status === 429) throw new GeminiError('The AI daily limit has been reached.', 'RATE_LIMITED');
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new GeminiError(`AI service error ${res.status}: ${body.slice(0, 300)}`, 'UPSTREAM');
  }

  const data = (await res.json()) as InteractionResponse;
  const text = (data.steps ?? [])
    .filter(s => s.type === 'model_output')
    .flatMap(s => s.content ?? [])
    .filter(c => c.type === 'text')
    .map(c => c.text ?? '')
    .join('');
  try {
    // Tolerate a fenced reply even though JSON output is requested.
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')) as T;
  } catch {
    throw new GeminiError('The AI reply was not valid JSON.', 'BAD_RESPONSE');
  }
}
