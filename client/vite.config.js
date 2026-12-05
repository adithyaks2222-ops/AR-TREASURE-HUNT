import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const loadHttpsConfig = () => {
  const keyPath = process.env.VITE_HTTPS_KEY
  const certPath = process.env.VITE_HTTPS_CERT
  if (!keyPath || !certPath) {
    return undefined
  }

  const resolvedKey = path.resolve(keyPath)
  const resolvedCert = path.resolve(certPath)
  if (!fs.existsSync(resolvedKey) || !fs.existsSync(resolvedCert)) {
    return undefined
  }

  return {
    key: fs.readFileSync(resolvedKey),
    cert: fs.readFileSync(resolvedCert),
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: 5173,
    https: loadHttpsConfig(),
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
