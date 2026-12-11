import fs from 'node:fs/promises';
import { GoogleGenAI } from '@google/genai';
import type { z } from 'zod';

export interface FallbackSwitchInfo {
  fromModel: string;
  toModel: string;
  reason: string;
}

export interface StructuredLlmRequest<T> {
  systemInstruction: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  screenshotPath?: string;
  temperature?: number;
  maxAttempts?: number;
  onFallback?: (info: FallbackSwitchInfo) => void | Promise<void>;
}

export interface LlmClient {
  generateStructured<T>(request: StructuredLlmRequest<T>): Promise<T>;
}

export interface InvokeWithRetryOptions<T> {
  maxRetries?: number;
  baseDelaysMs?: number[];
  maxJitterMs?: number;
  fallbackFn?: (primaryError: Error) => Promise<T>;
  sleepFn?: (ms: number) => Promise<void>;
}

export const DEFAULT_PRIMARY_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_GEMINI_FALLBACK_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite-preview',
  'gemini-3-pro-preview',
] as const;

const NON_TRANSIENT_PATTERNS =
  /\b(400|INVALID_ARGUMENT|401|UNAUTHENTICATED|403|PERMISSION_DENIED|API_KEY_INVALID|API key not valid)\b/i;

const TRANSIENT_PATTERNS =
  /\b(503|UNAVAILABLE|429|RESOURCE_EXHAUSTED|500|INTERNAL|502|BAD_GATEWAY|504|DEADLINE_EXCEEDED|GATEWAY_TIMEOUT|ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND)\b|rate limit|high demand|temporarily unavailable|socket hang up|fetch failed|timed out|network error/i;

const MODEL_NOT_FOUND_PATTERNS =
  /\b404\b|NOT_FOUND|no longer available|model .* not found/i;

export function isTransientLlmError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  if (NON_TRANSIENT_PATTERNS.test(msg)) {
    return false;
  }
  return TRANSIENT_PATTERNS.test(msg);
}

export function isModelNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return MODEL_NOT_FOUND_PATTERNS.test(msg);
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Retries transient LLM API failures (503/429/500/502/504/network reset/timeout)
 * with exponential backoff + jitter up to maxRetries (default 3 retries = 4 total attempts),
 * optionally falling back to secondary models when configured.
 * Non-transient client/auth errors fail immediately on attempt 1.
 */
export async function invokeWithRetry<T>(
  fn: () => Promise<T>,
  options: InvokeWithRetryOptions<T> = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const baseDelays = options.baseDelaysMs ?? [1500, 3500, 7500];
  const maxJitterMs = options.maxJitterMs ?? 400;
  const sleep = options.sleepFn ?? defaultSleep;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isTransientLlmError(err) || attempt === maxRetries) {
        break;
      }
      const base =
        baseDelays[Math.min(attempt, baseDelays.length - 1)] ??
        1500 * Math.pow(2, attempt);
      const jitter =
        maxJitterMs > 0 ? Math.floor(Math.random() * maxJitterMs) : 0;
      await sleep(base + jitter);
    }
  }

  const normalizedError =
    lastError instanceof Error ? lastError : new Error(String(lastError));

  if (options.fallbackFn && isTransientLlmError(normalizedError)) {
    return options.fallbackFn(normalizedError);
  }

  throw normalizedError;
}

export async function invokeStructuredWithRetry<T>(
  client: LlmClient,
  request: StructuredLlmRequest<T>,
  options: InvokeWithRetryOptions<T> = {}
): Promise<T> {
  // GeminiClient already performs transient retry + model fallback internally.
  if (client instanceof GeminiClient) {
    return client.generateStructured(request);
  }
  return invokeWithRetry(() => client.generateStructured(request), options);
}

function extractJsonText(rawText: string): string {
  const trimmed = rawText.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  return trimmed;
}

export interface GeminiClientOptions {
  sleepFn?: (ms: number) => Promise<void>;
  maxRetries?: number;
}

export class GeminiClient implements LlmClient {
  private readonly ai: GoogleGenAI;
  readonly model: string;
  readonly fallbackModels: string[];
  private readonly sleepFn?: (ms: number) => Promise<void>;
  private readonly maxRetries: number;

  constructor(
    apiKey?: string,
    model?: string,
    fallbackModel?: string,
    options: GeminiClientOptions = {}
  ) {
    const key = apiKey || process.env.GEMINI_API_KEY;
    if (!key || key === 'your-gemini-api-key-here') {
      throw new Error(
        'GEMINI_API_KEY is missing or unconfigured. Set a valid Gemini API key in environment variables.'
      );
    }
    this.ai = new GoogleGenAI({ apiKey: key });
    this.model = model || process.env.GEMINI_MODEL || DEFAULT_PRIMARY_GEMINI_MODEL;
    const rawFallback = fallbackModel ?? process.env.TESTFORGE_FALLBACK_MODEL;
    const parsedFallbacks =
      rawFallback !== undefined
        ? rawFallback
            .split(',')
            .map((m) => m.trim())
            .filter((m) => Boolean(m) && m !== this.model)
        : DEFAULT_GEMINI_FALLBACK_MODELS.filter((m) => m !== this.model);
    this.fallbackModels = Array.from(new Set(parsedFallbacks));
    this.sleepFn = options.sleepFn;
    this.maxRetries = options.maxRetries ?? 3;
  }

  async generateStructured<T>(request: StructuredLlmRequest<T>): Promise<T> {
    const maxSchemaAttempts = request.maxAttempts ?? 3;
    let lastError: Error | null = null;
    let correctionHint = '';

    let imagePart: { inlineData: { data: string; mimeType: string } } | null = null;
    if (request.screenshotPath) {
      try {
        const bytes = await fs.readFile(request.screenshotPath);
        imagePart = {
          inlineData: {
            data: bytes.toString('base64'),
            mimeType: 'image/png',
          },
        };
      } catch {
        imagePart = null;
      }
    }

    for (let attempt = 1; attempt <= maxSchemaAttempts; attempt++) {
      const promptText = correctionHint
        ? `${request.userPrompt}\n\n[PREVIOUS RESPONSE VALIDATION ERRORS — FIX THESE EXACT ISSUES]:\n${correctionHint}`
        : request.userPrompt;

      const contents = imagePart ? [{ text: promptText }, imagePart] : promptText;

      const callModel = (targetModel: string) =>
        this.ai.models.generateContent({
          model: targetModel,
          contents,
          config: {
            systemInstruction: request.systemInstruction,
            responseMimeType: 'application/json',
            temperature: request.temperature ?? 0.2,
          },
        });

      const tryFallbackModels = async (primaryError: Error) => {
        let fbErr: unknown;
        for (const candidateModel of this.fallbackModels) {
          const info: FallbackSwitchInfo = {
            fromModel: this.model,
            toModel: candidateModel,
            reason: `Primary model "${this.model}" failed after transient retries; switching to fallback model "${candidateModel}".`,
          };
          console.warn(`[TestForge LLM] ${info.reason}`);
          await request.onFallback?.(info);
          try {
            return await invokeWithRetry(() => callModel(candidateModel), {
              maxRetries: Math.min(this.maxRetries, 1),
              baseDelaysMs: [1500],
              sleepFn: this.sleepFn,
            });
          } catch (err) {
            fbErr = err;
            const errMsg = err instanceof Error ? err.message : String(err);
            // If a fallback model is 404/retired OR hits transient 503/429, continue to remaining fallbacks.
            if (isModelNotFoundError(err) || isTransientLlmError(err)) {
              console.warn(
                `[TestForge LLM] Fallback model "${candidateModel}" unavailable (${errMsg}); trying next fallback if configured.`
              );
              continue;
            }
            // Auth/argument error: preserve primary transient context before throwing
            throw new Error(
              `Primary model "${this.model}" failed (${primaryError.message}); fallback model "${candidateModel}" also failed (${errMsg}).`
            );
          }
        }
        const fbMsg = fbErr instanceof Error ? fbErr.message : String(fbErr);
        throw new Error(
          `Primary model "${this.model}" failed (${primaryError.message}); all fallback models [${this.fallbackModels.join(
            ', '
          )}] also failed (last error: ${fbMsg}).`
        );
      };

      // API transport retries (503/429/500/502/504/network) happen here with backoff + fallback chain.
      // Non-transient API errors (400/401/403) propagate out immediately without wasting retries.
      const response = await invokeWithRetry(() => callModel(this.model), {
        maxRetries: this.maxRetries,
        baseDelaysMs: [1500, 3500, 7500],
        sleepFn: this.sleepFn,
        fallbackFn:
          this.fallbackModels.length > 0 ? tryFallbackModels : undefined,
      });

      const rawText = response.text;
      if (!rawText) {
        lastError = new Error('Gemini returned an empty response body.');
        continue;
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(extractJsonText(rawText));
      } catch (parseErr) {
        lastError =
          parseErr instanceof Error ? parseErr : new Error(String(parseErr));
        correctionHint = `Output valid JSON only. Previous JSON.parse error: ${lastError.message}`;
        continue;
      }

      const validated = request.schema.safeParse(parsedJson);
      if (validated.success) {
        return validated.data;
      }

      const issues = validated.error.issues
        .slice(0, 8)
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('\n');
      correctionHint = issues;
      lastError = new Error(`Zod schema validation failed:\n${issues}`);
    }

    throw lastError ?? new Error('Gemini structured generation failed.');
  }
}
