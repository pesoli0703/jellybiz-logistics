import React from 'react'
import Image from 'next/image'
import { site } from '../../lib/site'
import type { ChatTurn } from '../../lib/chatbot'
import RichText from './RichText'
import LeadForm from './LeadForm'
import { AlertIcon, CheckCircleIcon, FormIcon, WhatsAppIcon } from './icons'
import type { ChatMessage } from './useChatSession'

export function formatTime(ts: number) {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

type Props = {
  message: ChatMessage
  sessionId: string
  whatsappFallbackUrl: string
  transcript: () => ChatTurn[]
  onRetry: (message: ChatMessage) => void
  onOpenForm: () => void
  onFormSuccess: (formMessageId: string, result: { saved: boolean; whatsappUrl: string; name: string }) => void
  onFormCancel: (formMessageId: string) => void
}

export function AssistantAvatar({ className = '' }: { className?: string }) {
  return (
    <span
      className={`flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-blue-100 bg-white shadow-sm ${className}`}
      aria-hidden
    >
      <Image src={site.logo} alt="" width={28} height={28} className="h-5 w-5 object-contain" />
    </span>
  )
}

function WhatsAppButton({ href, children, className = '' }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className={`inline-flex items-center justify-center gap-2 rounded-lg bg-[#25D366] px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-105 ${className}`}
    >
      <WhatsAppIcon className="h-4 w-4" />
      {children}
    </a>
  )
}

function GhostButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-jellynav transition hover:border-blue-200 hover:bg-blue-50"
    >
      {children}
    </button>
  )
}

export default function MessageItem({
  message,
  sessionId,
  whatsappFallbackUrl,
  transcript,
  onRetry,
  onOpenForm,
  onFormSuccess,
  onFormCancel
}: Props) {
  const time = formatTime(message.at)

  if (message.role === 'user') {
    return (
      <div className="flex flex-col items-end motion-safe:animate-msg-in">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-jellyblue px-3.5 py-2.5 text-sm leading-relaxed text-white shadow-sm">
          {message.content}
        </div>
        <span className="mt-1 pr-1 text-[10px] text-gray-400">{time}</span>
      </div>
    )
  }

  if (message.kind === 'form') {
    return (
      <div className="flex items-start gap-2 motion-safe:animate-msg-in">
        <AssistantAvatar className="mt-1" />
        <div className="relative w-full max-w-[92%] rounded-2xl rounded-bl-md border border-blue-100 bg-white p-4 shadow-sm">
          <LeadForm
            sessionId={sessionId}
            transcript={transcript}
            onSuccess={(result) => onFormSuccess(message.id, result)}
            onCancel={() => onFormCancel(message.id)}
          />
        </div>
      </div>
    )
  }

  if (message.kind === 'error' || message.kind === 'notice') {
    const isError = message.kind === 'error'
    return (
      <div className="flex items-start gap-2 motion-safe:animate-msg-in">
        <AssistantAvatar className="mt-1" />
        <div className="flex max-w-[88%] flex-col">
          <div
            role={isError ? 'alert' : 'status'}
            className={`rounded-2xl rounded-bl-md border px-3.5 py-2.5 text-sm leading-relaxed shadow-sm ${
              isError ? 'border-red-100 bg-red-50 text-red-800' : 'border-blue-100 bg-blue-50 text-jellynav'
            }`}
          >
            <div className="flex items-start gap-2">
              <AlertIcon className={`mt-0.5 h-4 w-4 shrink-0 ${isError ? 'text-red-500' : 'text-jellyblue'}`} />
              <span>{message.content}</span>
            </div>
            {message.actions && message.actions.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {message.actions.includes('retry') && (
                  <button
                    type="button"
                    onClick={() => onRetry(message)}
                    className="inline-flex items-center rounded-lg bg-jellyblue px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:brightness-110"
                  >
                    Try again
                  </button>
                )}
                {message.actions.includes('whatsapp') && (
                  <WhatsAppButton href={whatsappFallbackUrl} className="!px-3 !py-1.5 !text-xs">
                    WhatsApp us
                  </WhatsAppButton>
                )}
                {message.actions.includes('form') && (
                  <button
                    type="button"
                    onClick={onOpenForm}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-jellynav transition hover:bg-blue-50"
                  >
                    <FormIcon className="h-3.5 w-3.5" />
                    Leave my details
                  </button>
                )}
              </div>
            )}
          </div>
          <span className="mt-1 pl-1 text-[10px] text-gray-400">{time}</span>
        </div>
      </div>
    )
  }

  // Regular assistant text, optionally followed by handoff / lead cards.
  return (
    <div className="flex items-start gap-2 motion-safe:animate-msg-in">
      <AssistantAvatar className="mt-1" />
      <div className="flex max-w-[88%] flex-col gap-2">
        {message.content && (
          <div className="break-words rounded-2xl rounded-bl-md border border-blue-100 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-gray-800 shadow-sm">
            <RichText content={message.content} />
          </div>
        )}

        {message.lead && (
          <div
            className={`rounded-2xl border px-3.5 py-3 text-sm shadow-sm ${
              message.lead.saved ? 'border-emerald-100 bg-emerald-50 text-emerald-900' : 'border-amber-100 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2">
              {message.lead.saved ? (
                <CheckCircleIcon className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              ) : (
                <AlertIcon className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              )}
              <div>
                <div className="font-semibold">
                  {message.lead.saved ? 'Enquiry sent to the Jellybiz team' : 'Please send your enquiry on WhatsApp'}
                </div>
                <div className="mt-0.5 text-xs opacity-80">
                  {message.lead.saved
                    ? 'They will confirm availability and price with you. Want a faster reply? Send it on WhatsApp too.'
                    : 'We could not save it automatically, but your details are ready to send with one tap.'}
                </div>
              </div>
            </div>
            <WhatsAppButton href={message.lead.whatsappUrl} className="mt-3 w-full">
              {message.lead.saved ? 'Also send on WhatsApp' : 'Send on WhatsApp'}
            </WhatsAppButton>
          </div>
        )}

        {message.handoff && !message.lead && (
          <div className="rounded-2xl border border-blue-100 bg-white px-3.5 py-3 shadow-sm">
            <div className="text-xs font-medium text-gray-500">Talk to a Jellybiz representative</div>
            <div className="mt-2 flex flex-col gap-2">
              <WhatsAppButton href={message.handoff.url} className="w-full">
                Continue on WhatsApp
              </WhatsAppButton>
              <GhostButton onClick={onOpenForm}>
                <FormIcon className="h-4 w-4" />
                Leave my details instead
              </GhostButton>
            </div>
          </div>
        )}

        <span className="pl-1 text-[10px] text-gray-400">{time}</span>
      </div>
    </div>
  )
}
