import { useCallback, useEffect, useReducer, useRef } from 'react'
import { chatbot, type ChatApiError, type ChatApiResponse, type ChatTurn } from '../../lib/chatbot'

export type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  /** text = normal bubble; error = failed send; notice = system info; form = inline lead form */
  kind: 'text' | 'error' | 'notice' | 'form'
  content: string
  at: number
  handoff?: { message: string; url: string }
  lead?: { saved: boolean; summary: string; whatsappUrl: string }
  /** For error bubbles: the user message id that failed, so it can be retried. */
  retryOf?: string
  /** For notices: offer quick actions. */
  actions?: Array<'whatsapp' | 'form' | 'retry'>
}

export type WindowStatus = 'closed' | 'open' | 'minimized'

export type ChatState = {
  sessionId: string
  status: WindowStatus
  messages: ChatMessage[]
  sending: boolean
  unread: number
  aiStatus: 'unknown' | 'ready' | 'unconfigured'
  hydrated: boolean
}

type Action =
  | { type: 'hydrate'; state: Partial<ChatState> }
  | { type: 'open' }
  | { type: 'minimize' }
  | { type: 'close' }
  | { type: 'push'; message: ChatMessage }
  | { type: 'remove'; id: string }
  | { type: 'replace'; id: string; message: ChatMessage }
  | { type: 'sending'; value: boolean }
  | { type: 'aiStatus'; value: ChatState['aiStatus'] }
  | { type: 'reset' }

const WELCOME_ID = 'welcome'

function uid() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function welcomeMessage(): ChatMessage {
  return { id: WELCOME_ID, role: 'assistant', kind: 'text', content: chatbot.welcome, at: Date.now() }
}

function initialState(): ChatState {
  return {
    sessionId: uid(),
    status: 'closed',
    messages: [welcomeMessage()],
    sending: false,
    unread: 0,
    aiStatus: 'unknown',
    hydrated: false
  }
}

function reducer(state: ChatState, action: Action): ChatState {
  switch (action.type) {
    case 'hydrate':
      return { ...state, ...action.state, hydrated: true }
    case 'open':
      return { ...state, status: 'open', unread: 0 }
    case 'minimize':
      return { ...state, status: 'minimized' }
    case 'close':
      return { ...initialState(), hydrated: true, aiStatus: state.aiStatus, status: 'closed' }
    case 'push': {
      const unread = state.status !== 'open' && action.message.role === 'assistant' ? state.unread + 1 : state.unread
      return { ...state, messages: [...state.messages, action.message], unread }
    }
    case 'remove':
      return { ...state, messages: state.messages.filter((m) => m.id !== action.id) }
    case 'replace':
      return { ...state, messages: state.messages.map((m) => (m.id === action.id ? action.message : m)) }
    case 'sending':
      return { ...state, sending: action.value }
    case 'aiStatus':
      return { ...state, aiStatus: action.value }
    case 'reset':
      return { ...initialState(), hydrated: true, status: 'open', aiStatus: state.aiStatus }
    default:
      return state
  }
}

/* ----------------------------- persistence ------------------------------ */

type Persisted = Pick<ChatState, 'sessionId' | 'status' | 'messages' | 'aiStatus'>

function load(): Persisted | null {
  try {
    const raw = window.sessionStorage.getItem(chatbot.storageKey)
    if (!raw) return null
    const data = JSON.parse(raw) as Persisted
    if (!data || !Array.isArray(data.messages) || typeof data.sessionId !== 'string') return null
    return data
  } catch {
    return null
  }
}

function save(state: ChatState) {
  try {
    const data: Persisted = {
      sessionId: state.sessionId,
      status: state.status,
      messages: state.messages.slice(-60),
      aiStatus: state.aiStatus
    }
    window.sessionStorage.setItem(chatbot.storageKey, JSON.stringify(data))
  } catch {
    /* storage unavailable (private mode / quota) — chat still works in memory */
  }
}

/* -------------------------------- hook ---------------------------------- */

export function useChatSession() {
  const [state, dispatch] = useReducer(reducer, undefined, initialState)
  const stateRef = useRef(state)
  stateRef.current = state

  // Restore the conversation for this tab.
  useEffect(() => {
    const persisted = load()
    dispatch({ type: 'hydrate', state: persisted ? { ...persisted, sending: false } : {} })
  }, [])

  useEffect(() => {
    if (state.hydrated) save(state)
  }, [state])

  // Ask the API once per session whether the assistant is configured, so the UI
  // can show the WhatsApp fallback immediately instead of after a failed send.
  const checkedRef = useRef(false)
  useEffect(() => {
    if (state.status !== 'open' || checkedRef.current || state.aiStatus !== 'unknown') return
    checkedRef.current = true
    fetch('/api/chat', { method: 'GET', headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { status?: string } | null) => {
        if (data?.status === 'unconfigured') dispatch({ type: 'aiStatus', value: 'unconfigured' })
        else if (data?.status === 'ready') dispatch({ type: 'aiStatus', value: 'ready' })
      })
      .catch(() => {
        /* ignore — a failed send will surface the problem */
      })
  }, [state.status, state.aiStatus])

  const open = useCallback(() => dispatch({ type: 'open' }), [])
  const minimize = useCallback(() => dispatch({ type: 'minimize' }), [])
  const close = useCallback(() => dispatch({ type: 'close' }), [])
  const reset = useCallback(() => dispatch({ type: 'reset' }), [])
  const push = useCallback((message: ChatMessage) => dispatch({ type: 'push', message }), [])
  const remove = useCallback((id: string) => dispatch({ type: 'remove', id }), [])
  const replace = useCallback((id: string, message: ChatMessage) => dispatch({ type: 'replace', id, message }), [])

  const addNotice = useCallback(
    (content: string, actions?: ChatMessage['actions']) =>
      dispatch({ type: 'push', message: { id: uid(), role: 'assistant', kind: 'notice', content, at: Date.now(), actions } }),
    []
  )

  const openForm = useCallback(() => {
    const existing = stateRef.current.messages.find((m) => m.kind === 'form')
    if (existing) return existing.id
    const id = uid()
    dispatch({ type: 'push', message: { id, role: 'assistant', kind: 'form', content: '', at: Date.now() } })
    return id
  }, [])

  /** Conversation turns that are sent to the model (text only, without the static welcome). */
  const historyForApi = useCallback((): ChatTurn[] => {
    return stateRef.current.messages
      .filter((m) => m.kind === 'text' && m.id !== WELCOME_ID)
      .map((m) => ({ role: m.role, content: m.content }))
  }, [])

  const inFlight = useRef(false)

  const send = useCallback(
    async (text: string, opts?: { retryOf?: string }) => {
      const content = text.trim().slice(0, chatbot.limits.maxMessageLength)
      if (!content || inFlight.current) return
      inFlight.current = true

      // Build the history before dispatching: state refs only update after the next render.
      const prior = historyForApi()
      let userId = opts?.retryOf
      let history: ChatTurn[]
      if (userId && prior.length && prior[prior.length - 1].role === 'user') {
        history = prior // retrying — the original user message is already in the conversation
      } else {
        userId = uid()
        dispatch({ type: 'push', message: { id: userId, role: 'user', kind: 'text', content, at: Date.now() } })
        history = [...prior, { role: 'user', content }]
      }
      dispatch({ type: 'sending', value: true })
      const startedAt = Date.now()

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            messages: history,
            sessionId: stateRef.current.sessionId,
            page: typeof window !== 'undefined' ? window.location.pathname : undefined,
            website: '' // honeypot — must stay empty
          })
        })

        // Keep the typing indicator visible for a beat so replies don't "pop".
        const elapsed = Date.now() - startedAt
        if (elapsed < 700) await new Promise((r) => setTimeout(r, 700 - elapsed))

        if (res.ok) {
          const data = (await res.json()) as ChatApiResponse
          dispatch({ type: 'aiStatus', value: 'ready' })
          dispatch({
            type: 'push',
            message: {
              id: uid(),
              role: 'assistant',
              kind: 'text',
              content: data.reply,
              at: Date.now(),
              handoff: data.handoff,
              lead: data.lead
            }
          })
          return
        }

        let err: Partial<ChatApiError> = {}
        try {
          err = (await res.json()) as ChatApiError
        } catch {
          /* non-JSON error */
        }

        if (res.status === 503 && err.code === 'AI_NOT_CONFIGURED') {
          dispatch({ type: 'aiStatus', value: 'unconfigured' })
          dispatch({
            type: 'push',
            message: {
              id: uid(),
              role: 'assistant',
              kind: 'notice',
              content:
                'Our AI assistant is offline at the moment, but the team is reachable 24/7. Chat with us on WhatsApp or leave your details and we will get back to you.',
              at: Date.now(),
              actions: ['whatsapp', 'form']
            }
          })
          return
        }

        if (res.status === 429) {
          const wait = err.retryAfter ? ` Please wait about ${err.retryAfter} seconds.` : ' Please wait a moment.'
          dispatch({
            type: 'push',
            message: {
              id: uid(),
              role: 'assistant',
              kind: 'error',
              content: `You're sending messages a little too quickly.${wait}`,
              at: Date.now(),
              retryOf: userId,
              actions: ['retry', 'whatsapp']
            }
          })
          return
        }

        dispatch({
          type: 'push',
          message: {
            id: uid(),
            role: 'assistant',
            kind: 'error',
            content:
              err.error || "Sorry, I couldn't get a reply just now. You can try again, or reach the team directly on WhatsApp.",
            at: Date.now(),
            retryOf: userId,
            actions: ['retry', 'whatsapp', 'form']
          }
        })
      } catch {
        dispatch({
          type: 'push',
          message: {
            id: uid(),
            role: 'assistant',
            kind: 'error',
            content: 'It looks like the connection dropped. Check your internet and try again, or message us on WhatsApp.',
            at: Date.now(),
            retryOf: userId,
            actions: ['retry', 'whatsapp']
          }
        })
      } finally {
        dispatch({ type: 'sending', value: false })
        inFlight.current = false
      }
    },
    [historyForApi]
  )

  const retry = useCallback(
    (errorMessage: ChatMessage) => {
      const original = stateRef.current.messages.find((m) => m.id === errorMessage.retryOf)
      dispatch({ type: 'remove', id: errorMessage.id })
      if (original) void send(original.content, { retryOf: original.id })
    },
    [send]
  )

  return {
    state,
    open,
    minimize,
    close,
    reset,
    send,
    retry,
    push,
    remove,
    replace,
    addNotice,
    openForm,
    historyForApi,
    uid
  }
}

export type ChatSession = ReturnType<typeof useChatSession>
