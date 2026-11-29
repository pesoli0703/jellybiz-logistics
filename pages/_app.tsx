import '../styles/globals.css'
import type { AppProps } from 'next/app'
import dynamic from 'next/dynamic'

// Client-only: keeps the chatbot out of the server-rendered HTML (no SEO or first-paint impact).
const ChatWidget = dynamic(() => import('../components/chat/ChatWidget'), { ssr: false })

export default function App({ Component, pageProps }: AppProps) {
  return (
    <>
      <Component {...pageProps} />
      <ChatWidget />
    </>
  )
}
