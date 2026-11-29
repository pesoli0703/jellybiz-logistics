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
    defaultModel: 'gemini-2.5-flash',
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

/** Rolling alias Google keeps pointing at the current Flash model. Used only if the pinned model is retired (404). */
const GEMINI_FALLBACK_MODEL = process.env.AI_FALLBACK_MODEL || 'gemini-flash-latest'

async function callGemini(
  config: AIConfig,
  system: string,
  messages: ChatTurn[],
  maxTokens: number,
  temperature: number,
  signal: AbortSignal,
  model: string = config.model
): Promise<string> {
  const url = `${config.baseUrl}/models/${encodeURIComponent(model)}:generateContent`

  // Gemini 2.5 Flash models "think" by default and thinking tokens count against
  // maxOutputTokens. Disable thinking for this short-form support use case; when
  // thinking stays on (other models / explicit budget) leave extra room for it.
  const explicitBudget = process.env.GEMINI_THINKING_BUDGET
  const thinkingOff = /gemini-2\.5-flash/i.test(model) && !explicitBudget
  const generationConfig: Record<string, unknown> = {
    temperature,
    maxOutputTokens: thinkingOff ? maxTokens : maxTokens + 1024
  }
  if (thinkingOff) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 }
  } else if (explicitBudget) {
    generationConfig.thinkingConfig = { thinkingBudget: Number(explicitBudget) }
  }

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
    // A 404 means the pinned model name has been retired/renamed. Retry once on
    // Google's rolling alias so the site keeps answering until AI_MODEL is updated.
    if (res.status === 404 && model !== GEMINI_FALLBACK_MODEL) {
      console.warn(`[ai] Gemini model "${model}" not found; retrying with "${GEMINI_FALLBACK_MODEL}"`)
      return callGemini(config, system, messages, maxTokens, temperature, signal, GEMINI_FALLBACK_MODEL)
    }
    throw new AIError(`Gemini error ${res.status}: ${await readError(res)}`, 'upstream', res.status)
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
