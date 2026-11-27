import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { apiPlugin } from '@qg/http/server'
import { handleApi } from './server/index.mjs'

export default defineConfig({
  plugins: [react(), apiPlugin('devdash-api', handleApi)],
  server: { port: 7789, strictPort: true, open: false },
})
