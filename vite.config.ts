/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registered in main.tsx (virtual:pwa-register), which reloads into a new deploy; the injected script didn't,
      // so visitors kept the old build for several loads after each deploy (usability test 29/11)
      injectRegister: false,
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Giftie',
        short_name: 'Giftie',
        description: 'An AI gifting agent inside your wallet',
        lang: 'vi',
        theme_color: '#A50064',
        background_color: '#FFFFFF',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        // Public card and group pages are served by the app shell too
        navigateFallback: '/index.html',
        // Fonts and card templates too, so the app and its cards render offline
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        // vite-plugin-pwa 2 only skips waiting when a page asks, so a new deploy sat "waiting" until every tab
        // closed: take over at once instead
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'backend/**/*.test.ts'],
  },
})
