import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { apiPlugin } from '@qg/http/server'
import { handleApi } from './server/api.mjs'

export default defineConfig({
  plugins: [react(), apiPlugin('qg-api', handleApi)],
  server: { port: 7777, strictPort: true, open: false, watch: { ignored: ['**/.electron-test/**'] } },
})
