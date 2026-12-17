import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The Python engine (../src/kabelschau/design.py) is imported as raw text and run in Pyodide,
// so the dev server must be allowed to read one level above this folder.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5174, strictPort: true, fs: { allow: ['..'] } },
  worker: { format: 'es' },
})
