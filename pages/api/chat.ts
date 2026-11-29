import type { NextApiRequest, NextApiResponse } from 'next'
import { chatbot, whatsappLink, type ChatApiError, type ChatApiResponse, type ChatTurn } from '../../lib/chatbot'
import { buildSystemPrompt } from '../../lib/knowledge'
import { AIError, generateReply, isAIConfigured } from '../../lib/ai'
import { parseAssistantReply } from '../../lib/chatActions'
import { deliverLead, validateLead } from '../../lib/leads'
import { getClientIp, isAllowedOrigin, rateLimit } from '../../lib/apiGuards'

export const config = {
  api: { bodyParser: { sizeLimit: '64kb' } },
  maxDuration: 30
}

const MAX_HISTORY = chatbot.limits.historyWindow
const MAX_USER_CHARS = chatbot.limits.maxMessageLength
const MAX_ASSISTANT_CHARS = 2000
const RATE_RULES = [
  { limit: 10, windowMs: 60_000 }, // burst: 10 messages / minute / IP
  { limit: 80, windowMs: 60 * 60_000 } // sustained: 80 messages / hour / IP
]

type StatusResponse = { status: 'ready' | 'unconfigured' }

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ChatApiResponse | ChatApiError | StatusResponse>
) {
  res.setHeader('Cache-Control', 'no-store')

  if (req.method === 'GET') {
    return res.status(200).json({ status: isAIConfigured() ? 'ready' : 'unconfigured' })
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' })
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden', code: 'FORBIDDEN' })
  }

  const parsed = parseBody(req.body)
  if (!parsed.ok) {
    return res.status(400).json({ error: parsed.error, code: 'BAD_REQUEST' })
  }
  const { messages, sessionId, page, honeypot } = parsed.value

  // Honeypot filled in => a bot. Pretend everything is fine without spending tokens.
  if (honeypot) {
    return res.status(200).json({ reply: 'Thanks for your message! Our team will be in touch.' })
  }

  const ip = getClientIp(req)
  const limited = rateLimit(`chat:${ip}`, RATE_RULES)
  if (!limited.ok) {
    res.setHeader('Retry-After', String(limited.retryAfter))
    return res.status(429).json({
      error: 'You are sending messages too quickly. Please wait a moment and try again.',
      code: 'RATE_LIMITED',
      retryAfter: limited.retryAfter
    })
  }

  if (!isAIConfigured()) {
    return res.status(503).json({
      error: 'The assistant is not available right now.',
      code: 'AI_NOT_CONFIGURED'
    })
  }

  let raw: string
  try {
    raw = await generateReply({ system: buildSystemPrompt(), messages })
  } catch (err) {
    const kind = err instanceof AIError ? err.kind : 'upstream'
    console.error('[jellybiz-chat] AI failure', kind, (err as Error).message)
    return res.status(kind === 'timeout' ? 504 : 502).json({
      error: 'The assistant could not answer right now. Please try again or reach us on WhatsApp.',
      code: 'AI_UNAVAILABLE'
    })
  }

  const { text, lead, handoffMessage } = parseAssistantReply(raw)
  const response: ChatApiResponse = {
    reply: text || 'You can reach the Jellybiz team directly on WhatsApp using the button below.'
  }

  if (handoffMessage) {
    response.handoff = { message: handoffMessage, url: whatsappLink(handoffMessage) }
  }

  if (lead) {
    const validation = validateLead({
      ...lead,
      source: 'chatbot',
      page,
      sessionId,
      transcript: messages.slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 500) }))
    })
    if (validation.ok) {
      const result = await deliverLead(validation.lead)
      response.lead = { saved: result.saved, summary: result.summary, whatsappUrl: result.whatsappUrl }
    } else {
      console.warn('[jellybiz-chat] lead marker ignored:', validation.reason)
    }
  }

  return res.status(200).json(response)
}

/* ----------------------------- validation ------------------------------- */

type ParsedBody = {
  messages: ChatTurn[]
  sessionId?: string
  page?: string
  honeypot: boolean
}

function parseBody(body: unknown): { ok: true; value: ParsedBody } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid request body' }
  const b = body as Record<string, unknown>

  if (!Array.isArray(b.messages) || b.messages.length === 0) {
    return { ok: false, error: 'messages must be a non-empty array' }
  }
  if (b.messages.length > 60) return { ok: false, error: 'Too many messages' }

  const messages: ChatTurn[] = []
  for (const item of b.messages) {
    if (!item || typeof item !== 'object') return { ok: false, error: 'Invalid message' }
    const { role, content } = item as Record<string, unknown>
    if (role !== 'user' && role !== 'assistant') return { ok: false, error: 'Invalid message role' }
    if (typeof content !== 'string') return { ok: false, error: 'Invalid message content' }
    const trimmed = content.replace(/\u0000/g, '').trim()
    if (!trimmed) continue
    const max = role === 'user' ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS
    if (trimmed.length > max) return { ok: false, error: `Message too long (max ${max} characters)` }
    messages.push({ role, content: trimmed })
  }

  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    return { ok: false, error: 'The last message must be from the user' }
  }

  const sessionId =
    typeof b.sessionId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(b.sessionId) ? b.sessionId : undefined
  const page = typeof b.page === 'string' ? b.page.slice(0, 200) : undefined
  const honeypot = typeof b.website === 'string' && b.website.trim().length > 0

  return { ok: true, value: { messages: messages.slice(-MAX_HISTORY), sessionId, page, honeypot } }
}
