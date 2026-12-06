import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { polyfillCountryFlagEmojis } from 'country-flag-emoji-polyfill'
import './index.css'
import App from './App.tsx'
import { isTauriRuntime } from './utils/runtime.ts'

const baseUrl = import.meta.env.BASE_URL

// Windows Chromium等で国旗絵文字をローカルフォントから正しく表示するポリフィル
polyfillCountryFlagEmojis('Twemoji Country Flags', `${baseUrl}fonts/TwemojiCountryFlags.woff2`)

// Web/PWA本番環境でのみ Service Worker を登録
if (!isTauriRuntime() && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${baseUrl}sw.js`).catch(() => {});
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
