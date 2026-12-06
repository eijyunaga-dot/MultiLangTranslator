import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react()],

  // Tauri: devServerのポートを固定
  server: {
    port: 5173,
    strictPort: true,
  },

  // Tauri: clearScreenを無効化（ログ確認のため）
  clearScreen: false,

  // Tauri: 環境変数プレフィックス
  envPrefix: ['VITE_', 'TAURI_'],
})
