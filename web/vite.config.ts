import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { engineRuntime, offlineCache } from './offline.ts'

// The Python engine (../src/kabelschau/design.py) is imported as raw text and run in Pyodide,
// so the dev server must be allowed to read one level above this folder. Pyodide itself is served
// from this site (public/pyodide/, placed by engineRuntime), and the build keeps every file for use
// offline (offlineCache).
export default defineConfig({
  base: './',
  plugins: [react(), engineRuntime(), offlineCache()],
  server: { port: 5174, strictPort: true, fs: { allow: ['..'] } },
  worker: { format: 'es' },
})
