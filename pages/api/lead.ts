import type { NextApiRequest, NextApiResponse } from 'next'
import type { ChatTurn } from '../../lib/chatbot'
import { deliverLead, validateLead } from '../../lib/leads'
import { getClientIp, isAllowedOrigin, rateLimit } from '../../lib/apiGuards'

/**
 * Direct enquiry submission from the chat widget's "Leave your details" form.
 * Used as a reliable fallback when the AI is unavailable, and by visitors who
 * prefer a form. Same protections as /api/chat.
 */

export const config = {
  api: { bodyParser: { sizeLimit: '32kb' } },
  maxDuration: 15
}

type LeadApiResponse = { ok: true; saved: boolean; whatsappUrl: string } | { ok: false; error: string }

export default async function handler(req: NextApiRequest, res: NextApiResponse<LeadApiResponse>) {
  res.setHeader('Cache-Control', 'no-store')

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }
  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ ok: false, error: 'Forbidden' })
  }

  const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
  const text = (key: string, max: number) => (typeof b[key] === 'string' ? (b[key] as string).trim().slice(0, max) : '')

  // Honeypot
  if (text('website', 10)) return res.status(200).json({ ok: true, saved: true, whatsappUrl: '' })

  const limited = rateLimit(`lead:${getClientIp(req)}`, [{ limit: 5, windowMs: 10 * 60_000 }])
  if (!limited.ok) {
    res.setHeader('Retry-After', String(limited.retryAfter))
    return res.status(429).json({ ok: false, error: 'Too many submissions. Please try again shortly.' })
  }

  const transcript = Array.isArray(b.transcript)
    ? (b.transcript as unknown[])
        .filter(
          (m): m is ChatTurn =>
            !!m &&
            typeof m === 'object' &&
            ((m as ChatTurn).role === 'user' || (m as ChatTurn).role === 'assistant') &&
            typeof (m as ChatTurn).content === 'string'
        )
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content.slice(0, 500) }))
    : undefined

  const validation = validateLead({
    source: 'chat-form',
    name: text('name', 120),
    phone: text('phone', 40),
    email: text('email', 120),
    service: text('service', 80),
    pickup: text('pickup', 160),
    dropoff: text('dropoff', 160),
    details: text('details', 1000),
    consent: b.consent === true || b.consent === 'true',
    page: text('page', 200) || undefined,
    sessionId: /^[A-Za-z0-9_-]{6,64}$/.test(text('sessionId', 64)) ? text('sessionId', 64) : undefined,
    transcript
  })

  if (!validation.ok) {
    const message =
      validation.reason === 'missing consent'
        ? 'Please confirm that the Jellybiz team may contact you.'
        : validation.reason === 'no valid phone or email'
          ? 'Please enter a valid phone number (e.g. 0803 123 4567) or email address.'
          : 'Please tell us a little about what you need delivered.'
    return res.status(400).json({ ok: false, error: message })
  }

  const result = await deliverLead(validation.lead)
  return res.status(200).json({ ok: true, saved: result.saved, whatsappUrl: result.whatsappUrl })
}
