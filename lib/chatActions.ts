/**
 * The assistant signals structured actions by appending markers to its reply:
 *   [[LEAD: {...json...}]]     a visitor agreed to be contacted by the team
 *   [[HANDOFF: {"message":""}]] offer to continue on WhatsApp with a pre-filled message
 *
 * This module extracts those markers (tolerantly) and returns the clean text
 * that is shown to the visitor. Server-side only.
 */
import type { LeadPayload } from './chatbot'

export type ParsedReply = {
  text: string
  lead: LeadPayload | null
  handoffMessage: string | null
}

const MARKER_RE = /\[\[\s*(LEAD|HANDOFF)\s*:\s*([\s\S]*?)\]\]/gi
// Unclosed marker at the end of the text (model ran out of tokens, etc.)
const DANGLING_RE = /\[\[\s*(LEAD|HANDOFF)\s*:?[\s\S]*$/i

export function parseAssistantReply(raw: string): ParsedReply {
  let lead: LeadPayload | null = null
  let handoffMessage: string | null = null

  let text = raw.replace(MARKER_RE, (_match, kind: string, body: string) => {
    const data = safeJson(body)
    if (kind.toUpperCase() === 'LEAD') {
      const candidate = toLead(data, body)
      if (candidate) lead = candidate
    } else if (kind.toUpperCase() === 'HANDOFF') {
      const message = typeof data?.message === 'string' ? data.message : extractQuoted(body, 'message') || stripQuotes(body)
      if (message && message.trim()) handoffMessage = clip(message.trim(), 300)
    }
    return ''
  })

  text = text.replace(DANGLING_RE, '')
  // Remove stray fenced code blocks a model may wrap markers in.
  text = text.replace(/```(?:json)?\s*```/g, '')
  text = text.replace(/\n{3,}/g, '\n\n').trim()

  return { text, lead, handoffMessage }
}

/* ----------------------------- helpers ---------------------------------- */

function safeJson(body: string): Record<string, unknown> | null {
  const cleaned = body.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  try {
    const parsed = JSON.parse(cleaned)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    // Try to recover from common model slips: trailing commas, single quotes, unquoted keys.
    try {
      const repaired = cleaned
        .replace(/,\s*}/g, '}')
        .replace(/'/g, '"')
        .replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":')
      const parsed = JSON.parse(repaired)
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
}

function extractQuoted(body: string, key: string): string | null {
  const re = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`, 'i')
  const m = body.match(re)
  return m ? m[1].replace(/\\"/g, '"') : null
}

function stripQuotes(s: string) {
  return s.trim().replace(/^["'{]+|["'}]+$/g, '').trim()
}

function str(v: unknown, max = 200): string {
  return typeof v === 'string' ? clip(v.trim(), max) : ''
}

function clip(s: string, max: number) {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

function toLead(data: Record<string, unknown> | null, rawBody: string): LeadPayload | null {
  const get = (key: string, max?: number) => (data ? str(data[key], max) : str(extractQuoted(rawBody, key), max))
  const details = get('details', 600)
  const name = get('name', 120)
  const phone = get('phone', 40)
  const email = get('email', 120)

  if (!name && !phone && !email && !details) return null

  const consentRaw = data?.consent
  const consent =
    consentRaw === true ||
    consentRaw === 'true' ||
    consentRaw === 'yes' ||
    /["']?consent["']?\s*:\s*["']?(true|yes)/i.test(rawBody)

  return {
    name,
    phone,
    email,
    service: get('service', 80),
    pickup: get('pickup', 160),
    dropoff: get('dropoff', 160),
    details: details || 'Enquiry from website chat',
    consent
  }
}
