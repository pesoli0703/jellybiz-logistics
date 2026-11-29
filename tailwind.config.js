/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx}',
    './components/**/*.{js,ts,jsx,tsx}'
  ],
  theme: {
    extend: {
      colors: {
        jellynav: '#06213A',
        jellyblue: '#007BFF',
        jellycyan: '#00CFEA',
        jellybg: '#F6F8FA'
      },
      keyframes: {
        'chat-in': {
          '0%': { opacity: '0', transform: 'translateY(16px) scale(0.98)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' }
        },
        'chat-out': {
          '0%': { opacity: '1', transform: 'translateY(0) scale(1)' },
          '100%': { opacity: '0', transform: 'translateY(16px) scale(0.98)' }
        },
        'msg-in': {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' }
        },
        'typing-dot': {
          '0%, 80%, 100%': { transform: 'translateY(0)', opacity: '0.35' },
          '40%': { transform: 'translateY(-4px)', opacity: '1' }
        },
        'launcher-in': {
          '0%': { opacity: '0', transform: 'scale(0.6)' },
          '100%': { opacity: '1', transform: 'scale(1)' }
        },
        'hint-in': {
          '0%': { opacity: '0', transform: 'translateX(10px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' }
        }
      },
      animation: {
        'chat-in': 'chat-in 220ms cubic-bezier(0.16, 1, 0.3, 1) both',
        'chat-out': 'chat-out 170ms ease-in both',
        'msg-in': 'msg-in 200ms ease-out both',
        'typing-dot': 'typing-dot 1.2s infinite ease-in-out',
        'launcher-in': 'launcher-in 320ms cubic-bezier(0.34, 1.56, 0.64, 1) both',
        'hint-in': 'hint-in 250ms ease-out both'
      }
    }
  },
  plugins: [],
}
