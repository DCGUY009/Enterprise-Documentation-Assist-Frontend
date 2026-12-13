import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The UI talks to the Enterprise Documentation Helper backend through the
// same-origin /api/backend prefix. In dev (and `vite preview`) this proxy
// forwards it to the FastAPI server; in Docker, nginx does the same job.
const backendUrl = process.env.BACKEND_INTERNAL_URL || 'http://localhost:8000'

const backendProxy = {
  '/api/backend': {
    target: backendUrl,
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api\/backend/, ''),
    // Recording uploads and LibreOffice exports can take a while.
    timeout: 10 * 60 * 1000,
    proxyTimeout: 10 * 60 * 1000,
  },
}

export default defineConfig({
  plugins: [react()],
  server: {
    // Same port in dev as in Docker (nginx) so the UI always lives at :3000.
    // strictPort makes a port collision loud instead of silently moving the app.
    port: 3000,
    strictPort: true,
    open: false,
    proxy: backendProxy,
  },
  preview: {
    port: 3000,
    strictPort: true,
    proxy: backendProxy,
  },
})
