/**
 * One small interface over the LLM providers, so the bot can be switched
 * from Groq to Claude (or back) with LLM_PROVIDER, without touching the bot.
 * Plain fetch keeps the dependency list short and makes retries explicit.
 */

export type ProviderName = "groq" | "anthropic";

export interface ChatRequest {
  system: string;
  user: string;
  maxTokens?: number;
}

export interface ChatResult {
  text: string;
  inputTokens?: number;
  outputTokens?: number;
}

export interface LlmClient {
  provider: ProviderName;
  model: string;
  complete(req: ChatRequest): Promise<ChatResult>;
}

export class LlmError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

const MAX_ATTEMPTS = 6;

/** POST with retries on rate limits (429) and server errors, honouring Retry-After. */
async function postWithRetry(url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      lastError = err; // network error or timeout
      await sleep(backoffMs(attempt));
      continue;
    }
    if (res.ok) return res.json();

    const text = await res.text();
    if (res.status === 429 || res.status >= 500) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 + 250 : backoffMs(attempt);
      lastError = new LlmError(`HTTP ${res.status}: ${text.slice(0, 300)}`, res.status);
      if (process.env.LLM_DEBUG) console.warn(`[llm] ${res.status}, retrying in ${Math.round(wait / 1000)}s`);
      await sleep(wait);
      continue;
    }
    throw new LlmError(`HTTP ${res.status}: ${text.slice(0, 500)}`, res.status);
  }
  throw lastError instanceof Error ? lastError : new LlmError("LLM request failed");
}

function backoffMs(attempt: number) {
  return Math.min(30_000, 1000 * 2 ** (attempt - 1)) + Math.random() * 500;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function groqClient(): LlmClient {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new LlmError("GROQ_API_KEY is not set. Add it to .env.local (see .env.example).");
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-120b";
  // gpt-oss models think before answering; their reasoning tokens count toward the output limit.
  const reasoning = /gpt-oss/i.test(model);
  return {
    provider: "groq",
    model,
    async complete({ system, user, maxTokens = 700 }) {
      const data = await postWithRetry(
        "https://api.groq.com/openai/v1/chat/completions",
        { authorization: `Bearer ${apiKey}` },
        {
          model,
          temperature: 0,
          max_completion_tokens: reasoning ? maxTokens + 3000 : maxTokens,
          ...(reasoning && { reasoning_effort: process.env.GROQ_REASONING_EFFORT || "medium", include_reasoning: false }),
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        },
      );
      return {
        text: data.choices?.[0]?.message?.content ?? "",
        inputTokens: data.usage?.prompt_tokens,
        outputTokens: data.usage?.completion_tokens,
      };
    },
  };
}

function anthropicClient(): LlmClient {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new LlmError("ANTHROPIC_API_KEY is not set. Add it to .env.local (see .env.example).");
  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
  return {
    provider: "anthropic",
    model,
    async complete({ system, user, maxTokens = 700 }) {
      const data = await postWithRetry(
        "https://api.anthropic.com/v1/messages",
        { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
        {
          model,
          max_tokens: maxTokens,
          temperature: 0,
          // The system prompt (rules + all articles) is identical for every question,
          // so it is cached: later questions pay a fraction of the input price.
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: user }],
        },
      );
      const text = (data.content ?? [])
        .filter((b: any) => b.type === "text")
        .map((b: any) => b.text)
        .join("");
      return { text, inputTokens: data.usage?.input_tokens, outputTokens: data.usage?.output_tokens };
    },
  };
}

export function getLlm(provider?: string): LlmClient {
  const name = (provider || process.env.LLM_PROVIDER || "groq").toLowerCase();
  if (name === "groq") return groqClient();
  if (name === "anthropic" || name === "claude") return anthropicClient();
  throw new LlmError(`Unknown LLM_PROVIDER "${name}". Use "groq" or "anthropic".`);
}

/** Pull the JSON object out of a model reply (tolerates code fences or stray text). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("Model reply contained no JSON object");
  return JSON.parse(text.slice(start, end + 1));
}
