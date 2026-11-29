import React, { useState } from 'react'
import { services } from '../../lib/content'
import type { ChatTurn } from '../../lib/chatbot'

type Props = {
  sessionId: string
  transcript: () => ChatTurn[]
  onSuccess: (result: { saved: boolean; whatsappUrl: string; name: string }) => void
  onCancel: () => void
}

const inputClass =
  'mt-1 block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 shadow-sm outline-none transition focus:border-jellyblue focus:ring-2 focus:ring-jellyblue/20'

export default function LeadForm({ sessionId, transcript, onSuccess, onCancel }: Props) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [service, setService] = useState('')
  const [details, setDetails] = useState('')
  const [consent, setConsent] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!name.trim() || !phone.trim() || !details.trim()) {
      setError('Please fill in your name, phone number and what you need delivered.')
      return
    }
    if (!consent) {
      setError('Please tick the box so the Jellybiz team can contact you.')
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name,
          phone,
          email,
          service,
          details,
          consent: true,
          sessionId,
          page: window.location.pathname,
          transcript: transcript(),
          website: ''
        })
      })
      const data = (await res.json().catch(() => null)) as
        | { ok: true; saved: boolean; whatsappUrl: string }
        | { ok: false; error: string }
        | null
      if (!res.ok || !data || !data.ok) {
        setError((data && !data.ok && data.error) || 'Something went wrong. Please try again or use WhatsApp.')
        return
      }
      onSuccess({ saved: data.saved, whatsappUrl: data.whatsappUrl, name: name.trim() })
    } catch {
      setError('Connection problem. Please try again or message us on WhatsApp.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3" noValidate>
      <div>
        <div className="text-sm font-semibold text-jellynav">Leave your details</div>
        <p className="mt-0.5 text-xs text-gray-500">The Jellybiz team will contact you to confirm availability and price.</p>
      </div>

      {/* Honeypot — hidden from humans, bots tend to fill it */}
      <div className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden" aria-hidden>
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>

      <label className="block text-xs font-medium text-gray-700">
        Full name *
        <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} autoComplete="name" required />
      </label>
      <label className="block text-xs font-medium text-gray-700">
        Phone / WhatsApp number *
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className={inputClass}
          inputMode="tel"
          autoComplete="tel"
          placeholder="0803 123 4567"
          required
        />
      </label>
      <label className="block text-xs font-medium text-gray-700">
        Email (optional)
        <input value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} type="email" autoComplete="email" />
      </label>
      <label className="block text-xs font-medium text-gray-700">
        Service
        <select value={service} onChange={(e) => setService(e.target.value)} className={inputClass}>
          <option value="">Not sure yet</option>
          {services.map((s) => (
            <option key={s.id} value={s.title}>
              {s.title}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-medium text-gray-700">
        What do you need delivered? *
        <textarea
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          className={inputClass}
          rows={3}
          placeholder="Item, pickup area, destination and when you need it"
          required
        />
      </label>
      <label className="flex items-start gap-2 text-xs text-gray-600">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-gray-300 text-jellyblue focus:ring-jellyblue"
        />
        <span>I agree that Jellybiz Logistics may contact me about this enquiry.</span>
      </label>

      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2 pt-1">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex flex-1 items-center justify-center rounded-lg bg-jellyblue px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? 'Sending…' : 'Send to Jellybiz'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg px-3 py-2 text-sm font-medium text-gray-500 transition hover:bg-gray-100 hover:text-gray-700"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
