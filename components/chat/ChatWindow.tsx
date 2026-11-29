import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { site } from '../../lib/site'
import { chatbot, whatsappLink } from '../../lib/chatbot'
import MessageItem, { AssistantAvatar } from './MessageItem'
import { CloseIcon, MinimiseIcon, SendIcon, WhatsAppIcon } from './icons'
import type { ChatMessage, ChatSession } from './useChatSession'

type Props = {
  session: ChatSession
  closing: boolean
  onMinimize: () => void
  onClose: () => void
}

function TypingIndicator() {
  return (
    <div className="flex items-end gap-2 motion-safe:animate-msg-in" aria-label={`${chatbot.name} is typing`} role="status">
      <AssistantAvatar />
      <div className="flex items-center gap-1 rounded-2xl rounded-bl-md border border-blue-100 bg-white px-3.5 py-3 shadow-sm">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-1.5 w-1.5 rounded-full bg-jellyblue motion-safe:animate-typing-dot"
            style={{ animationDelay: `${i * 0.15}s` }}
          />
        ))}
      </div>
    </div>
  )
}

export default function ChatWindow({ session, closing, onMinimize, onClose }: Props) {
  const { state, send, retry, openForm, remove, replace, historyForApi, uid } = session
  const [draft, setDraft] = useState('')
  const [confirmEnd, setConfirmEnd] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const hasConversation = state.messages.some((m) => m.role === 'user')
  const showSuggestions = !hasConversation && !state.sending

  // Best WhatsApp link for the header button: the captured lead, else the last handoff, else a generic message.
  const headerWhatsAppUrl = useMemo(() => {
    for (let i = state.messages.length - 1; i >= 0; i--) {
      const m = state.messages[i]
      if (m.lead?.whatsappUrl) return m.lead.whatsappUrl
      if (m.handoff?.url) return m.handoff.url
    }
    const lastUser = [...state.messages].reverse().find((m) => m.role === 'user' && m.kind === 'text')
    if (lastUser) {
      return whatsappLink(`Hello Jellybiz Logistics, I was chatting with your website assistant about: "${lastUser.content.slice(0, 160)}". Please can someone help me?`)
    }
    return whatsappLink(chatbot.defaultWhatsAppMessage)
  }, [state.messages])

  // Auto-scroll to the newest message / typing indicator. A freshly opened form
  // is aligned to its top so the visitor sees the heading and first fields.
  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const behavior: ScrollBehavior = reduce ? 'auto' : 'smooth'
    const last = state.messages[state.messages.length - 1]
    if (last?.kind === 'form' && !state.sending) {
      const node = el.querySelector<HTMLElement>(`[data-message-id="${last.id}"]`)
      if (node) {
        el.scrollTo({ top: node.offsetTop - 12, behavior })
        return
      }
    }
    el.scrollTo({ top: el.scrollHeight, behavior })
  }, [state.messages, state.sending])

  // Focus the composer on desktop (avoid forcing the keyboard open on phones).
  useEffect(() => {
    if (window.matchMedia?.('(min-width: 640px)').matches) inputRef.current?.focus()
  }, [])

  // Lock page scroll while the full-screen window is open on phones.
  useEffect(() => {
    const mq = window.matchMedia?.('(max-width: 639px)')
    if (!mq?.matches) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  const resizeTextarea = useCallback(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`
  }, [])

  const submit = useCallback(
    (text?: string) => {
      const value = (text ?? draft).trim()
      if (!value || state.sending) return
      setDraft('')
      requestAnimationFrame(resizeTextarea)
      void send(value)
    },
    [draft, state.sending, send, resizeTextarea]
  )

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  function requestClose() {
    if (hasConversation) setConfirmEnd(true)
    else onClose()
  }

  function handleFormSuccess(formMessageId: string, result: { saved: boolean; whatsappUrl: string; name: string }) {
    const confirmation: ChatMessage = {
      id: uid(),
      role: 'assistant',
      kind: 'text',
      content: result.saved
        ? `Thanks${result.name ? `, ${result.name.split(' ')[0]}` : ''}! Your details are with the Jellybiz team and they will get back to you to confirm availability and price. Is there anything else I can help with?`
        : `Thanks${result.name ? `, ${result.name.split(' ')[0]}` : ''}! Please tap the button below to send your enquiry to the team on WhatsApp so they can confirm availability and price.`,
      at: Date.now(),
      lead: { saved: result.saved, summary: '', whatsappUrl: result.whatsappUrl }
    }
    replace(formMessageId, confirmation)
  }

  const remaining = chatbot.limits.maxMessageLength - draft.length

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={`${chatbot.name} chat`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onMinimize()
        }
      }}
      className={`fixed inset-0 z-[70] flex flex-col overflow-hidden bg-jellybg shadow-[0_24px_60px_rgba(2,44,85,0.28)] ring-1 ring-black/5 sm:inset-auto sm:bottom-24 sm:right-5 sm:h-[min(640px,calc(100dvh-11rem))] sm:w-[380px] sm:rounded-2xl ${
        closing ? 'motion-safe:animate-chat-out' : 'motion-safe:animate-chat-in'
      }`}
      style={{ WebkitTapHighlightColor: 'transparent' }}
    >
      {/* Header */}
      <header className="relative flex shrink-0 items-center gap-3 bg-gradient-to-r from-jellynav via-[#0a3563] to-jellyblue px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white p-1 shadow-sm">
          <Image src={site.logo} alt="" width={40} height={40} className="h-8 w-8 object-contain" />
          <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#0a3563] bg-emerald-400" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-bold leading-tight">{chatbot.name}</div>
          <div className="truncate text-[11px] text-blue-100">{chatbot.subtitle}</div>
        </div>
        <div className="flex items-center gap-0.5">
          <a
            href={headerWhatsAppUrl}
            target="_blank"
            rel="noreferrer noopener"
            title="Chat with a person on WhatsApp"
            aria-label="Chat with a person on WhatsApp"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/90 transition hover:bg-white/15 hover:text-white"
          >
            <WhatsAppIcon className="h-5 w-5" />
          </a>
          <button
            type="button"
            onClick={onMinimize}
            title="Minimise"
            aria-label="Minimise chat"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/90 transition hover:bg-white/15 hover:text-white"
          >
            <MinimiseIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={requestClose}
            title="Close"
            aria-label="Close chat"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/90 transition hover:bg-white/15 hover:text-white"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
      </header>

      {state.aiStatus === 'unconfigured' && (
        <div className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          The assistant is offline right now. You can still message the team on WhatsApp or leave your details below.
        </div>
      )}

      {/* Messages */}
      <div ref={listRef} className="relative flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4" aria-live="polite" aria-relevant="additions">
        <div className="mb-3 text-center text-[11px] text-gray-400">Today</div>
        <div className="flex flex-col gap-3">
          {state.messages.map((m) => (
            <div key={m.id} data-message-id={m.id}>
              <MessageItem
                message={m}
                sessionId={state.sessionId}
                whatsappFallbackUrl={headerWhatsAppUrl}
                transcript={historyForApi}
                onRetry={retry}
                onOpenForm={() => openForm()}
                onFormSuccess={handleFormSuccess}
                onFormCancel={(id) => remove(id)}
              />
            </div>
          ))}

          {state.sending && <TypingIndicator />}

          {showSuggestions && (
            <div className="flex flex-wrap gap-2 pl-9 motion-safe:animate-msg-in" aria-label="Suggested questions">
              {chatbot.suggestedQuestions.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => submit(q)}
                  className="rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-jellyblue shadow-sm transition hover:border-jellyblue hover:bg-blue-50"
                >
                  {q}
                </button>
              ))}
              {state.aiStatus === 'unconfigured' && (
                <button
                  type="button"
                  onClick={() => openForm()}
                  className="rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-jellyblue shadow-sm transition hover:border-jellyblue hover:bg-blue-50"
                >
                  Leave my details
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-blue-100 bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-3">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
          className="flex items-end gap-2 rounded-2xl border border-gray-200 bg-jellybg px-3 py-1.5 transition focus-within:border-jellyblue focus-within:ring-2 focus-within:ring-jellyblue/20"
        >
          <label htmlFor="jellybiz-chat-input" className="sr-only">
            Type your message
          </label>
          <textarea
            id="jellybiz-chat-input"
            ref={inputRef}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value.slice(0, chatbot.limits.maxMessageLength))
              resizeTextarea()
            }}
            onKeyDown={handleKeyDown}
            rows={1}
            placeholder="Type your message…"
            autoComplete="off"
            {...({ enterKeyHint: 'send' } as Record<string, string>)}
            className="max-h-[120px] min-h-[36px] flex-1 resize-none bg-transparent py-1.5 text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!draft.trim() || state.sending}
            aria-label="Send message"
            className="mb-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-jellyblue text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:bg-gray-300"
          >
            <SendIcon className="h-4 w-4" />
          </button>
        </form>
        <div className="mt-1.5 flex items-start justify-between gap-2 px-1 text-[10px] leading-snug text-gray-400">
          <span>{chatbot.footerNote}</span>
          {remaining < 200 && <span className={remaining < 40 ? 'text-red-500' : ''}>{remaining}</span>}
        </div>
      </div>

      {/* End-chat confirmation */}
      {confirmEnd && (
        <div className="absolute inset-0 z-10 flex items-end bg-jellynav/40 p-4 backdrop-blur-[2px] sm:items-center" role="alertdialog" aria-label="End chat?">
          <div className="w-full rounded-2xl bg-white p-5 shadow-xl motion-safe:animate-msg-in">
            <div className="text-base font-bold text-jellynav">End this chat?</div>
            <p className="mt-1 text-sm text-gray-600">Your conversation will be cleared. You can start a new one anytime.</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmEnd(false)}
                className="flex-1 rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-jellynav transition hover:bg-gray-50"
                autoFocus
              >
                Keep chatting
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmEnd(false)
                  onClose()
                }}
                className="flex-1 rounded-lg bg-jellynav px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110"
              >
                End chat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
