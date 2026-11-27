import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { apiPlugin } from '@qg/http/server'
import { handleApi } from './server/index.mjs'

export default defineConfig({
  plugins: [react(), apiPlugin('veille-api', handleApi)],
  server: { port: 7787, strictPort: true, open: false },
})
