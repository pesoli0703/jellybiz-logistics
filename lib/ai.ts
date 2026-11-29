/**
 * Server-only AI client. Talks to the configured provider with plain `fetch`
 * (no SDKs), so the website stays lightweight. API keys are read from
 * environment variables here and never leave the server.
 *
 * Configure with:
 *   AI_PROVIDER   gemini (default) | openai | anthropic | groq | openrouter | openai-compatible
 *   AI_API_KEY    key for the provider (or the provider-specific name below)
 *   AI_MODEL      optional model override
 *   AI_BASE_URL   optional base URL override (proxies, self-hosted, testing)
 */
import type { ChatTurn } from './chatbot'

type Format = 'gemini' | 'openai' | 'anthropic'

type ProviderSpec = {
  label: string
  format: Format
  baseUrl: string
  defaultModel: string
  keyEnv: string
}

const PROVIDERS: Record<string, ProviderSpec> = {
  gemini: {
    label: 'Google Gemini',
    format: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-3.5-flash-lite',
    keyEnv: 'GEMINI_API_KEY'
  },
  openai: {
    label: 'OpenAI',
    format: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    keyEnv: 'OPENAI_API_KEY'
  },
  anthropic: {
    label: 'Anthropic',
    format: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-haiku-4-5',
    keyEnv: 'ANTHROPIC_API_KEY'
  },
  groq: {
    label: 'Groq',
    format: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    keyEnv: 'GROQ_API_KEY'
  },
  openrouter: {
    label: 'OpenRouter',
    format: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    keyEnv: 'OPENROUTER_API_KEY'
  },
  'openai-compatible': {
    label: 'OpenAI-compatible endpoint',
    format: 'openai',
    baseUrl: '',
    defaultModel: '',
    keyEnv: 'AI_API_KEY'
  }
}

export type AIConfig = {
  provider: string
  label: string
  format: Format
  baseUrl: string
  model: string
  apiKey: string
}

export class AIError extends Error {
  constructor(
    message: string,
    public readonly kind: 'not_configured' | 'upstream' | 'timeout' | 'empty',
    public readonly status?: number
  ) {
    super(message)
    this.name = 'AIError'
  }
}

/** Resolve configuration from environment variables. Returns null when no API key is set. */
export function getAIConfig(): AIConfig | null {
  const providerName = (process.env.AI_PROVIDER || 'gemini').trim().toLowerCase()
  const spec = PROVIDERS[providerName] || PROVIDERS.gemini
  const apiKey = (process.env.AI_API_KEY || process.env[spec.keyEnv] || '').trim()
  const model = (process.env.AI_MODEL || spec.defaultModel).trim()
  const baseUrl = (process.env.AI_BASE_URL || spec.baseUrl).trim().replace(/\/+$/, '')

  if (!apiKey || !model || !baseUrl) return null

  return { provider: providerName, label: spec.label, format: spec.format, baseUrl, model, apiKey }
}

export function isAIConfigured(): boolean {
  return getAIConfig() !== null
}

type GenerateOptions = {
  system: string
  messages: ChatTurn[]
  maxTokens?: number
  temperature?: number
  timeoutMs?: number
}

/**
 * Generate one assistant reply for the conversation. Throws AIError on failure.
 */
export async function generateReply(opts: GenerateOptions): Promise<string> {
  const config = getAIConfig()
  if (!config) throw new AIError('AI provider is not configured', 'not_configured')

  const maxTokens = opts.maxTokens ?? 700
  const temperature = opts.temperature ?? 0.4
  const timeoutMs = opts.timeoutMs ?? 25_000

  // Providers expect the conversation to start with a user turn and alternate.
  const messages = normaliseTurns(opts.messages)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    let text: string
    switch (config.format) {
      case 'gemini':
        text = await callGemini(config, opts.system, messages, maxTokens, temperature, controller.signal)
        break
      case 'anthropic':
        text = await callAnthropic(config, opts.system, messages, maxTokens, temperature, controller.signal)
        break
      default:
        text = await callOpenAI(config, opts.system, messages, maxTokens, temperature, controller.signal)
    }
    const trimmed = text.trim()
    if (!trimmed) throw new AIError('Empty response from model', 'empty')
    return trimmed
  } catch (err) {
    if (err instanceof AIError) throw err
    if ((err as Error)?.name === 'AbortError') throw new AIError('AI request timed out', 'timeout')
    throw new AIError((err as Error)?.message || 'AI request failed', 'upstream')
  } finally {
    clearTimeout(timer)
  }
}

/* ------------------------------------------------------------------------ */

function normaliseTurns(turns: ChatTurn[]): ChatTurn[] {
  const out: ChatTurn[] = []
  for (const turn of turns) {
    if (!turn.content?.trim()) continue
    // Drop leading assistant turns (e.g. the welcome message).
    if (out.length === 0 && turn.role !== 'user') continue
    const last = out[out.length - 1]
    if (last && last.role === turn.role) {
      // Merge consecutive same-role turns so the sequence alternates.
      last.content = `${last.content}\n\n${turn.content}`
    } else {
      out.push({ role: turn.role, content: turn.content })
    }
  }
  return out
}

async function readError(res: Response): Promise<string> {
  try {
    const body = await res.text()
    return body.slice(0, 400)
  } catch {
    return ''
  }
}

/**
 * Model used once if the configured Gemini model is retired/renamed (404).
 * Defaults to Google's current recommended low-cost model; `gemini-flash-latest`
 * is the rolling alias if that one is ever retired too.
 */
const GEMINI_FALLBACK_MODEL = process.env.AI_FALLBACK_MODEL || 'gemini-3.5-flash-lite'
const GEMINI_LAST_RESORT_MODEL = 'gemini-flash-latest'

/**
 * Google now issues "AQ."-prefixed keys both from AI Studio (Gemini API) and from
 * Vertex AI "express mode". The two authenticate against different hosts, and
 * the prefix alone does not say which one a key belongs to. We try the Gemini
 * API first and, if that host rejects the key, retry on the Vertex express
 * endpoint — then remember the working host for the life of this instance.
 */
const VERTEX_EXPRESS_BASE_URL = (
  process.env.AI_VERTEX_BASE_URL || 'https://aiplatform.googleapis.com/v1beta1/publishers/google'
).replace(/\/+$/, '')
let geminiBaseUrlOverride: string | null = null

function isVertexExpressUrl(baseUrl: string): boolean {
  return /aiplatform\.googleapis\.com/i.test(baseUrl) || baseUrl === VERTEX_EXPRESS_BASE_URL
}

function geminiThinkingConfig(model: string): { config?: Record<string, unknown>; reserve: number } {
  // Gemini 3.x / 4.x: thinking is controlled with thinkingLevel. "low" is the
  // cheapest level every current model supports; "minimal" is faster still on
  // the Flash-Lite family. Thinking tokens count against maxOutputTokens, so
  // reserve room for them.
  if (/gemini-(3|4)/i.test(model)) {
    const level = (process.env.GEMINI_THINKING_LEVEL || 'low').trim().toLowerCase()
    return { config: { thinkingLevel: level }, reserve: 2048 }
  }
  // Gemini 2.5 models use a token budget; 0 disables thinking (fastest).
  const budget = process.env.GEMINI_THINKING_BUDGET
  if (budget !== undefined && budget !== '') {
    const n = Number(budget)
    return { config: { thinkingBudget: n }, reserve: n > 0 ? Math.max(n, 1024) : 0 }
  }
  if (/gemini-2\.5-flash/i.test(model)) return { config: { thinkingBudget: 0 }, reserve: 0 }
  return { reserve: 1024 }
}

async function callGemini(
  config: AIConfig,
  system: string,
  messages: ChatTurn[],
  maxTokens: number,
  temperature: number,
  signal: AbortSignal,
  model: string = config.model,
  baseUrlOverride: string | null = geminiBaseUrlOverride
): Promise<string> {
  const baseUrl = baseUrlOverride || config.baseUrl
  const vertex = isVertexExpressUrl(baseUrl)
  // Vertex express mode authenticates API keys via the `key` query parameter.
  const url =
    `${baseUrl}/models/${encodeURIComponent(model)}:generateContent` +
    (vertex ? `?key=${encodeURIComponent(config.apiKey)}` : '')

  const thinking = geminiThinkingConfig(model)
  const generationConfig: Record<string, unknown> = {
    temperature,
    maxOutputTokens: maxTokens + thinking.reserve
  }
  if (thinking.config) generationConfig.thinkingConfig = thinking.config

  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': config.apiKey
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
      })),
      generationConfig,
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_ONLY_HIGH' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' }
      ]
    })
  })

  if (!res.ok) {
    const detail = await readError(res)

    // The Gemini API host rejected the key. If it is one of Google's new "AQ."
    // keys it may be a Vertex express-mode key: retry once on that endpoint.
    const authRejected = res.status === 400 || res.status === 401 || res.status === 403
    if (authRejected && !vertex && config.apiKey.startsWith('AQ.')) {
      console.warn(`[ai] Gemini API rejected the key (${res.status}); trying the Vertex AI express endpoint`)
      try {
        const text = await callGemini(config, system, messages, maxTokens, temperature, signal, model, VERTEX_EXPRESS_BASE_URL)
        geminiBaseUrlOverride = VERTEX_EXPRESS_BASE_URL
        console.warn('[ai] Vertex AI express endpoint accepted the key; using it from now on')
        return text
      } catch (vertexErr) {
        throw new AIError(
          `Gemini error ${res.status}: ${detail} | Vertex express: ${(vertexErr as Error).message}`,
          'upstream',
          res.status
        )
      }
    }

    // 404 means the pinned model name has been retired/renamed. Fall back so the
    // site keeps answering until AI_MODEL is updated.
    if (res.status === 404) {
      const next =
        model !== GEMINI_FALLBACK_MODEL ? GEMINI_FALLBACK_MODEL : model !== GEMINI_LAST_RESORT_MODEL ? GEMINI_LAST_RESORT_MODEL : null
      if (next) {
        console.warn(`[ai] Gemini model "${model}" not found; retrying with "${next}"`)
        return callGemini(config, system, messages, maxTokens, temperature, signal, next, baseUrlOverride)
      }
    }

    throw new AIError(`Gemini error ${res.status}: ${detail}`, 'upstream', res.status)
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }>
    promptFeedback?: { blockReason?: string }
  }

  if (data.promptFeedback?.blockReason) {
    throw new AIError(`Gemini blocked the prompt: ${data.promptFeedback.blockReason}`, 'empty')
  }

  const parts = data.candidates?.[0]?.content?.parts || []
  return parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('')
}

async function callOpenAI(
  config: AIConfig,
  system: string,
  messages: ChatTurn[],
  maxTokens: number,
  temperature: number,
  signal: AbortSignal
): Promise<string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`
  }
  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = process.env.SITE_URL || 'https://jellybiz-logistics-navy.vercel.app'
    headers['X-Title'] = 'Jellybiz Logistics Assistant'
  }

  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    signal,
    headers,
    body: JSON.stringify({
      model: config.model,
      temperature,
      max_tokens: maxTokens,
      messages: [{ role: 'system', content: system }, ...messages]
    })
  })

  if (!res.ok) {
    throw new AIError(`${config.label} error ${res.status}: ${await readError(res)}`, 'upstream', res.status)
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>
  }
  const content = data.choices?.[0]?.message?.content
  if (Array.isArray(content)) {
    return content.map((c) => (c.type === 'text' ? c.text || '' : '')).join('')
  }
  return content || ''
}

async function callAnthropic(
  config: AIConfig,
  system: string,
  messages: ChatTurn[],
  maxTokens: number,
  temperature: number,
  signal: AbortSignal
): Promise<string> {
  const res = await fetch(`${config.baseUrl}/messages`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: maxTokens,
      temperature,
      system,
      messages
    })
  })

  if (!res.ok) {
    throw new AIError(`Anthropic error ${res.status}: ${await readError(res)}`, 'upstream', res.status)
  }

  const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> }
  return (data.content || []).map((c) => (c.type === 'text' ? c.text || '' : '')).join('')
}
