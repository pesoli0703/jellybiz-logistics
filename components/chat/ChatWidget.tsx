import React, { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { chatbot } from '../../lib/chatbot'
import { ChatBubbleIcon, CloseIcon } from './icons'
import { useChatSession } from './useChatSession'

// The window (and everything it imports) is only downloaded when a visitor opens the chat.
const ChatWindow = dynamic(() => import('./ChatWindow'), { ssr: false, loading: () => null })
const preloadWindow = () => {
  void import('./ChatWindow')
}

const CLOSE_ANIMATION_MS = 170

export default function ChatWidget() {
  const session = useChatSession()
  const { state } = session
  const [closing, setClosing] = useState(false)
  const [hint, setHint] = useState(false)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const closeTimer = useRef<number | null>(null)

  const isOpen = state.status === 'open'

  // Gentle "Chat with us" hint on larger screens for first-time visitors.
  useEffect(() => {
    if (!state.hydrated || state.status !== 'closed') return
    if (!window.matchMedia?.('(min-width: 640px)').matches) return
    if (state.messages.some((m) => m.role === 'user')) return
    const show = window.setTimeout(() => setHint(true), 3000)
    const hide = window.setTimeout(() => setHint(false), 14000)
    return () => {
      window.clearTimeout(show)
      window.clearTimeout(hide)
    }
  }, [state.hydrated, state.status, state.messages])

  useEffect(() => {
    return () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current)
    }
  }, [])

  const animateOut = useCallback(
    (then: () => void) => {
      if (closing) return
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      if (reduce) {
        then()
        launcherRef.current?.focus()
        return
      }
      setClosing(true)
      closeTimer.current = window.setTimeout(() => {
        setClosing(false)
        then()
        launcherRef.current?.focus()
      }, CLOSE_ANIMATION_MS)
    },
    [closing]
  )

  const handleMinimize = useCallback(() => animateOut(session.minimize), [animateOut, session.minimize])
  const handleClose = useCallback(() => animateOut(session.close), [animateOut, session.close])

  const toggle = () => {
    setHint(false)
    if (isOpen) handleMinimize()
    else session.open()
  }

  if (!state.hydrated) return null

  return (
    <>
      {(isOpen || closing) && (
        <ChatWindow session={session} closing={closing} onMinimize={handleMinimize} onClose={handleClose} />
      )}

      {/* Launcher — hidden on phones while the full-screen window is open */}
      <div
        className={`fixed bottom-4 right-4 z-[60] flex items-center gap-3 sm:bottom-5 sm:right-5 ${
          isOpen ? 'hidden sm:flex' : 'flex'
        }`}
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {hint && !isOpen && (
          <button
            type="button"
            onClick={toggle}
            className="hidden items-center rounded-full border border-blue-100 bg-white px-4 py-2 text-sm font-semibold text-jellynav shadow-lg motion-safe:animate-hint-in sm:inline-flex"
          >
            Chat with us
          </button>
        )}
        <button
          ref={launcherRef}
          type="button"
          onClick={toggle}
          onMouseEnter={preloadWindow}
          onFocus={preloadWindow}
          onTouchStart={preloadWindow}
          aria-label={isOpen ? 'Minimise chat' : `Open chat with ${chatbot.name}`}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          className="group relative flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-jellyblue to-[#0057c2] text-white shadow-[0_10px_30px_rgba(0,123,255,0.45)] ring-4 ring-white/70 transition-transform duration-200 hover:scale-105 focus:outline-none focus-visible:ring-4 focus-visible:ring-jellycyan motion-safe:animate-launcher-in"
        >
          <span className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ${isOpen ? 'rotate-90 scale-50 opacity-0' : 'rotate-0 scale-100 opacity-100'}`}>
            <ChatBubbleIcon className="h-7 w-7" />
          </span>
          <span className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ${isOpen ? 'rotate-0 scale-100 opacity-100' : '-rotate-90 scale-50 opacity-0'}`}>
            <CloseIcon className="h-6 w-6" />
          </span>
          {!isOpen && state.unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full border-2 border-white bg-red-500 px-1 text-[10px] font-bold leading-none text-white">
              {state.unread > 9 ? '9+' : state.unread}
            </span>
          )}
          {!isOpen && state.unread === 0 && !state.messages.some((m) => m.role === 'user') && (
            <span className="absolute right-0.5 top-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-400" aria-hidden />
          )}
        </button>
      </div>
    </>
  )
}
