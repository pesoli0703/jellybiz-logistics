/**
 * Chatbot settings shared by the widget (browser) and the API route (server).
 * Nothing in this file is secret — API keys live only in environment variables
 * and are read in `lib/ai.ts` on the server.
 */
import { site } from './site'

export const chatbot = {
  /** Display name shown in the chat header and used by the AI when it introduces itself. */
  name: 'Jellybiz Assistant',
  subtitle: 'AI assistant · replies in seconds',
  welcome:
    "Hi there 👋 I'm the Jellybiz Logistics assistant. I can help with dispatch services, delivery bookings, coverage areas and how to reach our team. How can I help you today?",
  suggestedQuestions: [
    'What services do you offer?',
    'How much do your services cost?',
    'How can I get started?',
    'How can I contact your team?'
  ],
  /** Shown under the composer. Keep it short — it is the privacy notice for the chat. */
  footerNote:
    'AI assistant — answers are based on our website and may need confirmation. Details you share are used only to respond to your enquiry.',
  /** Pre-filled WhatsApp message used by the header button when no better context exists. */
  defaultWhatsAppMessage: 'Hello Jellybiz Logistics, I was chatting with your website assistant and would like to speak with someone.',
  limits: {
    /** Max characters a visitor can type per message. */
    maxMessageLength: 1000,
    /** How many previous turns are sent to the model for context. */
    historyWindow: 16
  },
  /** sessionStorage key for the conversation (cleared when the tab closes). */
  storageKey: 'jellybiz_chat_v1'
} as const

export type ChatRole = 'user' | 'assistant'

export type ChatTurn = {
  role: ChatRole
  content: string
}

/** Lead details extracted by the assistant (all optional except details). */
export type LeadPayload = {
  name?: string
  phone?: string
  email?: string
  service?: string
  pickup?: string
  dropoff?: string
  details: string
  consent?: boolean
}

/** Shape returned by POST /api/chat */
export type ChatApiResponse = {
  reply: string
  /** Present when the assistant offered a human handoff; `message` is the WhatsApp pre-fill. */
  handoff?: { message: string; url: string }
  /** Present when a lead was captured in this turn. */
  lead?: { saved: boolean; summary: string; whatsappUrl: string }
}

export type ChatApiError = {
  error: string
  code:
    | 'BAD_REQUEST'
    | 'FORBIDDEN'
    | 'RATE_LIMITED'
    | 'AI_NOT_CONFIGURED'
    | 'AI_UNAVAILABLE'
    | 'METHOD_NOT_ALLOWED'
  retryAfter?: number
}

/** Convenience: WhatsApp link to the real business number from lib/site.ts. */
export function whatsappLink(message: string) {
  return `${site.whatsapp}?text=${encodeURIComponent(message)}`
}
