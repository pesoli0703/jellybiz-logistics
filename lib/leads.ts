/**
 * Lead validation + delivery. Server-side only.
 *
 * Every captured lead is:
 *   1. validated (needs consent + a usable phone or email),
 *   2. logged on the server (always),
 *   3. stored in Supabase if SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set,
 *   4. POSTed to LEAD_WEBHOOK_URL if set (Zapier / Make / Google Sheets script ...),
 *   5. emailed via Resend if RESEND_API_KEY is set.
 *
 * Regardless of storage, the visitor is always given a WhatsApp link with the
 * enquiry pre-filled, so the business can never lose an enquiry.
 */
import { site } from './site'
import { whatsappLink, type ChatTurn, type LeadPayload } from './chatbot'

export type LeadRecord = LeadPayload & {
  source: 'chatbot' | 'chat-form'
  page?: string
  sessionId?: string
  transcript?: ChatTurn[]
}

export type LeadResult = {
  saved: boolean
  summary: string
  whatsappUrl: string
  errors: string[]
}

/** Nigerian numbers (0803..., +234...) or any international number with 7–15 digits. */
export function normalisePhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, '')
  if (!digits) return null
  let number = digits
  if (number.startsWith('+')) number = number.slice(1)
  if (number.startsWith('00')) number = number.slice(2)
  if (/^0\d{10}$/.test(number)) number = `234${number.slice(1)}`
  if (!/^\d{7,15}$/.test(number)) return null
  return `+${number}`
}

export function isValidEmail(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.trim())
}

export function validateLead(lead: LeadRecord): { ok: true; lead: LeadRecord } | { ok: false; reason: string } {
  if (!lead.consent) return { ok: false, reason: 'missing consent' }

  const phone = lead.phone ? normalisePhone(lead.phone) : null
  const email = lead.email && isValidEmail(lead.email) ? lead.email.trim().toLowerCase() : ''

  if (!phone && !email) return { ok: false, reason: 'no valid phone or email' }
  if (!lead.details || lead.details.trim().length < 3) return { ok: false, reason: 'missing details' }

  return {
    ok: true,
    lead: {
      ...lead,
      phone: phone || '',
      email,
      name: (lead.name || '').trim().slice(0, 120),
      details: lead.details.trim().slice(0, 1000)
    }
  }
}

export function leadSummary(lead: LeadRecord): string {
  const lines = [
    `Name: ${lead.name || '—'}`,
    `Phone: ${lead.phone || '—'}`,
    lead.email ? `Email: ${lead.email}` : '',
    lead.service ? `Service: ${lead.service}` : '',
    lead.pickup ? `Pickup: ${lead.pickup}` : '',
    lead.dropoff ? `Delivery: ${lead.dropoff}` : '',
    `Details: ${lead.details}`
  ].filter(Boolean)
  return lines.join('\n')
}

export function leadWhatsAppMessage(lead: LeadRecord): string {
  const intro = lead.name
    ? `Hello Jellybiz Logistics, my name is ${lead.name}.`
    : 'Hello Jellybiz Logistics.'
  const details = /[.!?]$/.test(lead.details.trim()) ? lead.details.trim() : `${lead.details.trim()}.`
  const parts = [intro, details]
  if (lead.service) parts.push(`Service: ${lead.service}.`)
  if (lead.pickup) parts.push(`Pickup: ${lead.pickup}.`)
  if (lead.dropoff) parts.push(`Delivery to: ${lead.dropoff}.`)
  if (lead.phone) parts.push(`My number: ${lead.phone}.`)
  parts.push('(Sent from the website chat)')
  return parts.join(' ')
}

/**
 * Deliver a validated lead to every configured destination.
 * Never throws — failures are logged and reported in `errors`.
 */
export async function deliverLead(lead: LeadRecord): Promise<LeadResult> {
  const summary = leadSummary(lead)
  const whatsappUrl = whatsappLink(leadWhatsAppMessage(lead))
  const errors: string[] = []
  const attempted: string[] = []

  // 1. Always log (visible in Vercel function logs).
  console.info('[jellybiz-lead]', JSON.stringify({ ...lead, transcript: undefined, createdAt: new Date().toISOString() }))

  const tasks: Array<Promise<unknown>> = []

  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    attempted.push('supabase')
    tasks.push(saveToSupabase(lead).catch((e: Error) => errors.push(`supabase: ${e.message}`)))
  }
  if (process.env.LEAD_WEBHOOK_URL) {
    attempted.push('webhook')
    tasks.push(postWebhook(lead, summary).catch((e: Error) => errors.push(`webhook: ${e.message}`)))
  }
  if (process.env.RESEND_API_KEY) {
    attempted.push('email')
    tasks.push(sendEmail(lead, summary).catch((e: Error) => errors.push(`email: ${e.message}`)))
  }

  await Promise.all(tasks)

  if (errors.length) console.error('[jellybiz-lead] delivery errors', errors)

  // "saved" means at least one storage/notification destination accepted it.
  const saved = attempted.length > 0 && errors.length < attempted.length
  return { saved, summary, whatsappUrl, errors }
}

/* ------------------------------ adapters -------------------------------- */

async function saveToSupabase(lead: LeadRecord) {
  const url = `${process.env.SUPABASE_URL!.replace(/\/+$/, '')}/rest/v1/${process.env.SUPABASE_LEADS_TABLE || 'jellybiz_leads'}`
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: key,
      Authorization: `Bearer ${key}`,
      Prefer: 'return=minimal'
    },
    body: JSON.stringify({
      source: lead.source,
      name: lead.name || null,
      phone: lead.phone || null,
      email: lead.email || null,
      service: lead.service || null,
      pickup: lead.pickup || null,
      dropoff: lead.dropoff || null,
      details: lead.details,
      consent: Boolean(lead.consent),
      page: lead.page || null,
      session_id: lead.sessionId || null,
      transcript: lead.transcript && lead.transcript.length ? lead.transcript : null
    })
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`)
}

async function postWebhook(lead: LeadRecord, summary: string) {
  const res = await fetchWithTimeout(process.env.LEAD_WEBHOOK_URL!, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.LEAD_WEBHOOK_SECRET ? { 'X-Webhook-Secret': process.env.LEAD_WEBHOOK_SECRET } : {})
    },
    body: JSON.stringify({ type: 'jellybiz.lead', createdAt: new Date().toISOString(), lead, summary })
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
}

async function sendEmail(lead: LeadRecord, summary: string) {
  const to = process.env.LEAD_NOTIFY_EMAIL || site.email
  const from = process.env.LEAD_FROM_EMAIL || 'Jellybiz Website <onboarding@resend.dev>'
  const subject = `New website enquiry${lead.name ? ` from ${lead.name}` : ''}${lead.service ? ` — ${lead.service}` : ''}`
  const text = `${summary}\n\nSource: ${lead.source}${lead.page ? ` (${lead.page})` : ''}\nReply on WhatsApp: ${lead.phone ? `https://wa.me/${lead.phone.replace('+', '')}` : '—'}`

  const res = await fetchWithTimeout('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`
    },
    body: JSON.stringify({ from, to: [to], subject, text, reply_to: lead.email || undefined })
  })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`)
}

async function fetchWithTimeout(url: string, init: RequestInit, ms = 8000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}
